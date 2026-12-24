#include "PostProcess.h"
#include "Renderer.h"
#include "Scene.h"
#include "SkinnedMeshRenderer.h"
#include "StaticMeshRenderer.h"
#include <cstring>
#include "Camera.h"
#include "PipelineCache.h"
#include "RenderStats.h"
#include <algorithm>
#include <cmath>

namespace {

enum class Stage { Prefilter, Downsample, Upsample, Composite };

SharedPtr<Texture2D> attachment(SDL_GPUDevice* device, uint32_t width, uint32_t height,
	SDL_GPUTextureFormat format = PostProcess::format)
{
	SDL_GPUTextureCreateInfo info{};
	info.type = SDL_GPU_TEXTURETYPE_2D;
	info.format = format;
	info.usage = SDL_GPU_TEXTUREUSAGE_COLOR_TARGET | SDL_GPU_TEXTUREUSAGE_SAMPLER;
	info.width = width;
	info.height = height;
	info.layer_count_or_depth = info.num_levels = 1;
	return Texture2D::create(device, info);
}

SharedPtr<GpuSampler> clampSampler(SDL_GPUDevice* device, SDL_GPUFilter filter)
{
	SDL_GPUSamplerCreateInfo info{};
	info.min_filter = info.mag_filter = filter;
	info.address_mode_u = info.address_mode_v = info.address_mode_w = SDL_GPU_SAMPLERADDRESSMODE_CLAMP_TO_EDGE;
	return GpuSampler::create(device, info);
}

}

SDL_GPUTexture* PostProcess::prepare(SDL_GPUDevice* device, uint32_t width, uint32_t height,
	const RenderSettings& settings, const Camera& camera)
{
	post_ = camera.allowPostProcessing;
	ssr_ = post_ && settings.screenSpaceReflections && settings.reflectionStrength > 0.f;
	fog_ = post_ && settings.volumetricFog && settings.volumetricFogDensity > 0.f;
	dof_ = post_ && camera.depthOfField && camera.maxBlurRadius > 0.f;
	temporal_ = post_ && camera.temporalAntiAliasing;
	const bool ao = post_ && settings.ssao && settings.ssaoIntensity > 0.f;
	auto ensure = [&](SharedPtr<Texture2D>& target, bool used, SDL_GPUTextureFormat fmt, unsigned scale = 1) {
		if (!used) { target = nullptr; return true; }
		const auto w = (width + scale - 1) / scale, h = (height + scale - 1) / scale;
		if (!target || target->width() != w || target->height() != h)
			target = attachment(device, w, h, fmt);
		return bool(target);
	};
	if (!ensure(normals_, ao || ssr_, SDL_GPU_TEXTUREFORMAT_R8G8B8A8_UNORM) ||
		!ensure(occlusion_, ao, SDL_GPU_TEXTUREFORMAT_R16G16_FLOAT, 2) ||
		!ensure(ao_, ao, SDL_GPU_TEXTUREFORMAT_R8_UNORM) ||
		!ensure(halfZ_, ssr_, SDL_GPU_TEXTUREFORMAT_R32_FLOAT, 2) ||
		!ensure(quarterZ_, ssr_, SDL_GPU_TEXTUREFORMAT_R32_FLOAT, 4) ||
		!ensure(history_[0], temporal_, format) || !ensure(history_[1], temporal_, format) ||
		!ensure(motion_, temporal_, format)) return nullptr;
	if (!temporal_ || camera_ != &camera) hasHistory_ = false;
	camera_ = &camera;
	if (needsDepth() && !nearest_) nearest_ = clampSampler(device, SDL_GPU_FILTER_NEAREST);
	if (needsDepth() && !nearest_) return nullptr;
	const bool hdr = camera.allowHDR && settings.hdr;
	toneMap_ = hdr && camera.allowPostProcessing;
	const auto targetFormat = hdr ? format : SDL_GPU_TEXTUREFORMAT_R8G8B8A8_UNORM;
	if (!sampler_)
	{
		sampler_ = clampSampler(device, SDL_GPU_FILTER_LINEAR);
		if (!sampler_) return nullptr;
	}
	const bool bloom = toneMap_ && settings.bloom && settings.bloomIntensity > 0.f;
	if (!bloom) bloom_.clear();
	if (!scene_ || sceneFormat_ != targetFormat || scene_->width() != width || scene_->height() != height)
	{
		bloom_.clear();
		hasHistory_ = false;
		scratch_ = nullptr;
		sceneFormat_ = targetFormat;
		scene_ = attachment(device, width, height, targetFormat);
		if (!scene_) return nullptr;
	}
	if (!ensure(scratch_, ssr_ || fog_ || dof_, targetFormat)) return nullptr;
	current_ = scene_.get();
	if (bloom && bloom_.empty())
	{
		// Separate reconstruction targets keep the original scale available for scattering.
		constexpr int maxLevels = 6;
		for (int i = 0; i < maxLevels; ++i)
		{
			width = (width + 1) / 2;
			height = (height + 1) / 2;
			const bool last = i + 1 == maxLevels || std::min(width, height) <= 2;
			Level level;
			level.down = attachment(device, width, height);
			if (!last) level.up = attachment(device, width, height);
			if (!level.down || (!last && !level.up))
			{
				bloom_.clear();
				break;
			}
			bloom_.push_back(std::move(level));
			if (last) break;
		}
	}
	return scene_->handle();
}

