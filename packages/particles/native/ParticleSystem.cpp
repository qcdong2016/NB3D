#include "Renderer.h"
#include "ParticleSystem.h"
#include "Scene.h"
#include "Shader.h"
#include "RenderStats.h"
#include <SDL3/SDL.h>
#include <algorithm>
#include <bit>
#include <cmath>

namespace {
constexpr float radians = 0.01745329252f;
constexpr double tick = 1. / 60.;
Vector3 add(Vector3 a, Vector3 b) { return {a.x+b.x, a.y+b.y, a.z+b.z}; }
Vector3 scale(Vector3 v, float k) { return {v.x*k, v.y*k, v.z*k}; }
Vector3 sub(Vector3 a, Vector3 b) { return add(a, scale(b, -1)); }
float length(Vector3 v) { return glm_vec3_norm(v.v); }
Vector3 originOf(const Matrix& m) { return {m._41, m._42, m._43}; }
}

ParticleSystem::ParticleSystem()
{
	setPass(RenderPassKind::Transparent);
	setDrawable(true);
}

void ParticleSystem::onSceneSet(Scene* scene)
{
	if (auto* old = getScene(); old && old != scene) old->removeRenderPreparation(this);
	Drawable::onSceneSet(scene);
	if (scene) scene->addRenderPreparation(this);
}

float ParticleSystem::random()
{
	return std::generate_canonical<float, 24>(m_random);
}

void ParticleSystem::clear()
{
	releaseFence();
	m_steps.clear();
	m_slots = 0;
	m_countDirty = false;
	m_ready = false;
	m_count = 0;
	m_fraction = 0;
}

void ParticleSystem::stop()
{
	clear();
	m_initialized = true;
	m_playing = m_manual = false;
	m_elapsed = m_accumulator = 0;
	m_random.seed(randomSeed);
	m_previous = m_node ? originOf(m_node->worldMatrix()) : Vector3{};
}

void ParticleSystem::restart()
{
	stop();
	m_playing = true;
	if (prewarm && looping)
	{
		// Limit the synchronous work when loading large effects.
		m_elapsed = std::max(0.f, startDelay);
		simulate(std::min(10.f, duration));
		m_accumulator = 0;
		m_elapsed = 0;
	}
}

void ParticleSystem::play()
{
	if (!m_initialized || (!looping && m_elapsed >= startDelay + duration && empty())) restart();
	if (empty()) m_manual = false;
	m_playing = true;
}

void ParticleSystem::pause()
{
	m_initialized = true;
	m_playing = false;
}

void ParticleSystem::emit(int count)
{
	if (!m_initialized) stop();
	if (count <= 0) return;
	if (!m_playing && empty())
	{
		m_manual = true;
		m_playing = true;
	}
	enqueue(count, 0, m_node ? originOf(m_node->worldMatrix()) : Vector3{}, false);
}

void ParticleSystem::enqueue(int count, int distributed, const Vector3& origin, bool integrate)
{
	if (maxParticles <= 0 || (!count && empty())) return;
	Step& step = m_steps.emplace_back();
	step.integrate = integrate;
	if (!count) return;
	m_spawnedSinceRead = true;
	step.count = uint32_t(count);
	step.distributed = uint32_t(distributed);
	step.seed = m_random();
	step.travel = Vector4(sub(origin, m_previous), 0);
	const double period = std::max(tick, double(duration));
	const double time = std::max(0., m_elapsed - std::max(0.f, startDelay));
	const float phase = float((looping ? std::fmod(time, period) : std::min(time, period)) / period);
	step.originPhase = Vector4(origin, phase);
}

