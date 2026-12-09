#pragma once
#include "Material.h"
#include "Ptr.h"
#include "math_types.hpp"
#include <SDL3/SDL_gpu.h>
#include <cstdint>
#include <vector>
#include "Mesh.generated.h"

class Texture2D;
class GpuSampler;
class GpuBuffer;

enum class VertexFormat : int
{
	Float32x2 = SDL_GPU_VERTEXELEMENTFORMAT_FLOAT2,
	Float32x3 = SDL_GPU_VERTEXELEMENTFORMAT_FLOAT3,
	Float32x4 = SDL_GPU_VERTEXELEMENTFORMAT_FLOAT4,
	Uint32 = SDL_GPU_VERTEXELEMENTFORMAT_UINT,
	Uint16x4 = SDL_GPU_VERTEXELEMENTFORMAT_USHORT4,
	Unorm8x4 = SDL_GPU_VERTEXELEMENTFORMAT_UBYTE4_NORM,
};

enum class VertexAttr : uint32_t
{
	Position,
	Normal,
	Uv0,
	Uv1,
	Color,
	JointWeight,
	JointIndex,
	Count
};

struct VertexAttrInfo
{
	VertexFormat format;
	uint32_t size;
};

inline constexpr VertexAttrInfo kVertexAttr[] = {
	{ VertexFormat::Float32x3, 12 },
	{ VertexFormat::Float32x3, 12 },
	{ VertexFormat::Float32x2, 8 },
	{ VertexFormat::Float32x2, 8 },
	{ VertexFormat::Float32x3, 12 },
	{ VertexFormat::Float32x4, 16 },
	{ VertexFormat::Uint16x4, 8 },
};

inline uint32_t AttrBit(VertexAttr a)
{
	return 1u << (uint32_t)a;
}

struct VertexBind
{
	VertexAttr attr;
	uint32_t location;
};

struct MeshVertexBufferLayout
{
	uint32_t mask = 0;
	uint32_t stride = 0;
	void add(VertexAttr attr);
	bool has(VertexAttr attr) const { return (mask & AttrBit(attr)) != 0; }
	uint32_t offset(VertexAttr attr) const;
	uint32_t Hash() const { return mask; }
	bool write(const VertexBind* desc, uint32_t n, SDL_GPUVertexAttribute* out) const;
};

struct Primitive
{
	uint32_t first = 0;
	uint32_t count = 0;
	int material = 0;
};

class InverseBindposes : public RefCounted
{
public:
	std::vector<Matrix> mats;
};

VibeClass()
class Mesh : public Resource
{
	GENERATED_BODY()
public:
	Mesh() : Resource({}) {}
	bool load(const std::string& path) override;

	VibeFunction()
	static std::vector<double> importObj(std::string source, std::string output);
	VibeFunction()
	static SharedPtr<Mesh> loadImported(std::string source, std::string artifact);

	std::vector<Primitive> primitives;
	std::vector<SharedPtr<Material>> materials;
	SharedPtr<GpuBuffer> vb;
	SharedPtr<GpuBuffer> ib;

	const MeshVertexBufferLayout& layout() const { return m_layout; }
	VibeFunction()
	bool skinned() const;
	VibeFunction()
	std::string assetPath() const { return Path(); }
	VibeFunction()
	AABB bounds() const;
	void setBounds(const AABB& box) { m_box = box; }
	InverseBindposes* inverseBindposes() const { return m_binds.get(); }
	void setInverseBindposes(InverseBindposes* poses) { m_binds = poses; }
	static SharedPtr<Mesh> create(SDL_GPUDevice* device, const MeshVertexBufferLayout& layout, const void* vb, uint32_t vbBytes, const void* ib, uint32_t ibBytes);

private:
	friend class MeshBuilder;
	MeshVertexBufferLayout m_layout;
	AABB m_box;
	SharedPtr<InverseBindposes> m_binds;
};

class MeshBuilder
{
public:
	std::vector<uint32_t> indices;
	std::vector<Primitive> primitives;
	std::vector<SharedPtr<Material>> materials;

	void insertAttribute(VertexAttr attr, const void* data, uint32_t count);
	SharedPtr<Mesh> build(SDL_GPUDevice* device);

private:
	struct Slot
	{
		uint32_t count = 0;
		std::vector<uint8_t> data;
	};

	uint32_t vertexCount() const;

	Slot m_slot[(uint32_t)VertexAttr::Count];
};