bool PostProcess::occlude(PipelineCache& cache, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* depth, const Camera& camera, const RenderSettings& settings)
{
	graph_.reset();
	auto* estimate = cache.fullscreen(MaterialKind::SSAO, SDL_GPU_TEXTUREFORMAT_R16G16_FLOAT);
	auto* apply = cache.fullscreen(MaterialKind::SSAO, SDL_GPU_TEXTUREFORMAT_R8_UNORM);
	if (!estimate || !apply) return false;
	const float w = float(camera.width()), h = float(camera.height());
	const auto projection = camera.proj(w / h);
	struct {
		Vector4 lens, texel, effect;
	} frame{{1.f / projection._11, 1.f / projection._22, projection._33, projection._43},
		{1.f / w, 1.f / h, 1.f / occlusion_->width(), 1.f / occlusion_->height()},
		{std::clamp(settings.ssaoRadius, 0.05f, 3.f), std::clamp(settings.ssaoIntensity, 0.f, 4.f),
			std::clamp(settings.ssaoBias, 0.f, 0.3f), 0.f}};
	SDL_GPUTextureSamplerBinding bindings[] = {{depth, nearest_->handle()}, {normals_->handle(), nearest_->handle()}};
	if (!graph_.add(estimate, occlusion_->handle(), bindings, frame)) return false;
	frame.effect.w = 1.f;
	bindings[1].texture = occlusion_->handle();
	return graph_.add(apply, ao_->handle(), bindings, frame) && graph_.execute(cmd, ao_->handle());
}

bool PostProcess::resolve(PipelineCache& cache, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* output,
	SDL_GPUTextureFormat outputFormat, const RenderSettings& settings)
{
	graph_.reset();
	const bool srgb = outputFormat == SDL_GPU_TEXTUREFORMAT_R8G8B8A8_UNORM_SRGB || outputFormat == SDL_GPU_TEXTUREFORMAT_B8G8R8A8_UNORM_SRGB;
	auto* composite = cache.fullscreen(MaterialKind::PostProcess, outputFormat);
	auto* filter = bloom_.empty() ? nullptr : cache.fullscreen(MaterialKind::PostProcess, format);
	if (!composite) return false;
	const float strength = filter ? std::clamp(settings.bloomIntensity, 0.f, 3.f) : 0.f;
	auto* lookup = post_ ? settings.getColorLookup() : nullptr;
	if (lookup && (!lookup->handle() || lookup->height() < 2 || lookup->width() != lookup->height() * lookup->height())) lookup = nullptr;
	auto draw = [&](Stage stage, Texture2D* source, Texture2D* detail, SDL_GPUTexture* target) {
		const struct {
			Vector4 sourceInfo;
			Vector4 effect, grading;
		} frame{{1.f / source->width(), 1.f / source->height(), float(stage), toneMap_ ? float(settings.toneMapping) : 0.f},
			{toneMap_ ? std::exp2(std::clamp(settings.exposure, -8.f, 8.f)) : 1.f, std::max(0.f, settings.bloomThreshold),
				std::clamp(settings.bloomScatter, 0.f, 1.f), strength},
			{lookup ? float(lookup->height()) : 0.f, std::clamp(settings.colorLookupContribution, 0.f, 1.f), srgb ? 1.f : 0.f, 0}};
		const SDL_GPUTextureSamplerBinding bindings[] = {
			{source->handle(), sampler_->handle()}, {detail->handle(), sampler_->handle()},
			{lookup ? lookup->handle() : source->handle(), sampler_->handle()}};
		return graph_.add(stage == Stage::Composite ? composite : filter, target, bindings, frame);
	};
	auto* source = current_;
	if (filter)
	{
		for (auto& level : bloom_)
		{
			const auto stage = source == current_ ? Stage::Prefilter : Stage::Downsample;
			if (!draw(stage, source, source, level.down->handle())) return false;
			source = level.down.get();
		}
		for (size_t i = bloom_.size() - 1; i > 0; --i)
		{
			auto& level = bloom_[i - 1];
			if (!draw(Stage::Upsample, source, level.down.get(), level.up->handle())) return false;
			source = level.up.get();
		}
	}
	return draw(Stage::Composite, current_, source, output) && graph_.execute(cmd, output);
}

