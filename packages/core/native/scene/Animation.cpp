#include "Animation.h"
#include "Node.h"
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

void AnimationPlayer::setClip(AnimationClip* clip)
{
	m_clip = clip;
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
	m_clock += ms;
}

void AnimationPlayer::restart()
{
	m_clock = 0;
}

void AnimationPlayer::setHold(int hold)
{
	setHold((uint32_t)hold);
}

void AnimationPlayer::advance(double ms)
{
	advance((uint64_t)ms);
}

void AnimationPlayer::addTarget(Node* node, double boneId)
{
	if (!node)
		return;
	m_targets.push_back({ WeakPtr<Node>(node), (uint32_t)boneId });
}

void AnimationPlayer::setFrameStep(double step)
{
	if (step >= 1. && step <= UINT32_MAX) setStep(uint32_t(step));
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
	m_targets.clear();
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
	uint32_t dw = (uint32_t)(m_clock / m_step);
	dw %= m_hold * ticks;
	uint32_t tick = dw / m_hold;
	if (tick >= ticks)
		tick = ticks - 1;
	return tick;
}

static bool BadMat(const Matrix& m)
{
	return fabsf(m._11) > 100.f || fabsf(m._41) > 100.f;
}

void AnimationPlayer::apply()
{
	ZoneScopedN("Anim");
	uint32_t frame = tick();
	for (const Target& t : m_targets)
	{
		if (!t.node)
			continue;
		const Matrix* s = m_clip ? m_clip->sample(frame, t.boneId) : nullptr;
		if (s && !BadMat(*s))
			t.node->setLocal(*s);
		else
			t.node->setLocal(Matrix());
	}
}
