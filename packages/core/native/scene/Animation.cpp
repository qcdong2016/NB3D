#include "Animation.h"
#include "Node.h"
#include "json.hpp"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <tracy/Tracy.hpp>

void AnimationClip::setKeys(std::vector<Matrix> keys, uint32_t ticks, uint32_t stride)
{
	m_keys = std::move(keys);
	m_ticks = ticks;
	m_stride = stride;
}

const Matrix* AnimationClip::sample(uint32_t tick, uint32_t boneId) const
{
	if (!m_ticks || !m_stride || tick >= m_ticks || boneId >= m_stride)
		return nullptr;
	size_t i = (size_t)tick * m_stride + boneId;
	if (i >= m_keys.size())
		return nullptr;
	return &m_keys[i];
}

bool AnimationClip::loadTracks(std::string_view text)
{
	try
	{
		const auto clip = nlohmann::json::parse(text);
		std::unordered_map<uint32_t, Track> tracks;
		double duration = 0;
		constexpr const char* properties[] = {"translation", "rotation", "scale"};
		for (const auto& data : clip.at("tracks"))
		{
			Track track{};
			for (size_t i = 0; i < std::size(properties); ++i)
			{
				const auto* path = properties[i];
				const auto& rest = data.at(path);
				if (!rest.is_array() || rest.size() != (i == 1 ? 4 : 3)) return false;
				for (size_t j = 0; j < rest.size(); ++j) track.rest[i][j] = rest[j].get<float>();
				const auto& channels = data.at("channels");
				if (!channels.contains(path)) continue;
				const auto& source = channels.at(path);
				auto& channel = track.channels[i];
				const auto mode = source.at("mode").get<std::string>();
				if (mode == "STEP") channel.mode = Interpolation::Step;
				else if (mode == "CUBICSPLINE") channel.mode = Interpolation::CubicSpline;
				else if (mode != "LINEAR") return false;
				channel.times = source.at("times").get<std::vector<float>>();
				channel.values = source.at("values").get<std::vector<Value>>();
				const size_t stride = channel.mode == Interpolation::CubicSpline ? 3 : 1;
				if (channel.times.empty() || channel.values.size() != channel.times.size() * stride) return false;
				float previous = -1;
				for (const float time : channel.times)
				{
					if (!std::isfinite(time) || time < 0 || time <= previous) return false;
					previous = time;
				}
				duration = std::max(duration, double(channel.times.back()));
			}
			if (!tracks.emplace(data.at("node").get<uint32_t>(), std::move(track)).second) return false;
		}
		if (tracks.empty()) return false;
		m_tracks = std::move(tracks);
		m_duration = duration;
		return true;
	}
	catch (...)
	{
		return false;
	}
}

AnimationClip::Value AnimationClip::Channel::sample(double seconds, bool rotation) const
{
	const bool cubic = mode == Interpolation::CubicSpline;
	const auto key = [&](size_t index) -> const Value& { return values[cubic ? index * 3 + 1 : index]; };
	if (seconds <= times.front()) return key(0);
	if (seconds >= times.back()) return key(times.size() - 1);
	const size_t right = size_t(std::upper_bound(times.begin(), times.end(), seconds) - times.begin());
	const size_t left = right - 1;
	if (mode == Interpolation::Step) return key(left);
	const float dt = times[right] - times[left];
	const float u = float((seconds - times[left]) / dt);
	Value a = key(left), b = key(right), result{};
	if (cubic)
	{
		const float u2 = u * u, u3 = u2 * u;
		const Value& outgoing = values[left * 3 + 2];
		const Value& incoming = values[right * 3];
		for (size_t i = 0; i < result.size(); ++i)
			result[i] = (2*u3 - 3*u2 + 1) * a[i] + (u3 - 2*u2 + u) * dt * outgoing[i] +
				(-2*u3 + 3*u2) * b[i] + (u3 - u2) * dt * incoming[i];
	}
	else if (rotation)
	{
		glm_quat_normalize(a.data());
		glm_quat_normalize(b.data());
		glm_quat_slerp(a.data(), b.data(), u, result.data());
	}
	else
	{
		for (size_t i = 0; i < result.size(); ++i) result[i] = std::lerp(a[i], b[i], u);
	}
	return result;
}

bool AnimationClip::sampleTrack(uint32_t target, double seconds, Matrix& result) const
{
	const auto found = m_tracks.find(target);
	if (found == m_tracks.end()) return false;
	const auto& track = found->second;
	auto values = track.rest;
	for (size_t i = 0; i < values.size(); ++i)
		if (!track.channels[i].times.empty()) values[i] = track.channels[i].sample(seconds, i == 1);
	auto [t, r, s] = values;
	glm_quat_normalize(r.data());
	result = Matrix::translate({t[0], t[1], t[2]}) * Matrix::rotate(Quat{r[0], r[1], r[2], r[3]}) *
		Matrix::scale({s[0], s[1], s[2]});
	return true;
}

AnimationPlayer::~AnimationPlayer()
{
	stopPose();
}

void AnimationPlayer::onSceneSet(Scene* scene)
{
	if (!scene) stopPose();
}

void AnimationPlayer::onNodeSet(Node* node)
{
	if (!node) stopPose();
}

void AnimationPlayer::setClip(AnimationClip* clip)
{
	if (m_clip.get() == clip) return;
	stopPose();
	m_clip = clip;
	restart();
}

void AnimationPlayer::stopPose()
{
	for (const auto& target : m_targets)
		if (auto* node = target.node.get()) node->clearAnimationPose(this);
}

