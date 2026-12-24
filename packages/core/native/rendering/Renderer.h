#pragma once
#include "ClusterBuilder.h"
#include "Environment.h"
#include "ShadowAtlas.h"
#include "PostProcess.h"
#include "RenderList.h"
#include "RenderTarget.h"
#include "Node.h"
#include "PipelineCache.h"
#include <cmath>

// Authoring colors use the same sRGB convention as the inspector. Alpha remains linear.
inline Color linearColor(Color c)
{
	auto decode = [](float v) { return v <= 0.04045f ? v / 12.92f : std::pow((v + 0.055f) / 1.055f, 2.4f); };
	return {decode(c.r), decode(c.g), decode(c.b), c.a};
}

struct SunLight
{
	Vector4 direction, color;
};

struct ViewData
{
	ShadowUniforms shadow;
	FogUniforms fog;
	Vector4 ambient;
	SunLight sun[4];
	uint32_t sunMasks[4];
	Color zenith, horizon, ground;
	Vector4 screen, grid, slices, panorama;
	Vector4 viewX, viewY, viewZ;
};

struct RenderBuffers
{
	RenderTarget target;
	PostProcess post;
	ShadowAtlas shadows;
	ClusterBuilder clusters;
};

struct MotionHistory
{
	uint64_t node = 0;
	uint64_t lastFrame = 0;
	Matrix world, previous;
	std::vector<Matrix> joints;
};

struct RenderView
{
	RenderBuffers buffers;
	ViewData data{};
	MeshPass phase = MeshPass::Forward;
	Vector3 eye{};
	float time = 0;
	uint32_t cullingMask = 0;
	vec4 frustum[6]{};
	std::unordered_map<Node*, uint32_t> pickIds;
	const Skybox* sky = nullptr;
	uint64_t frameIndex = 0;
	std::unordered_map<const Drawable*, MotionHistory> motion;
	Matrix previousVP;
	void setFrustum(const Matrix& vp);
	bool sees(const AABB& box) const;
	bool includes(const Node* node) const { return node && (cullingMask & (1u << node->layer())); }
	bool picking() const { return phase == MeshPass::Picking; }
	float pickId(Node* node) const { return float(pickIds.at(node)); }
	void begin(SDL_GPUCommandBuffer* cmd, MeshPass pass);
};

class Renderer
{
public:
	RenderView view;
	bool render(Scene& scene, SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd, SDL_GPUTexture* color,
		uint32_t width, uint32_t height, Camera& camera);
private:
	std::vector<Drawable*> visible_;
	RenderList list_;
	MeshInstanceBatches instances_;
};