bool PostProcess::filterEnvironment(const Scene& scene, RenderView& view, PipelineCache& cache, SDL_GPUCommandBuffer* cmd)
{
	auto& data = view.data;
	auto* source = view.sky ? view.sky->getPanorama() : nullptr;
	const ReflectionProbe* selected = nullptr;
	for (auto* probe : scene.world().probes)
	{
		if (!probe->customBakedTexture || !view.includes(probe->getNode()) ||
			(selected && selected->importance >= probe->importance)) continue;
		auto p = probe->getNode()->worldMatrix().inverse().transformPoint(view.eye);
		if (std::abs(p.x - probe->center.x) <= probe->size.x * 0.5f &&
			std::abs(p.y - probe->center.y) <= probe->size.y * 0.5f &&
			std::abs(p.z - probe->center.z) <= probe->size.z * 0.5f) selected = probe;
	}
	if (selected) source = selected->customBakedTexture.get();
	data.ambient.w = std::max(0.f, selected ? selected->intensity : scene.renderSettings()->reflectionIntensity);
	auto* texture = source && source->handle() ? source->handle() : nullptr;
	const auto& sun = data.sun[0];
	Environment params{};
	if (texture)
		params.panorama = selected ? Vector4{1, 0, 1, 0.5f / source->height()} : data.panorama;
	else
	{
		params.zenith = data.zenith;
		params.horizon = data.horizon;
		params.ground = data.ground;
		if (view.sky)
		{
			params.sun = {-sun.direction.x, -sun.direction.y, -sun.direction.z, std::max(0.f, view.sky->sunIntensity)};
			params.radiance = sun.color;
		}
	}
	if (environment_ && source_ == texture && !std::memcmp(&params, &baked_, sizeof(params))) return true;
	auto* pipeline = cache.fullscreen(MaterialKind::EnvironmentFilter, format);
	if (!pipeline) return false;
	if (!repeat_) repeat_ = GpuSampler::linearRepeat(cache.device());
	auto result = attachment(cache.device(), 256, 1024);
	if (!result || !repeat_) return false;
	SDL_GPUColorTargetInfo color{};
	color.texture = result->handle();
	color.load_op = SDL_GPU_LOADOP_DONT_CARE;
	color.store_op = SDL_GPU_STOREOP_STORE;
	auto* pass = SDL_BeginGPURenderPass(cmd, &color, 1, nullptr);
	if (!pass) return false;
	const SDL_GPUTextureSamplerBinding input{texture ? texture : cache.defaultMaterial().map->handle(), repeat_->handle()};
	SDL_BindGPUGraphicsPipeline(pass, pipeline);
	SDL_BindGPUFragmentSamplers(pass, 0, &input, 1);
	SDL_PushGPUFragmentUniformData(cmd, 0, &params, sizeof(params));
	SDL_DrawGPUPrimitives(pass, 3, 1, 0, 0);
	SDL_EndGPURenderPass(pass);
	RenderStats::draw(RenderStats::Pass::PostProcess, 3);
	baked_ = params;
	source_ = texture;
	environment_ = std::move(result);
	return true;
}