void ParticleSystem::step(double seconds, const Vector3& origin)
{
	if (prewarm && looping && !m_manual && m_elapsed + seconds <= startDelay)
	{
		m_elapsed += seconds;
		m_previous = origin;
		return;
	}
	int births = 0, distributed = 0;
	const double cycle = std::max(tick, double(duration));
	const double begin = m_elapsed - std::max(0.f, startDelay);
	m_elapsed += seconds;
	const double end = m_elapsed - std::max(0.f, startDelay);
	if (emissionEnabled && !m_manual && end > 0 && (looping || begin < cycle))
	{
		const double active = (looping ? end : std::min(end, cycle)) - std::max(0., begin);
		const auto delta = sub(origin, m_previous);
		m_fraction += std::max(0.f, emissionRate)*active + std::max(0.f, rateOverDistance)*length(delta)*active/seconds;
		const int count = int(std::min(m_fraction + 1.e-9, 1000000.));
		m_fraction = std::max(0., m_fraction - std::floor(m_fraction + 1.e-9));
		births = distributed = count;
		if (burstCount > 0)
		{
			const double interval = std::max(tick, double(burstInterval));
			double first = std::floor(std::max(0., begin+1.e-9)/cycle)*cycle;
			for (int i = 0; i < 2 && first < end && (looping || first < cycle); ++i, first += cycle)
			{
				const double start = first + std::max(0.f, burstTime);
				const double index = std::max(0., std::ceil((begin-start-1.e-9)/interval));
				const double at = start + index*interval;
				if (index < burstCycles && at < first+cycle && at < end-1.e-9 && random() < burstProbability)
					births = std::min(1000000, births + std::min(burstCount, 1000000));
			}
		}
	}
	enqueue(births, distributed, origin, true);
	m_previous = origin;
	if ((m_manual || (!looping && end >= cycle)) && empty()) m_playing = false;
}

void ParticleSystem::simulate(double seconds)
{
	if (!m_initialized) stop();
	if (!std::isfinite(seconds) || seconds <= 0) return;
	m_accumulator += std::min(seconds, 60.);
	const int steps = int((m_accumulator + 1e-8) / tick);
	m_accumulator -= steps * tick;
	const auto start = m_previous;
	const auto target = m_node ? originOf(m_node->worldMatrix()) : Vector3{};
	for (int i = 1; i <= steps; ++i)
		step(tick, add(start, scale(sub(target, start), float(i)/steps)));
}

void ParticleSystem::updateRender(double seconds)
{
	pollCount();
	if (!m_initialized)
	{
		if (playOnAwake) restart();
		else stop();
	}
	if (m_playing) simulate(seconds * std::clamp(simulationSpeed, 0.f, 16.f));
	runSimulation();
}

void ParticleSystem::draw(RenderView& renderView, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& vp, RenderPassKind, const RenderItem& item)
{
	if (!m_ready) return;
	auto& cache = PipelineCache::get();
	auto* pipeline = particlePipeline(cache, additive);
	if (!pipeline) return;
	const auto& fallback = cache.defaultMaterial();
	auto* sprite = texture.get();
	if (!sprite && material) sprite = material->getBaseColorTexture();
	SDL_GPUTextureSamplerBinding sampler{sprite ? sprite->handle() : fallback.map->handle(), fallback.sampler->handle()};
	SDL_GPUBufferBinding vb{m_instances->handle(), 0};
	SDL_BindGPUGraphicsPipeline(pass, pipeline);
	SDL_BindGPUVertexBuffers(pass, 0, &vb, 1);
	SDL_BindGPUFragmentSamplers(pass, 0, &sampler, 1);
	const struct { Matrix vp; Vector4 tile; FogUniforms fog; } frame{
		vp, {1.f / std::clamp(sheetEnabled ? columns : 1, 1, 1024),
			1.f / std::clamp(sheetEnabled ? rows : 1, 1, 1024), additive ? 1.f : 0.f, 0}, renderView.data.fog};
	SDL_PushGPUVertexUniformData(cmd, 0, &frame, sizeof(frame));
	SDL_DrawGPUPrimitivesIndirect(pass, m_indirect->handle(), 0, 1);
	RenderStats::draw(RenderStats::Pass::Transparent, 6, m_count);
}

