#include "ModelAsset.h"
#include "ResourceCache.h"
#include <SDL3_image/SDL_image.h>
#include <memory>
#include <algorithm>
#include <array>
#include <charconv>
#include <fstream>
#include <stdexcept>

namespace
{
using Json = nlohmann::json;
using Vec2 = std::array<float, 2>;
using Vec3 = std::array<float, 3>;
using Vec4 = std::array<float, 4>;
using Joints = std::array<uint16_t, 4>;

void require(bool condition, const char* message)
{
	if (!condition) throw std::runtime_error(message);
}

// A small directory lets each subasset load without decoding the rest of the model.
constexpr uint32_t artifactMagic = 0x334D4256; // VBM3
struct ArtifactSection { uint64_t offset, length; };

enum class Section { Info, Mesh, Clip, Texture, Skeleton, Count };
using Header = std::array<uint32_t, size_t(Section::Count)>;
Json readArtifact(const std::string& path, Section type, int index = 0)
{
	std::ifstream file(path, std::ios::binary | std::ios::ate);
	if (!file) return {};
	const auto size = uint64_t(file.tellg());
	file.seekg(0);
	Header header{};
	file.read(reinterpret_cast<char*>(header.data()), sizeof(header));
	if (!file || header[0] != artifactMagic || index < 0) return {};
	// Info is always the first entry. The other header fields count sections by kind.
	if (type != Section::Info && uint32_t(index) >= header[size_t(type)]) return {};
	uint64_t entry = 0, count = 1;
	for (size_t i = 1; i < header.size(); ++i)
	{
		if (i == size_t(type)) entry = count + uint32_t(index);
		count += header[i];
	}
	const uint64_t payload = sizeof(header) + count * sizeof(ArtifactSection);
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

void ModelAsset::write(const std::string& output, const Json& info, const Json& meshes, const Json& clips,
	const Json& textures, const Json& skeletons)
{
	const Header header{artifactMagic, uint32_t(meshes.size()), uint32_t(clips.size()),
		uint32_t(textures.size()), uint32_t(skeletons.size())};
	std::vector<ArtifactSection> directory(1 + meshes.size() + clips.size() + textures.size() + skeletons.size());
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
	for (const auto& skeleton : skeletons) write(skeleton);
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
		int jointCount = 0;
		if (!asStatic && source.contains("jointCount"))
		{
			jointCount = source.at("jointCount").get<int>();
			const auto joints = source.at("joints").get<std::vector<Joints>>();
			const auto weights = source.at("weights").get<std::vector<Vec4>>();
			require(joints.size() == count && weights.size() == count && jointCount > 0 && jointCount <= Skeleton::maxJoints,
				"Invalid model skin artifact");
			for (const auto& ids : joints)
				for (const uint16_t id : ids)
					require(id < jointCount, "Invalid model joint index");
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
		mesh->setJointCount(jointCount);
		if (jointCount)
		{
			const auto info = readArtifact(artifact, Section::Info);
			const int skeleton = info.at("parts").at(part).at("skeleton").get<int>();
			mesh->m_skinPath = artifact + "#" + std::to_string(skeleton);
		}
		return mesh;
	}
	catch (...)
	{
		return nullptr;
	}
}

Json ModelAsset::readSkeleton(const std::string& path)
{
	const auto separator = path.rfind('#');
	if (separator == std::string::npos) return {};
	const auto end = path.data() + path.size();
	int index = 0;
	const auto [ptr, error] = std::from_chars(path.data() + separator + 1, end, index);
	if (error != std::errc{} || ptr != end || index < 0) return {};
	return readArtifact(path.substr(0, separator), Section::Skeleton, index);
}

SharedPtr<Skeleton> ModelAsset::loadSkeleton(std::string path, int index)
{
	if (path.empty() || index < 0) return nullptr;
	return ResourceCache::get().load<Skeleton>(path + "#" + std::to_string(index));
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