Matrix PostProcess::jitter(const Matrix& vp) const
{
	if (!temporal_) return vp;
	// Eight centred Halton (2,3) samples, expressed in pixel units.
	constexpr float sequence[][2] = {{0,-0.16667f},{-0.25f,0.16667f},{0.25f,-0.38889f},
		{-0.375f,-0.05556f},{0.125f,0.27778f},{-0.125f,-0.27778f},{0.375f,0.05556f},{-0.4375f,0.38889f}};
	const auto& sample = sequence[sample_ % 8];
	Matrix shift = Matrix::identity();
	shift._41 = 2.f * sample[0] / scene_->width();
	shift._42 = 2.f * sample[1] / scene_->height();
	return shift * vp;
}

// Camera reprojection already accounts for static geometry. Draw the moving
// subset against the retained scene depth, without disturbing the color buffer.
static bool objectMotion(RenderView& view, const RenderList& list, SDL_GPUCommandBuffer* cmd,
	PipelineCache& cache, SDL_GPUTexture* target, const Matrix& vp)
{
	++view.frameIndex;
	SDL_GPURenderPass* pass = nullptr;
	PipelineCache::TargetScope scope(cache, PostProcess::format);
	for (const auto& item : list.opaque)
	{
		if (!item.mesh || (item.material && item.material->kind != MaterialKind::Lit)) continue;
		auto* node = item.drawable->getNode();
		auto& state = view.motion[item.drawable];
		if (state.lastFrame != view.frameIndex)
		{
			state.lastFrame = view.frameIndex;
			const auto world = node->worldMatrix();
			if (state.node != node->id()) state.joints.clear();
			state.previous = state.node == node->id() ? state.world : world;
			state.node = node->id();
			state.world = world;
		}
		if (dynamic_cast<StaticMeshRenderer*>(item.drawable) &&
			!std::memcmp(state.world.v, state.previous.v, sizeof(Matrix))) continue;
		if (!pass)
		{
			SDL_GPUColorTargetInfo color{};
			color.texture = target;
			color.load_op = SDL_GPU_LOADOP_LOAD;
			color.store_op = SDL_GPU_STOREOP_STORE;
			SDL_GPUDepthStencilTargetInfo depth{};
			depth.texture = view.buffers.target.depth();
			depth.load_op = SDL_GPU_LOADOP_LOAD;
			depth.store_op = SDL_GPU_STOREOP_STORE;
			depth.stencil_load_op = SDL_GPU_LOADOP_DONT_CARE;
			depth.stencil_store_op = SDL_GPU_STOREOP_DONT_CARE;
			view.begin(cmd, MeshPass::Motion);
			pass = SDL_BeginGPURenderPass(cmd, &color, 1, &depth);
			if (!pass) return false;
		}
		item.drawable->draw(view, cmd, pass, vp, RenderPassKind::Opaque, item);
	}
	if (pass) SDL_EndGPURenderPass(pass);
	std::erase_if(view.motion, [&](const auto& entry) { return entry.second.lastFrame != view.frameIndex; });
	for (auto& [drawable, state] : view.motion)
	{
		auto* skin = dynamic_cast<const SkinnedMeshRenderer*>(drawable);
		if (!skin || !skin->skeleton() || skin->jointCount() != skin->skeleton()->jointCount()) continue;
		state.joints.resize(skin->jointCount());
		for (int j = 0; j < skin->jointCount(); ++j)
			if (auto* joint = skin->joint(j)) state.joints[j] = joint->worldMatrix() * skin->skeleton()->inverseBind(j);
	}
	return true;
}