ParticleSystem::~ParticleSystem()
{
	releaseFence();
}

void ParticleSystem::releaseFence()
{
	if (m_fence) SDL_ReleaseGPUFence(m_readback->Device(), m_fence);
	m_fence = nullptr;
}

void ParticleSystem::pollCount()
{
	if (!m_fence || !SDL_QueryGPUFence(m_readback->Device(), m_fence)) return;
	releaseFence();
	if (auto* value = static_cast<uint32_t*>(m_readback->map(false)))
	{
		m_count = int(*value);
		m_readback->unmap();
		if (!m_count && !m_spawnedSinceRead) m_slots = 0;
	}
}

ParticleSystem::Warmup ParticleSystem::batchWarmup(std::vector<Vector4>& data) const
{
	if (m_slots || m_steps.size() < 4 || m_steps.size() > 3600) return {};
	// A ring can replace the free-list scan only if no slot can wrap during
	// a particle's lifetime. For variable curves require the entire batch to fit.
	size_t window = m_steps.size();
	if (lifetimeMode != 1 && lifetimeMode != 2)
	{
		const double longest = lifetime + (lifetimeMode == 0 ? 0. : std::abs(double(lifetimeRandom)));
		if (longest < window*tick) window = size_t(std::ceil(std::max(0., longest)/tick))+2;
	}
	uint64_t active = 0;
	for (size_t i = 0; i < m_steps.size(); ++i)
	{
		if (!m_steps[i].integrate) return {};
		active += m_steps[i].count;
		if (i >= window) active -= m_steps[i-window].count;
		if (active > uint32_t(maxParticles) || active > 1000000) return {};
	}
	Warmup result{uint32_t(data.size())};
	for (const auto& step : m_steps)
	{
		++result.ticks;
		if (!step.count) continue;
		const uint32_t header[] = {result.total, step.distributed, step.seed, result.ticks};
		memcpy(&data.emplace_back(), header, sizeof(header));
		data.push_back(step.originPhase);
		data.push_back(step.travel);
		result.total += step.count;
		++result.records;
	}
	return result;
}

