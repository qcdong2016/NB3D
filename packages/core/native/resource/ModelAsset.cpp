#include "ModelAsset.h"
#include "ResourceCache.h"
#include <SDL3_image/SDL_image.h>
#include <memory>
#include <algorithm>
#include <array>
#include <cstring>
#include <fstream>
#include <stdexcept>

namespace
{
using Json = nlohmann::json;
using Vec2 = std::array<float, 2>;
using Vec3 = std::array<float, 3>;
using Vec4 = std::array<float, 4>;
using Mat = std::array<float, 16>;
using Joints = std::array<uint16_t, 4>;

void require(bool condition, const char* message)
{
	if (!condition) throw std::runtime_error(message);
}

// A small directory lets each mesh and animation load without decoding the rest of the model.
constexpr uint32_t artifactMagic = 0x324D4256; // VBM2
struct ArtifactSection { uint64_t offset, length; };

enum class Section { Info, Mesh, Clip, Texture };
Json readArtifact(const std::string& path, Section type, int index = 0)
{
	std::ifstream file(path, std::ios::binary | std::ios::ate);
	if (!file) return {};
	const auto size = uint64_t(file.tellg());
	file.seekg(0);
	std::array<uint32_t, 4> header{};
	file.read(reinterpret_cast<char*>(header.data()), sizeof(header));
	if (!file || header[0] != artifactMagic || index < 0) return {};
	uint64_t entry = 0;
	if (type == Section::Mesh)
	{
		if (uint32_t(index) >= header[1]) return {};
		entry = 1 + uint64_t(index);
	}
	else if (type == Section::Clip)
	{
		if (uint32_t(index) >= header[2]) return {};
		entry = 1 + uint64_t(header[1]) + uint64_t(index);
	}
	else if (type == Section::Texture)
	{
		if (uint32_t(index) >= header[3]) return {};
		entry = 1 + uint64_t(header[1]) + header[2] + uint64_t(index);
	}
	const uint64_t payload = sizeof(header) + (1 + uint64_t(header[1]) + header[2] + header[3]) * sizeof(ArtifactSection);
	if (payload > size) return {};
	file.seekg(sizeof(header) + entry * sizeof(ArtifactSection));
	ArtifactSection section{};
	file.read(reinterpret_cast<char*>(&section), sizeof(section));
	if (!file || section.offset < payload || section.offset > size || section.length > size - section.offset ||
		section.length > 512 * 1024 * 1024) return {};
	file.seekg(section.offset);
	std::vector<uint8_t> bytes(size_t(section.length));
	file.read(reinterpret_cast<char*>(bytes.data()), bytes.size());
	return file ? Json::from_cbor(bytes, true, false) : Json{};
}

}

void ModelAsset::write(const std::string& output, const Json& info, const Json& meshes, const Json& clips, const Json& textures)
{
	const std::array<uint32_t, 4> header{artifactMagic, uint32_t(meshes.size()), uint32_t(clips.size()), uint32_t(textures.size())};
	std::vector<ArtifactSection> directory(1 + meshes.size() + clips.size() + textures.size());
	std::ofstream file(output, std::ios::binary);
	file.write(reinterpret_cast<const char*>(header.data()), sizeof(header));
	file.write(reinterpret_cast<const char*>(directory.data()), directory.size() * sizeof(ArtifactSection));
	size_t index = 0;
	const auto write = [&](const Json& section) {
		const auto bytes = Json::to_cbor(section);
		require(bool(file), "Could not write model artifact");
		directory[index++] = {uint64_t(file.tellp()), bytes.size()};
		file.write(reinterpret_cast<const char*>(bytes.data()), bytes.size());
	};
	write(info);
	for (const auto& mesh : meshes) write(mesh);
	for (const auto& clip : clips) write(clip);
	for (const auto& texture : textures) write(texture);
	file.seekp(sizeof(header));
	file.write(reinterpret_cast<const char*>(directory.data()), directory.size() * sizeof(ArtifactSection));
	file.close();
	require(bool(file), "Could not write model artifact");
}

std::string ModelAsset::info(std::string path)
{
	const auto data = readArtifact(path, Section::Info);
	return data.is_object() ? data.dump() : "";
}