void AnimationPlayer::applyTracks(double seconds)
{
	for (const auto& target : m_targets)
	{
		if (auto* node = target.node.get())
		{
			Matrix pose;
			if (m_clip->sampleTrack(target.boneId, seconds, pose)) node->setAnimationPose(this, pose);
		}
	}
}

void AnimationPlayer::seek(double seconds)
{
	if (!m_clip || !std::isfinite(seconds)) return;
	seconds = std::max(0., seconds);
	if (m_clip->hasTracks()) seconds = std::min(seconds, duration());
	m_clock = seconds * 1000.;
	if (m_clip->hasTracks()) applyTracks(seconds);
	else apply();
}

void AnimationPlayer::setStep(uint32_t step)
{
	m_step = step < 1 ? 1 : step;
}

void AnimationPlayer::setHold(uint32_t hold)
{
	m_hold = hold < 1 ? 1 : hold;
}

void AnimationPlayer::advance(uint64_t ms)
{
	advance(double(ms));
}

void AnimationPlayer::restart()
{
	m_clock = 0;
}

void AnimationPlayer::setHold(int hold)
{
	setHold(uint32_t(std::max(hold, 1)));
}

void AnimationPlayer::advance(double ms)
{
	if (!std::isfinite(ms) || ms <= 0) return;
	const double period = m_clip && m_clip->hasTracks() ? duration() * 1000. : double(count()) * m_step * m_hold;
	if (period > 0) m_clock = std::fmod(m_clock + std::fmod(ms, period), period);
}

void AnimationPlayer::addTarget(Node* node, double boneId)
{
	if (!node || !std::isfinite(boneId) || boneId < 0 || boneId > UINT32_MAX || boneId != std::floor(boneId))
		return;
	m_targets.push_back({ WeakPtr<Node>(node), (uint32_t)boneId });
}

void AnimationPlayer::setFrameStep(double step)
{
	if (step >= 1. && step <= UINT32_MAX) setStep(uint32_t(step));
}

void AnimationPlayer::setFrameHold(double hold)
{
	if (hold >= 1. && hold <= UINT32_MAX) setHold(uint32_t(hold));
}

std::vector<Node*> AnimationPlayer::getTargetNodes() const
{
	std::vector<Node*> nodes;
	nodes.reserve(m_targets.size());
	for (const auto& target : m_targets) nodes.push_back(target.node.get());
	return nodes;
}

void AnimationPlayer::setTargetNodes(const std::vector<Node*>& nodes)
{
	stopPose();
	m_targets.resize(nodes.size());
	for (size_t i = 0; i < nodes.size(); ++i) m_targets[i].node = nodes[i];
}

std::vector<double> AnimationPlayer::getTargetBones() const
{
	std::vector<double> bones;
	bones.reserve(m_targets.size());
	for (const auto& target : m_targets) bones.push_back(target.boneId);
	return bones;
}

void AnimationPlayer::setTargetBones(const std::vector<double>& bones)
{
	for (const double bone : bones)
		if (!std::isfinite(bone) || bone < 0 || bone > UINT32_MAX || bone != std::floor(bone)) return;
	stopPose();
	m_targets.resize(bones.size());
	for (size_t i = 0; i < bones.size(); ++i) m_targets[i].boneId = uint32_t(bones[i]);
}

Node* AnimationPlayer::targetNode(int index) const
{
	return index >= 0 && index < targetCount() ? m_targets[index].node.get() : nullptr;
}

double AnimationPlayer::targetBone(int index) const
{
	return index >= 0 && index < targetCount() ? m_targets[index].boneId : 0;
}

void AnimationPlayer::clearTargets()
{
	stopPose();
	m_targets.clear();
}

bool AnimationPlayer::load(std::string path)
{
	FILE* fp = std::fopen(path.c_str(), "rb");
	if (!fp)
		return false;
	uint32_t ticks = 0;
	uint32_t frames = 0;
	std::fread(&ticks, 4, 1, fp);
	std::fread(&frames, 4, 1, fp);
	bool ok = false;
	if (ticks > 0 && ticks < 10000 && frames > 0 && frames < 256)
	{
		std::vector<Matrix> keys((size_t)ticks * frames);
		if (std::fread(keys.data(), sizeof(Matrix), keys.size(), fp) == keys.size())
		{
			auto clip = makeShared<AnimationClip>(std::move(path));
			clip->setKeys(std::move(keys), ticks, frames);
			setClip(clip.get());
			restart();
			ok = true;
		}
	}
	std::fclose(fp);
	return ok;
}

void AnimationPlayer::setTargets(Node* const* nodes, const uint32_t* boneIds, int count)
{
	clearTargets();
	if (!nodes || !boneIds || count <= 0)
		return;
	m_targets.resize((size_t)count);
	for (int i = 0; i < count; ++i)
	{
		m_targets[i].node = nodes[i];
		m_targets[i].boneId = boneIds[i];
	}
}

uint32_t AnimationPlayer::count() const
{
	return m_clip ? m_clip->ticks() : 0;
}

uint32_t AnimationPlayer::tick() const
{
	uint32_t ticks = count();
	if (ticks <= 1)
		return 0;
	const double frame = std::floor(m_clock / m_step / m_hold);
	return uint32_t(std::fmod(frame, ticks));
}

void AnimationPlayer::apply()
{
	ZoneScopedN("Anim");
	if (!m_clip) return;
	if (m_clip->hasTracks())
	{
		const double length = duration();
		applyTracks(length > 0 ? std::fmod(m_clock / 1000., length) : 0);
		return;
	}
	const auto frame = tick();
	for (const auto& target : m_targets)
		if (auto* node = target.node.get())
			if (const Matrix* matrix = m_clip->sample(frame, target.boneId))
				node->setLocal(*matrix);
}