bool ParticleSystem::prepareBuffers(SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd, Warmup& warmup)
{
	const uint32_t capacity = uint32_t(std::clamp(maxParticles, 0, 1000000));
	if (!capacity) return false;
	constexpr auto storage = SDL_GPU_BUFFERUSAGE_COMPUTE_STORAGE_WRITE | SDL_GPU_BUFFERUSAGE_COMPUTE_STORAGE_READ;
	if (m_capacity < capacity || !m_pool || m_pool->Device() != device)
	{
		releaseFence();
		auto previous = m_pool;
		if (!previous || previous->Device() != device) m_slots = 0;
		m_capacity = 0;
		const auto padded = std::bit_ceil(std::max(128u, capacity));
		m_pool = GpuBuffer::create(device, capacity * 80, storage);
		m_scratch = GpuBuffer::create(device, padded * 16, storage);
		m_instances = GpuBuffer::create(device, capacity * 80, storage | SDL_GPU_BUFFERUSAGE_VERTEX);
		m_indirect = GpuBuffer::create(device, sizeof(SDL_GPUIndirectDrawCommand), storage | SDL_GPU_BUFFERUSAGE_INDIRECT);
		m_readback = GpuTransferBuffer::create(device, sizeof(uint32_t), SDL_GPU_TRANSFERBUFFERUSAGE_DOWNLOAD);
		if (!m_pool || !m_scratch || !m_instances || !m_indirect || !m_readback) return false;
		if (m_slots)
		{
			auto* copy = SDL_BeginGPUCopyPass(cmd);
			if (!copy) return false;
			const SDL_GPUBufferLocation src{previous->handle(), 0}, dst{m_pool->handle(), 0};
			SDL_CopyGPUBufferToBuffer(copy, &src, &dst, m_slots * 80, false);
			SDL_EndGPUCopyPass(copy);
		}
		m_capacity = capacity;
	}

	// See segment() in particles.slang. Upload only when an authored track changes.
	auto& data = m_staging;
	data.clear();
	data.resize(20);
	auto scalar = [&](int slot, const Float32Array& track,
		const Float32Array& tangents, bool fixed = false) {
		const auto keys = track.values();
		if (keys.empty() || keys.size()%2) return;
		const auto handles = tangents.values();
		const size_t count = keys.size()/2;
		data[slot] = {float(data.size()), float(count), 0, 0};
		for (size_t i = 0; i < count; ++i)
		{
			const float* h = handles.size() == (count-1)*5 && i+1 < count
				? handles.data() + i*5 : nullptr;
			data.emplace_back(float(keys[i*2]), fixed ? 2.f : h ? float(h[0]) : 0.f, 0, 0);
			data.emplace_back(float(keys[i*2+1]), 0, 0, 0);
			data.push_back(h ? Vector4(float(h[1]), float(h[2]), float(h[3]), float(h[4])) : Vector4{});
		}
	};
	auto colors = [&](int slot, const auto& track, const auto& alpha, bool fixed) {
		const auto keys = track.values();
		if (keys.size()%5 == 0)
		{
			data[slot] = {float(data.size()), float(keys.size()/5), 0, 0};
			for (size_t i = 0; i < keys.size(); i += 5)
			{
				data.emplace_back(float(keys[i]), fixed ? 2.f : 0.f, 0, 0);
				data.emplace_back(float(keys[i+1]), float(keys[i+2]), float(keys[i+3]), float(keys[i+4]));
			}
		}
		scalar(slot+1, alpha, {}, fixed);
	};
	scalar(0, gravityCurve, gravityCurveTangents);
	scalar(1, forceCurve, forceCurveTangents);
	scalar(2, speedCurve, speedCurveTangents);
	scalar(3, spinCurve, spinCurveTangents);
	if (sizeEnabled) scalar(4, sizeCurve, sizeCurveTangents);
	scalar(5, alphaCurve, alphaCurveTangents);
	colors(6, gradient, opacityStops, gradientFixed);
	colors(8, initialMinGradient, initialMinOpacity, initialMinFixed);
	colors(10, initialMaxGradient, initialMaxOpacity, initialMaxFixed);
	scalar(12, lifetimeMinCurve, lifetimeMinCurveTangents);
	scalar(13, lifetimeMaxCurve, lifetimeMaxCurveTangents);
	scalar(14, startSpeedMinCurve, startSpeedMinCurveTangents);
	scalar(15, startSpeedMaxCurve, startSpeedMaxCurveTangents);
	scalar(16, startSizeMinCurve, startSizeMinCurveTangents);
	scalar(17, startSizeMaxCurve, startSizeMaxCurveTangents);
	scalar(18, startRotationMinCurve, startRotationMinCurveTangents);
	scalar(19, startRotationMaxCurve, startRotationMaxCurveTangents);
	warmup = batchWarmup(data);
	const auto bytes = uint32_t(data.size()*sizeof(Vector4));
	if (!m_tracks || !m_transfer || m_tracks->Device() != device || m_tracks->Size() < bytes)
	{
		m_tracks = GpuBuffer::create(device, bytes, SDL_GPU_BUFFERUSAGE_COMPUTE_STORAGE_READ);
		m_transfer = GpuTransferBuffer::create(device, bytes);
		m_trackData.clear();
		if (!m_tracks || !m_transfer) return false;
	}
	if (data.size() == m_trackData.size() && !memcmp(data.data(), m_trackData.data(), bytes)) return true;
	auto* mapped = m_transfer->map(true);
	if (!mapped) return false;
	memcpy(mapped, data.data(), bytes);
	m_transfer->unmap();
	auto* copy = SDL_BeginGPUCopyPass(cmd);
	if (!copy) return false;
	const SDL_GPUTransferBufferLocation src{m_transfer->handle(), 0};
	const SDL_GPUBufferRegion dst{m_tracks->handle(), 0, bytes};
	SDL_UploadToGPUBuffer(copy, &src, &dst, true);
	SDL_EndGPUCopyPass(copy);
	m_trackData.swap(data);
	return true;
}