SharedPtr<Mesh> ModelAsset::loadMesh(std::string artifact, int part, bool asStatic)
{
	auto* device = ResourceCache::get().device();
	if (!device || part < 0) return nullptr;
	try
	{
		const auto source = readArtifact(artifact, Section::Mesh, part);
		if (!source.is_object()) return nullptr;
		auto points = source.at("positions").get<std::vector<Vec3>>();
		const auto normals = source.at("normals").get<std::vector<Vec3>>();
		const auto colors = source.at("colors").get<std::vector<Vec3>>();
		const auto uv = source.at("uv").get<std::vector<Vec2>>();
		require(!points.empty() && points.size() <= 4000000 && normals.size() == points.size() &&
			colors.size() == points.size() && uv.size() == points.size(), "Invalid model mesh artifact");
		const uint32_t count = uint32_t(points.size());
		MeshBuilder builder;
		builder.insertAttribute(VertexAttr::Position, points.data(), count);
		builder.insertAttribute(VertexAttr::Normal, normals.data(), count);
		builder.insertAttribute(VertexAttr::Color, colors.data(), count);
		builder.insertAttribute(VertexAttr::Uv0, uv.data(), count);
		SharedPtr<InverseBindposes> binds;
		if (!asStatic && source.contains("binds"))
		{
			const auto joints = source.at("joints").get<std::vector<Joints>>();
			const auto weights = source.at("weights").get<std::vector<Vec4>>();
			const auto matrices = source.at("binds").get<std::vector<Mat>>();
			require(joints.size() == count && weights.size() == count && !matrices.empty() && matrices.size() <= 128,
				"Invalid model skin artifact");
			for (const auto& ids : joints)
				for (const uint16_t id : ids)
					require(id < matrices.size(), "Invalid model joint index");
			binds = makeShared<InverseBindposes>();
			for (const auto& matrix : matrices)
			{
				Matrix converted;
				std::memcpy(converted.v, matrix.data(), sizeof(matrix));
				binds->mats.push_back(converted);
			}
			builder.insertAttribute(VertexAttr::JointIndex, joints.data(), count);
			builder.insertAttribute(VertexAttr::JointWeight, weights.data(), count);
		}
		builder.indices = source.at("triangles").get<std::vector<uint32_t>>();
		require(builder.indices.size() <= 24000000 && std::all_of(builder.indices.begin(), builder.indices.end(),
			[count](uint32_t i) { return i < count; }), "Invalid model artifact index");
		size_t offset = 0;
		for (const uint32_t length : source.at("counts").get<std::vector<uint32_t>>())
		{
			require(length && length % 3 == 0 && length <= builder.indices.size() - offset, "Invalid model submesh");
			builder.subMeshes.push_back({uint32_t(offset), length});
			offset += length;
		}
		require(offset == builder.indices.size(), "Invalid model submesh coverage");
		auto mesh = builder.build(device);
		if (!mesh) return nullptr;
		AABB bounds;
		for (const auto& point : points)
			for (int axis = 0; axis < 3; ++axis)
			{
				bounds.v[0][axis] = std::min(bounds.v[0][axis], point[axis]);
				bounds.v[1][axis] = std::max(bounds.v[1][axis], point[axis]);
			}
		mesh->setBounds(bounds);
		if (binds) mesh->setInverseBindposes(binds.get());
		return mesh;
	}
	catch (...)
	{
		return nullptr;
	}
}

SharedPtr<AnimationClip> ModelAsset::loadClip(std::string artifact, int index)
{
	if (index < 0) return nullptr;
	try
	{
		const auto source = readArtifact(artifact, Section::Clip, index);
		if (!source.is_object()) return nullptr;
		auto clip = makeShared<AnimationClip>(artifact + "#" + std::to_string(index));
		if (clip->loadTracks(source.dump())) return clip;
	}
	catch (...)
	{
	}
	return nullptr;
}


namespace
{
using Surface = std::unique_ptr<SDL_Surface, decltype(&SDL_DestroySurface)>;

Surface textureSurface(Json& texture)
{
	if (!texture.is_object()) return Surface(nullptr, SDL_DestroySurface);
	const int width = texture.at("width").get<int>(), height = texture.at("height").get<int>();
	auto& pixels = texture.at("pixels").get_binary();
	if (width <= 0 || height <= 0 || width > 16384 || height > 16384 ||
		pixels.size() != size_t(width) * height * 4) return Surface(nullptr, SDL_DestroySurface);
	return Surface(SDL_CreateSurfaceFrom(width, height, SDL_PIXELFORMAT_RGBA32, pixels.data(), width * 4), SDL_DestroySurface);
}
}

bool ModelAsset::exportTexture(std::string path, int index, std::string output)
{
	try
	{
		auto texture = readArtifact(path, Section::Texture, index);
		auto surface = textureSurface(texture);
		return surface && IMG_SavePNG(surface.get(), output.c_str());
	}
	catch (...) { return false; }
}

SharedPtr<StandardMaterial> ModelAsset::loadMaterial(std::string path, int index)
{
	try
	{
		const auto info = readArtifact(path, Section::Info);
		if (!info.is_object() || index < 0 || size_t(index) >= info.at("materials").size()) return nullptr;
		const auto& source = info.at("materials").at(size_t(index));
		const auto rgba = source.at("baseColor").get<Vec4>();
		auto material = makeShared<StandardMaterial>();
		material->baseColor = Color(rgba[0], rgba[1], rgba[2], rgba[3]);
		material->doubleSided = source.value("doubleSided", false);
		material->alphaMode = AlphaMode(source.value("alphaMode", 0));
		material->alphaCutoff = source.value("alphaCutoff", 0.5f);
		if (const int slot = source.value("texture", -1); slot >= 0)
		{
			auto texture = readArtifact(path, Section::Texture, slot);
			auto surface = textureSurface(texture);
			if (surface)
				material->baseColorTexture = Texture2D::uploadRGBA(ResourceCache::get().device(),
					surface->pixels, surface->w, surface->h);
		}
		return material;
	}
	catch (...) { return nullptr; }
}
