#pragma once

#include <array>
#include <cstdint>
#include <cstddef>

namespace RenderStats {

enum class Pass : uint8_t { Depth, Motion, Opaque, Transparent, Shadow, Debug, PostProcess, NB3DUI, Count };
enum class Primitive : uint8_t { Triangles, Lines };

struct Counts
{
	uint64_t draws = 0, triangles = 0, lines = 0;
	Counts operator+(const Counts& other) const
	{
		return {draws + other.draws, triangles + other.triangles, lines + other.lines};
	}
};

struct Frame
{
	std::array<Counts, static_cast<std::size_t>(Pass::Count)> passes{};
	uint64_t instanceBytes = 0, lightBytes = 0, localLights = 0, clusterReferences = 0, shadowViews = 0, cachedShadowViews = 0;
	uint64_t visible = 0, batches = 0, meshInstances = 0, instanceDrawsSaved = 0;
	const Counts& operator[](Pass pass) const { return passes[static_cast<std::size_t>(pass)]; }
	Counts scene() const { return (*this)[Pass::Depth] + (*this)[Pass::Motion] + (*this)[Pass::Opaque] + (*this)[Pass::Transparent] + (*this)[Pass::Shadow] + (*this)[Pass::Debug] + (*this)[Pass::PostProcess]; }
	Counts ui() const { return (*this)[Pass::NB3DUI]; }
};

// SDL_GPU recording for the client and its UI runs on the render thread.
inline thread_local Frame recording;

inline void draw(Pass pass, uint32_t elements, uint32_t instances = 1, Primitive primitive = Primitive::Triangles)
{
	if (!elements || !instances) return;
	auto& counts = recording.passes[static_cast<std::size_t>(pass)];
	++counts.draws;
	if (primitive == Primitive::Lines) counts.lines += uint64_t(elements / 2) * instances;
	else counts.triangles += uint64_t(elements / 3) * instances;
}

}
