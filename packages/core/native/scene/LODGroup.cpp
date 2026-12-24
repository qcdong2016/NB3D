#include "LODGroup.h"
#include <SDL3/SDL_timer.h>
#include <algorithm>
#include <cmath>

namespace {
double fadeDuration = 0.25;
}

double LODGroup::crossFadeAnimationDuration()
{
	return fadeDuration;
}

bool LODGroup::setCrossFadeAnimationDuration(double seconds)
{
	if (!std::isfinite(seconds) || seconds <= 0.) return false;
	fadeDuration = seconds;
	return true;
}

std::vector<Mesh*> LODGroup::lowerMeshes() const
{
	std::vector<Mesh*> result;
	for (const auto& mesh : m_lower) result.push_back(mesh.get());
	return result;
}

void LODGroup::setLowerMeshes(const std::vector<Mesh*>& meshes)
{
	m_lower.assign(meshes.begin(), meshes.begin() + std::min(meshes.size(), Camera::MaxLods - 1));
	recalculateBounds();
}

void LODGroup::setMesh(Mesh* mesh)
{
	assignMesh(mesh);
	recalculateBounds();
}

std::vector<Material*> LODGroup::getMaterials() const
{
	auto slots = MeshRenderer::getMaterials();
	for (const auto& mesh : m_lower)
		if (mesh && size_t(mesh->subMeshCount()) > slots.size()) slots.resize(mesh->subMeshCount());
	return slots;
}

void LODGroup::setScreenHeights(const std::vector<double>& values)
{
	if (values.empty() || values.size() > Camera::MaxLods) return;
	double upper = 1.0;
	for (double value : values)
	{
		if (!std::isfinite(value) || value < 0 || value >= upper) return;
		upper = value;
	}
	m_heights = values;
	m_widths.resize(values.size(), 0.2);
	m_transitions.clear();
}

void LODGroup::setFadeWidths(const std::vector<double>& values)
{
	if (values.size() != m_heights.size()) return;
	m_widths = values;
	for (auto& width : m_widths) width = std::isfinite(width) ? std::clamp(width, 0., 1.) : 0.;
}

void LODGroup::recalculateBounds()
{
	m_bounds = StaticMeshRenderer::localBounds();
	for (const auto& mesh : m_lower)
		if (mesh && mesh->bounds().valid())
		{
			m_bounds.include(mesh->bounds().min());
			m_bounds.include(mesh->bounds().max());
		}
	setDrawable(m_bounds.valid());
	m_transitions.clear();
	markMoved();
}

Mesh* LODGroup::levelMesh(int level) const
{
	if (level < 0) return nullptr;
	if (!level) return GetMesh();
	return size_t(level) <= m_lower.size() ? m_lower[level - 1].get() : nullptr;
}

void LODGroup::previewHeight(Camera* camera, double height)
{
	m_previewCamera = camera;
	m_preview = height;
}

void LODGroup::animate(int target, Camera* camera)
{
	const double duration = fadeDuration;
	const double now = double(SDL_GetTicks()) * 0.001;
	auto state = std::find_if(m_transitions.begin(), m_transitions.end(),
		[camera](const Transition& entry) { return entry.camera.get() == camera; });
	if (state == m_transitions.end())
	{
		std::erase_if(m_transitions, [](const Transition& entry) { return entry.camera.expired(); });
		m_transitions.push_back({WeakPtr<Camera>(camera), target, target, now});
		return;
	}
	if (target != state->target)
	{
		const auto elapsed = now - state->start;
		const bool reverse = target == state->from && elapsed < duration;
		state->from = state->target;
		state->target = target;
		state->start = reverse ? now - (duration - elapsed) : now;
	}
	if (state->from == target || now - state->start >= duration) return;
	const float progress = float((now - state->start) / duration);
	m_level = target < 0 ? state->from : target;
	m_other = target < 0 ? -1 : state->from;
	m_lodCoverage = target < 0 ? 1.f - progress : progress;
}

bool LODGroup::selectLOD(const Vector3& eye, float projectionScale, Camera* camera, bool shadow)
{
	const auto bounds = worldBounds();
	const auto center = bounds.center(), low = bounds.min(), high = bounds.max();
	const float size = std::max({high.x - low.x, high.y - low.y, high.z - low.z});
	const float distance = std::hypot(center.x - eye.x, center.y - eye.y, center.z - eye.z);
	const double height = m_preview >= 0 && camera && camera == m_previewCamera.get()
		? m_preview : size * projectionScale / std::max(distance, 0.0001f);
	m_level = m_other = -1;
	m_lodCoverage = 1.f;
	double upper = 1.;
	for (size_t i = 0; i < m_heights.size(); ++i)
	{
		const double lower = m_heights[i];
		if (height >= lower)
		{
			m_level = int(i);
			if (m_fadeMode == LODFadeMode::CrossFade && !animateCrossFade)
			{
				const double width = (upper - lower) * m_widths[i];
				if (width > 0 && height < lower + width)
				{
					m_lodCoverage = float((height - lower) / width);
					if (i + 1 < m_heights.size()) m_other = int(i + 1);
				}
			}
			break;
		}
		upper = lower;
	}
	if (shadow) return renderMesh() != nullptr;
	if (camera && m_fadeMode == LODFadeMode::CrossFade && animateCrossFade) animate(m_level, camera);
	else m_transitions.clear();
	if (m_lodCoverage <= 0 || !renderMesh())
	{
		m_level = m_other;
		m_other = -1;
		m_lodCoverage = 1.f - m_lodCoverage;
	}
	return renderMesh() && m_lodCoverage > 0;
}