bool ParticleSystem::dispatch(SDL_GPUCommandBuffer* cmd, const Matrix* view)
{
	auto* device = PipelineCache::get().device();
	auto* pipeline = Shader::computePipeline(device, "particles", 4, 128, 1);
	Warmup warmup{};
	if (!pipeline || !prepareBuffers(device, cmd, warmup)) return false;
	// No particle can occupy a slot past the previous span plus requested births.
	// Keep sparse emitters cheap without waiting for a GPU counter.
	const uint32_t limit = uint32_t(std::clamp(maxParticles, 0, 1000000));
	uint32_t slots = std::min(m_slots, limit);
	for (const auto& step : m_steps) slots = std::min(limit, slots + step.count);
	if (!slots) return false;
	const uint32_t padded = std::bit_ceil(std::max(128u, slots));
	const uint32_t groups = (slots+127)/128;
	struct Settings
	{
		Matrix world, view;
		uint32_t op, slots, padded, initialized;
		uint32_t sequence, distance, additive, velocityEnabled;
		Step step;
		Vector4 low, high, modes;
		Warmup warmup;
		Vector4 emitter, offsetSpace, boxMode;
		Vector4 gravityDrag, forceLimit, velocitySpin;
		Color initialLow, initialHigh, startColor, endColor, randomTint, materialColor;
		Vector4 render, sheet, animation;
	};
	static_assert(sizeof(Settings) == 32*16);
	Settings settings{
		m_node ? m_node->worldMatrix() : Matrix::identity(), view ? *view : Matrix::identity(),
		0, slots, padded, m_slots, 0, 0, additive, velocityEnabled, {},
		{lifetime, startSpeed, startSize, startRotation},
		{lifetimeRandom, speedRandom, sizeRandom, rotationRandom},
		{float(lifetimeMode), float(startSpeedMode), float(startSizeMode), float(startRotationMode)}, warmup,
		{float(shapeEnabled ? shape : ParticleShape::Point), radius, 1-std::clamp(thickness, 0.f, 1.f), angle*radians},
		{shapeEnabled ? offset : Vector3{}, float(worldSpace)}, {boxSize, float(initialColorMode)},
		{gravity, std::exp(-std::max(0.f, limitEnabled ? drag : 0.f)*float(tick))},
		{forceEnabled ? force : Vector3{}, limitEnabled ? speedLimit : 0.f},
		{velocity, rotationEnabled ? spin*radians : 0.f},
		initialMinColor, initialMaxColor, startColor, endColor, randomTint, material ? material->baseColor : Color(1,1,1,1),
		{float(facing), stretch, std::clamp(softness, 0.f, 1.f), float(colorEnabled)},
		{float(std::clamp(sheetEnabled ? columns : 1, 1, 1024)), float(std::clamp(sheetEnabled ? rows : 1, 1, 1024)),
			float(frameRow), float(randomRow)},
		{frameRate, frameCycles, float(randomFrame), float(interpolateFrames)}
	};
	SDL_GPUStorageBufferReadWriteBinding outputs[] = {
		{m_pool->handle(), false}, {m_scratch->handle(), false},
		{m_indirect->handle(), false}, {m_instances->handle(), false}
	};
	enum Operation : uint32_t { Update, Allocate, Spawn, SortBlocks, MergeBlocks, MergeLocal, Billboards };
	auto run = [&](Operation op, uint32_t blocks) {
		settings.op = op;
		SDL_PushGPUComputeUniformData(cmd, 0, &settings, sizeof(settings));
		// Each new pass makes storage writes visible to the next dispatch.
		auto* pass = SDL_BeginGPUComputePass(cmd, nullptr, 0, outputs, 4);
		if (!pass) return false;
		SDL_BindGPUComputePipeline(pass, pipeline);
		auto* tracks = m_tracks->handle();
		SDL_BindGPUComputeStorageBuffers(pass, 0, &tracks, 1);
		SDL_DispatchGPUCompute(pass, blocks, 1, 1);
		SDL_EndGPUComputePass(pass);
		return true;
	};
	if (!view)
	{
		auto simulateBatch = [&] {
			return run(Update, groups) && run(Allocate, 1) && run(Spawn, groups);
		};
		if (warmup.records)
		{
			if (!simulateBatch()) return false;
		}
		else
		{
			uint32_t ticks = 0;
			for (const Step& step : m_steps)
			{
				ticks += step.integrate;
				if (!step.count && ticks < 256 && &step != &m_steps.back()) continue;
				settings.step = step;
				settings.step.integrate = ticks;
				if (!simulateBatch()) return false;
				settings.initialized = slots;
				ticks = 0;
			}
		}
		m_slots = slots;
		return true;
	}
	if (!additive)
	{
		if (!run(SortBlocks, padded/128)) return false;
		for (uint32_t seq = 256; seq <= padded; seq *= 2)
		{
			settings.sequence = seq;
			for (uint32_t distance = seq/2; distance >= 128; distance /= 2)
			{
				settings.distance = distance;
				if (!run(MergeBlocks, padded/128)) return false;
			}
			if (!run(MergeLocal, padded/128)) return false;
		}
	}
	return run(Billboards, groups);
}