bool PostProcess::execute(PipelineCache& cache, SDL_GPUCommandBuffer* cmd, RenderView& view, const RenderList& list,
	const Camera& camera, const Matrix& unjittered, const RenderSettings& settings, bool opaque)
{
	if (opaque ? !beforeTransparent() : (!dof_ && !temporal_)) return true;
	graph_.reset();
	enum class Stage { ReduceDepth, Motion, Reflections, Scattering, Defocus, Temporal };
	struct Params
	{
		Matrix reprojection, inverseVP;
		Vector4 lens, texel, camera, options, fog;
		Color fogColor;
		Vector4 key, sun;
		Matrix cascades[4];
		Vector4 splits, atlas;
	} frame{};
	const auto p = camera.proj(float(camera.width()) / camera.height());
	const Matrix vp = jitter(unjittered);
	// Use the same sample offset on both poses so static surfaces have zero velocity.
	view.previousVP = hasHistory_ ? jitter(previousVP_) : vp;
	frame.inverseVP = vp.inverse();
	frame.reprojection = view.previousVP * frame.inverseVP;
	frame.lens = {1.f / p._11, 1.f / p._22, p._33, p._43};
	frame.camera = {view.eye, 1};
	frame.options = {settings.reflectionStrength, std::max(camera.focusDistance, 0.01f),
		std::clamp(camera.maxBlurRadius, 0.f, 16.f), 0};
	frame.fog = {settings.volumetricFogDensity, settings.fogHeightFalloff, camera.farClip, 0};
	frame.fogColor = linearColor(settings.fogColor);
	const auto& sun = view.data.sun[0];
	frame.key = sun.color;
	frame.sun = {-sun.direction.x, -sun.direction.y, -sun.direction.z, 0};
	const auto& shadow = view.data.shadow;
	if (sun.direction.w == 0 && shadow.atlas.x > 0)
	{
		std::copy_n(shadow.projection, 4, frame.cascades);
		frame.splits = shadow.splits;
		frame.atlas = {shadow.atlas.x, 0, 0, shadow.distance.y};
	}

	// Each node reads immutable inputs. Alternate same-format targets after the last reader.
	const SDL_GPUTextureSamplerBinding depth{view.buffers.target.depth(), nearest_->handle()};
	auto draw = [&](Stage stage, SDL_GPUTextureSamplerBinding input, SDL_GPUTextureSamplerBinding aux,
		SDL_GPUTextureSamplerBinding extra, Texture2D* output, SDL_GPUTextureFormat fmt, unsigned w, unsigned h) {
		auto* pipeline = cache.fullscreen(MaterialKind::ScreenEffects, fmt);
		if (!pipeline) return false;
		frame.texel = {1.f / w, 1.f / h, float(stage), hasHistory_ ? 1.f : 0.f};
		const SDL_GPUTextureSamplerBinding bindings[]{input, depth, aux, extra};
		return graph_.add(pipeline, output->handle(), bindings, frame);
	};
	auto sample = [&](Texture2D* tex) { return SDL_GPUTextureSamplerBinding{tex->handle(), sampler_->handle()}; };
	const auto w = camera.width(), h = camera.height();
	auto filter = [&](Stage stage, SDL_GPUTextureSamplerBinding aux, SDL_GPUTextureSamplerBinding extra) {
		auto* next = current_ == scene_.get() ? scratch_.get() : scene_.get();
		if (!draw(stage, sample(current_), aux, extra, next, sceneFormat_, w, h)) return false;
		current_ = next;
		return true;
	};
	if (opaque)
	{
		if (ssr_)
		{
			constexpr auto zFormat = SDL_GPU_TEXTUREFORMAT_R32_FLOAT;
			if (!draw(Stage::ReduceDepth, depth, depth, depth, halfZ_.get(), zFormat, w, h) ||
				!draw(Stage::ReduceDepth, {halfZ_->handle(), nearest_->handle()}, depth, depth, quarterZ_.get(),
					zFormat, halfZ_->width(), halfZ_->height()) ||
				!filter(Stage::Reflections, {normals(), nearest_->handle()}, {quarterZ_->handle(), nearest_->handle()}))
				return false;
		}
		if (fog_ && !filter(Stage::Scattering, view.buffers.shadows.binding(depth), depth)) return false;
		return graph_.execute(cmd, color());
	}
	if (dof_ && !filter(Stage::Defocus, depth, depth)) return false;
	if (temporal_)
	{
		if (!draw(Stage::Motion, depth, depth, depth, motion_.get(), format, w, h) ||
			!graph_.execute(cmd, motion_->handle())) return false;
		if (!hasHistory_) view.motion.clear();
		if (!objectMotion(view, list, cmd, cache, motion_->handle(), vp)) return false;
		graph_.reset();
		auto* next = history_[sample_ % 2].get();
		auto* old = hasHistory_ ? history_[(sample_ + 1) % 2].get() : current_;
		if (!draw(Stage::Temporal, sample(current_), {motion_->handle(), nearest_->handle()}, sample(old), next, format, w, h))
			return false;
		current_ = next;
		if (!graph_.execute(cmd, color())) return false;
		previousVP_ = unjittered;
		hasHistory_ = true;
		++sample_;
		return true;
	}
	return graph_.execute(cmd, color());
}
