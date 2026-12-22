#pragma once
#include "GpuObjects.h"
#include "Resource.h"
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

struct SubMesh
{
	uint32_t first = 0;
	uint32_t count = 0;
};

NB3DClass()
class Mesh : public Resource
{
	GENERATED_BODY()
public:
	Mesh() : Resource({}) {}
	bool load(const std::string& path) override;

	NB3DFunction()
	static SharedPtr<Mesh> loadImported(std::string source, std::string artifact);

	std::vector<SubMesh> subMeshes;
	NB3DFunction()
	int subMeshCount() const { return int(subMeshes.size()); }
	SharedPtr<GpuBuffer> vb;
	SharedPtr<GpuBuffer> ib;

	const MeshVertexBufferLayout& layout() const { return m_layout; }
	NB3DFunction()
	bool skinned() const;
	NB3DFunction()
	AABB bounds() const;
	void setBounds(const AABB& box) { m_box = box; }
	int jointCount() const { return m_jointCount; }
	void setJointCount(int count) { m_jointCount = count; }
	const std::string& skinPath() const { return m_skinPath; }
	static SharedPtr<Mesh> create(SDL_GPUDevice* device, const MeshVertexBufferLayout& layout, const void* vb, uint32_t vbBytes, const void* ib, uint32_t ibBytes, bool keepGeometry = true);
	const std::vector<Vector3>& positions() const { return m_positions; }
	const std::vector<uint32_t>& indices() const { return m_indices; }

private:
	friend class MeshBuilder;
	friend class ModelAsset;
	std::string m_skinPath;
	MeshVertexBufferLayout m_layout;
	std::vector<Vector3> m_positions;
	std::vector<uint32_t> m_indices;
	AABB m_box;
	int m_jointCount = 0;
};

class MeshBuilder
{
public:
	std::vector<uint32_t> indices;
	std::vector<SubMesh> subMeshes;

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