void ParticleSystem::runSimulation()
{
	if (maxParticles <= 0) { clear(); return; }
	if (m_slots > uint32_t(maxParticles) && m_steps.empty()) m_steps.emplace_back();
	if (m_steps.empty() && (!m_countDirty || m_fence)) return;
	auto* device = PipelineCache::get().device();
	if (!device) return;
	auto* cmd = SDL_AcquireGPUCommandBuffer(device);
	if (!cmd) return;
	if (!m_steps.empty() && !dispatch(cmd, nullptr))
	{
		SDL_CancelGPUCommandBuffer(cmd);
		m_trackData.clear();
		SDL_LogError(SDL_LOG_CATEGORY_GPU, "Particle simulation failed: %s", SDL_GetError());
		clear();
		return;
	}
	m_steps.clear();
	m_countDirty = true;
	if (!m_fence)
	{
		auto* copy = SDL_BeginGPUCopyPass(cmd);
		if (copy)
		{
			const SDL_GPUBufferRegion src{m_indirect->handle(), sizeof(uint32_t), sizeof(uint32_t)};
			const SDL_GPUTransferBufferLocation dst{m_readback->handle(), 0};
			SDL_DownloadFromGPUBuffer(copy, &src, &dst);
			SDL_EndGPUCopyPass(copy);
			m_fence = SDL_SubmitGPUCommandBufferAndAcquireFence(cmd);
			m_countDirty = !m_fence;
			m_spawnedSinceRead = false;
			return;
		}
	}
	SDL_SubmitGPUCommandBuffer(cmd);
}

void ParticleSystem::prepareView(RenderView& scene, SDL_GPUCommandBuffer* cmd, const Matrix& view)
{
	if (!scene.includes(getNode()) || !scene.sees(worldBounds())) return;
	m_ready = false;
	pollCount();
	runSimulation();
	if (!m_slots || !rendererEnabled || (prewarm && looping && !m_manual && m_elapsed < startDelay)) return;
	m_ready = dispatch(cmd, &view);
}

void particles_init(class App&) {}
