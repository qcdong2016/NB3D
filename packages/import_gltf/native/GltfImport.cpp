#include "GltfImport.h"
#include "ModelAsset.h"
#include "TextureImport.h"
#define TINYGLTF_IMPLEMENTATION
#define TINYGLTF_NO_INCLUDE_JSON
#define TINYGLTF_NO_STB_IMAGE
#define TINYGLTF_NO_STB_IMAGE_WRITE
#include "GltfAccessors.h"
#include <algorithm>
#include <array>
#include <fstream>
#include <map>
#include <numeric>
#include <optional>

namespace
{
using namespace NB3DGltf;
using Json = nlohmann::json;
using Vec2 = std::array<float, 2>;
using Vec3 = std::array<float, 3>;
using Vec4 = std::array<float, 4>;
using Mat = std::array<float, 16>;
using Joints = std::array<uint16_t, 4>;

template<size_t N>
std::array<float, N> floats(const double* values)
{
	std::array<float, N> result;
	for (size_t i = 0; i < N; ++i)
	{
		result[i] = float(values[i]);
		require(std::isfinite(result[i]), "glTF value exceeds float range");
	}
	return result;
}

Mat packed(const Matrix& matrix)
{
	Mat values;
	std::memcpy(values.data(), matrix.v, sizeof(values));
	return values;
}

struct Transform
{
	Vec3 translation{ 0, 0, 0 };
	Vec4 rotation{ 0, 0, 0, 1 };
	Vec3 scale{ 1, 1, 1 };
};

Transform transform(const tinygltf::Node& node)
{
	Transform value;
	if (!node.translation.empty()) {
		require(node.translation.size() == 3, "Invalid glTF translation");
		value.translation = floats<3>(node.translation.data());
	}
	if (!node.rotation.empty()) {
		require(node.rotation.size() == 4, "Invalid glTF rotation");
		value.rotation = floats<4>(node.rotation.data());
		glm_quat_normalize(value.rotation.data());
	}
	if (!node.scale.empty()) {
		require(node.scale.size() == 3, "Invalid glTF scale");
		value.scale = floats<3>(node.scale.data());
	}
	return value;
}

Matrix localMatrix(const tinygltf::Node& node)
{
	if (!node.matrix.empty())
	{
		require(node.matrix.size() == 16, "Invalid glTF node matrix");
		const auto values = floats<16>(node.matrix.data());
		Matrix matrix;
		std::memcpy(matrix.v, values.data(), sizeof(matrix.v));
		return matrix;
	}
	const auto [t, r, s] = transform(node);
	return Matrix::translate({t[0], t[1], t[2]}) * Matrix::rotate(Quat{r[0], r[1], r[2], r[3]}) *
		Matrix::scale({s[0], s[1], s[2]});
}

std::optional<Accessor> attribute(const tinygltf::Model& model, const tinygltf::Primitive& primitive,
	const std::string& name, size_t width, size_t count = 0)
{
	const auto found = primitive.attributes.find(name);
	if (found == primitive.attributes.end()) return {};
	auto data = accessor(model, found->second);
	require((data.width == width || (name == "COLOR_0" && data.width == 4)) && (!count || data.count == count),
		"Invalid glTF vertex attribute dimensions");
	return data;
}

std::vector<uint32_t> indices(const tinygltf::Model& model, const tinygltf::Primitive& primitive, size_t count)
{
	std::vector<uint32_t> input;
	if (primitive.indices < 0)
	{
		input.resize(count);
		std::iota(input.begin(), input.end(), 0);
	}
	else
	{
		const auto& spec = at(model.accessors, primitive.indices);
		require(!spec.normalized && (spec.componentType == TINYGLTF_COMPONENT_TYPE_UNSIGNED_BYTE ||
			spec.componentType == TINYGLTF_COMPONENT_TYPE_UNSIGNED_SHORT ||
			spec.componentType == TINYGLTF_COMPONENT_TYPE_UNSIGNED_INT), "Invalid glTF index type");
		const auto source = accessor(model, primitive.indices);
		require(source.width == 1, "Invalid glTF index accessor");
		for (double value : source.values)
		{
			require(value < count, "glTF triangle index exceeds vertex count");
			input.push_back(uint32_t(value));
		}
	}
	const int mode = primitive.mode < 0 ? TINYGLTF_MODE_TRIANGLES : primitive.mode;
	require(input.size() >= 3, "glTF primitive has fewer than three indices");
	if (mode == TINYGLTF_MODE_TRIANGLES)
	{
		require(input.size() % 3 == 0, "Invalid glTF triangle index count");
		return input;
	}
	require(mode == TINYGLTF_MODE_TRIANGLE_STRIP || mode == TINYGLTF_MODE_TRIANGLE_FAN,
		"Only triangle, triangle strip, and triangle fan glTF primitives are supported");
	std::vector<uint32_t> result;
	for (size_t i = 2; i < input.size(); ++i)
	{
		const uint32_t a = mode == TINYGLTF_MODE_TRIANGLE_FAN ? input[0] : input[i - 2];
		const uint32_t b = input[i - 1], c = input[i];
		if (a != b && b != c && a != c)
		{
			const bool flip = mode == TINYGLTF_MODE_TRIANGLE_STRIP && (i & 1);
			result.insert(result.end(), {flip ? b : a, flip ? a : b, c});
		}
	}
	require(!result.empty(), "glTF primitive has no triangles");
	return result;
}

void generateNormals(const std::vector<Vec3>& positions, std::vector<Vec3>& normals, const std::vector<uint32_t>& triangles)
{
	for (size_t i = 0; i < triangles.size(); i += 3)
	{
		const auto a = triangles[i], b = triangles[i + 1], c = triangles[i + 2];
		vec3 ab, ac, normal;
		for (int axis = 0; axis < 3; ++axis)
		{
			ab[axis] = positions[b][axis] - positions[a][axis];
			ac[axis] = positions[c][axis] - positions[a][axis];
		}
		glm_vec3_cross(ab, ac, normal);
		for (auto index : {a, b, c}) glm_vec3_add(normals[index].data(), normal, normals[index].data());
	}
	for (auto& normal : normals) glm_vec3_normalize(normal.data());
}

struct Geometry
{
	std::vector<Vec3> positions, normals, colors;
	std::vector<Vec2> uv;
	std::vector<Vec4> weights;
	std::vector<Joints> joints;
	std::vector<uint32_t> triangles, counts;

	void append(const tinygltf::Model& model, const tinygltf::Primitive& primitive, size_t jointCount)
	{
		const auto position = attribute(model, primitive, "POSITION", 3);
		require(position.has_value(), "glTF primitive is missing POSITION");
		const size_t count = position->count;
		require(positions.size() + count <= 4000000, "glTF mesh exceeds the vertex limit");
		const auto normal = attribute(model, primitive, "NORMAL", 3, count);
		const auto color = attribute(model, primitive, "COLOR_0", 3, count);
		const auto texcoord = attribute(model, primitive, "TEXCOORD_0", 2, count);
		const auto elements = indices(model, primitive, count);
		const uint32_t first = uint32_t(positions.size());
		std::vector<Vec3> points(count), directions(count);
		for (size_t i = 0; i < count; ++i)
		{
			points[i] = floats<3>((*position)[i]);
			if (normal) directions[i] = floats<3>((*normal)[i]);
			colors.push_back(color ? floats<3>((*color)[i]) : Vec3{1, 1, 1});
			uv.push_back(texcoord ? floats<2>((*texcoord)[i]) : Vec2{});
		}
		if (!normal) generateNormals(points, directions, elements);
		positions.insert(positions.end(), points.begin(), points.end());
		normals.insert(normals.end(), directions.begin(), directions.end());
		require(triangles.size() + elements.size() <= 24000000, "glTF mesh exceeds the index limit");
		for (auto index : elements) triangles.push_back(first + index);
		counts.push_back(uint32_t(elements.size()));
		if (jointCount) appendWeights(model, primitive, count, jointCount);
	}

	void appendWeights(const tinygltf::Model& model, const tinygltf::Primitive& primitive, size_t count, size_t jointCount)
	{
		std::vector<std::pair<Accessor, Accessor>> sets;
		for (const auto& [name, unused] : primitive.attributes)
		{
			if (!name.starts_with("JOINTS_")) continue;
			auto joints = attribute(model, primitive, name, 4, count);
			auto weights = attribute(model, primitive, "WEIGHTS_" + name.substr(7), 4, count);
			require(weights.has_value(), "glTF skin joint set has no matching weights");
			sets.emplace_back(std::move(*joints), std::move(*weights));
		}
		require(primitive.attributes.contains("JOINTS_0") && !sets.empty(), "glTF skinned primitive has no joint data");
		std::array<double, Skeleton::maxJoints> combined{};
		for (size_t i = 0; i < count; ++i)
		{
			combined.fill(0);
			for (const auto& [ids, influence] : sets)
			{
				for (int j = 0; j < 4; ++j)
				{
					const double id = ids[i][j], weight = influence[i][j];
					require(id >= 0 && id < jointCount && id == std::floor(id) && weight >= 0 && weight <= 1,
						"Invalid glTF skin influence");
					combined[size_t(id)] += weight;
				}
			}
			Joints selected{};
			Vec4 selectedWeights{};
			float total = 0;
			for (size_t slot = 0; slot < 4; ++slot)
			{
				const auto best = std::max_element(combined.begin(), combined.begin() + jointCount);
				selected[slot] = uint16_t(best - combined.begin());
				selectedWeights[slot] = float(*best);
				total += selectedWeights[slot];
				*best = 0;
			}
			require(total > 0, "glTF vertex has no positive skin weights");
			for (float& weight : selectedWeights) weight /= total;
			joints.push_back(selected);
			weights.push_back(selectedWeights);
		}
	}
};

std::vector<Mat> skinMatrices(const tinygltf::Model& model, const tinygltf::Skin& skin)
{
	std::vector<Mat> result(skin.joints.size(), packed(Matrix::identity()));
	if (skin.inverseBindMatrices >= 0)
	{
		const auto data = accessor(model, skin.inverseBindMatrices);
		require(data.count >= result.size() && data.width == 16, "Invalid glTF inverse bind matrices");
		for (size_t i = 0; i < result.size(); ++i) result[i] = floats<16>(data[i]);
	}
	return result;
}

Json cookSkeleton(const tinygltf::Model& model, const tinygltf::Skin& skin,
	const std::vector<int>& parents, const std::vector<bool>& active)
{
	if (skin.skeleton >= 0)
	{
		at(model.nodes, skin.skeleton);
		require(active[skin.skeleton], "glTF skeleton root is outside the selected scene");
	}
	std::map<int, int> indices;
	for (const int node : skin.joints)
	{
		at(model.nodes, node);
		require(active[node], "glTF skin joint is outside the selected scene");
		require(indices.emplace(node, int(indices.size())).second, "Duplicate glTF skin joint");
	}
	const auto binds = skinMatrices(model, skin);
	Json joints = Json::array();
	for (const int node : skin.joints)
	{
		// Preserve palette order and fold intervening non-joint transforms into the local rest pose.
		Matrix rest = localMatrix(model.nodes[node]);
		int parent = parents[node];
		while (parent >= 0 && !indices.contains(parent))
		{
			rest = localMatrix(model.nodes[parent]) * rest;
			parent = parents[parent];
		}
		joints.push_back({{"node", node}, {"name", model.nodes[node].name},
			{"parent", parent < 0 ? -1 : indices.at(parent)}, {"rest", packed(rest)},
			{"inverseBind", binds[joints.size()]}});
	}
	return {{"name", skin.name}, {"root", skin.skeleton}, {"joints", std::move(joints)}};
}

Json cookGeometry(const tinygltf::Model& model, const tinygltf::Node& node, size_t& triangles)
{
	const auto* skin = node.skin >= 0 ? &at(model.skins, node.skin) : nullptr;
	const size_t jointCount = skin ? skin->joints.size() : 0;
	require(!skin || (jointCount && jointCount <= Skeleton::maxJoints), "glTF skins must contain 1 to 128 joints");
	Geometry geometry;
	for (const auto& primitive : at(model.meshes, node.mesh).primitives)
		geometry.append(model, primitive, jointCount);
	require(!geometry.triangles.empty(), "glTF mesh is empty");
	triangles += geometry.triangles.size() / 3;
	Json json = {{"positions", geometry.positions}, {"normals", geometry.normals}, {"uv", geometry.uv},
		{"colors", geometry.colors}, {"triangles", geometry.triangles}, {"counts", geometry.counts}};
	if (skin)
	{
		json["joints"] = geometry.joints;
		json["weights"] = geometry.weights;
		json["jointCount"] = jointCount;
	}
	return json;
}

Json cookClip(const tinygltf::Model& model, const tinygltf::Animation& animation, const std::vector<bool>& active)
{
	Json tracks = Json::array();
	std::map<int, Json> groups;
	float duration = 0;
	for (const auto& channel : animation.channels)
	{
		const auto& node = at(model.nodes, channel.target_node);
		const auto& path = channel.target_path;
		if (!active[channel.target_node] || path == "weights") continue;
		require(node.matrix.empty() && (path == "translation" || path == "rotation" || path == "scale"),
			"Invalid glTF animation target");
		const auto& sampler = at(animation.samplers, channel.sampler);
		const auto& mode = sampler.interpolation;
		require(mode == "LINEAR" || mode == "STEP" || mode == "CUBICSPLINE", "Unsupported glTF interpolation");
		const auto input = accessor(model, sampler.input);
		const auto data = accessor(model, sampler.output);
		const size_t width = path == "rotation" ? 4 : 3;
		require(input.width == 1 && data.width == width &&
			data.count == input.count * (mode == "CUBICSPLINE" ? 3 : 1), "Invalid glTF animation sampler dimensions");
		std::vector<float> times;
		for (size_t i = 0; i < input.count; ++i)
		{
			const float seconds = floats<1>(input[i])[0];
			require(seconds >= 0 && (times.empty() || times.back() < seconds), "glTF key times must increase");
			times.push_back(seconds);
		}
		duration = std::max(duration, times.back());
		std::vector<Vec4> values(data.count);
		for (size_t i = 0; i < data.count; ++i)
		{
			if (width == 4) values[i] = floats<4>(data[i]);
			else
			{
				const auto v = floats<3>(data[i]);
				values[i] = {v[0], v[1], v[2], 0};
			}
		}
		auto& group = groups[channel.target_node];
		if (group.is_null())
		{
			const auto [t, r, s] = transform(node);
			group = {{"node", channel.target_node}, {"translation", t}, {"rotation", r}, {"scale", s}, {"channels", Json::object()}};
		}
		require(!group["channels"].contains(path), "Duplicate glTF animation channel");
		group["channels"][path] = {{"mode", mode}, {"times", times}, {"values", values}};
	}
	for (auto& [id, group] : groups) tracks.push_back(std::move(group));
	return {{"duration", duration}, {"tracks", std::move(tracks)}};
}

std::vector<int> sceneRoots(const tinygltf::Model& model)
{
	if (!model.scenes.empty()) return at(model.scenes, model.defaultScene < 0 ? 0 : model.defaultScene).nodes;
	std::vector<bool> child(model.nodes.size());
	for (const auto& node : model.nodes)
		for (int id : node.children)
		{
			at(model.nodes, id);
			child[id] = true;
		}
	std::vector<int> roots;
	for (size_t i = 0; i < child.size(); ++i)
		if (!child[i]) roots.push_back(int(i));
	return roots;
}

bool importImage(tinygltf::Image* image, int index, std::string* error, std::string*, int, int,
	const unsigned char* bytes, int size, void* userData)
{
	auto& textures = *static_cast<std::vector<ImportedTexture>*>(userData);
	if (!bytes || size <= 0 || index < 0) return false;
	const auto label = image->uri.empty() ? "glTF image " + std::to_string(index) : image->uri;
	auto texture = importTextureFromMemory({bytes, size_t(size)}, label, {});
	if (texture.ktx.empty())
	{
		if (error) *error += "Could not import texture: " + label;
		return false;
	}
	if (size_t(index) >= textures.size()) textures.resize(size_t(index) + 1);
	textures[index] = std::move(texture);
	return true;
}
}

void GltfImport::cook(std::string source, std::string output)
{
	std::vector<ImportedTexture> importedImages;
	tinygltf::TinyGLTF reader;
	reader.SetImageLoader(importImage, &importedImages);
	tinygltf::Model model;
	std::string error, warning;
	std::ifstream input(source, std::ios::binary);
	char magic[4]{};
	input.read(magic, sizeof(magic));
	const bool binary = std::memcmp(magic, "glTF", 4) == 0;
	const bool loaded = binary ? reader.LoadBinaryFromFile(&model, &error, &warning, source) :
		reader.LoadASCIIFromFile(&model, &error, &warning, source);
	if (!loaded) throw std::runtime_error(error.empty() ? "Could not read glTF" : error);
	for (const auto& extension : model.extensionsRequired)
		require(extension.starts_with("KHR_materials_") || extension == "KHR_texture_transform" ||
			extension == "KHR_texture_basisu" || extension == "KHR_mesh_quantization", ("Unsupported required glTF extension: " + extension).c_str());

	const auto roots = sceneRoots(model);
	require(!roots.empty(), "glTF scene has no root nodes");
	std::vector<bool> active(model.nodes.size());
	std::vector<int> parents(model.nodes.size(), -1);
	std::vector<int> pending = roots;
	std::vector<int> order;
	while (!pending.empty())
	{
		const int id = pending.back();
		pending.pop_back();
		const auto& node = at(model.nodes, id);
		require(!active[id], "glTF scene must be an acyclic node tree");
		active[id] = true;
		order.push_back(id);
		for (auto it = node.children.rbegin(); it != node.children.rend(); ++it)
		{
			at(model.nodes, *it);
			parents[*it] = id;
			pending.push_back(*it);
		}
	}

	Json nodes = Json::object(), meshes = Json::array(), meshInfo = Json::array();
	Json clips = Json::array(), clipInfo = Json::array(), materials = Json::array();
	Json textures = Json::array(), textureInfo = Json::array();
	std::vector<int> imageIds(model.images.size(), -1);
	for (size_t i = 0; i < model.images.size(); ++i)
	{
		if (i >= importedImages.size() || importedImages[i].ktx.empty()) continue;
		auto& texture = importedImages[i];
		imageIds[i] = int(textures.size());
		textureInfo.push_back({{"name", model.images[i].name}, {"sourceId", std::to_string(i)}, {"width", texture.width},
			{"height", texture.height}, {"format", uint32_t(texture.format)}});
		textures.push_back(Json::binary(std::move(texture.ktx)));
	}
	for (size_t i = 0; i < model.materials.size(); ++i)
	{
		const auto& material = model.materials[i];
		const auto& pbr = material.pbrMetallicRoughness;
		require(pbr.baseColorFactor.size() == 4, "Invalid glTF base color");
		Json item{{"name", material.name}, {"sourceId", std::to_string(i)}, {"baseColor", floats<4>(pbr.baseColorFactor.data())},
			{"doubleSided", material.doubleSided}, {"alphaCutoff", material.alphaCutoff},
			{"alphaMode", material.alphaMode == "MASK" ? 1 : material.alphaMode == "BLEND" ? 2 : 0}};
		if (pbr.baseColorTexture.index >= 0 && pbr.baseColorTexture.texCoord == 0)
		{
			const auto& texture = at(model.textures, pbr.baseColorTexture.index);
			if (texture.source >= 0)
				if (const int id = at(imageIds, texture.source); id >= 0) item["texture"] = id;
		}
		materials.push_back(std::move(item));
	}
	// Several mesh parts may use the same ordered joint palette.
	Json skeletons = Json::array(), skeletonInfo = Json::array();
	std::map<int, size_t> skinIndices;
	auto skeletonIndex = [&](int id) {
		const auto [index, fresh] = skinIndices.try_emplace(id, skeletons.size());
		if (fresh)
		{
			const auto& skin = at(model.skins, id);
			skeletons.push_back(cookSkeleton(model, skin, parents, active));
			skeletonInfo.push_back({{"name", skin.name}, {"sourceId", std::to_string(id)}});
		}
		return index->second;
	};
	std::map<std::pair<int, int>, size_t> parts;
	size_t triangleCount = 0;
	for (const int id : order)
	{
		const auto& node = model.nodes[id];
		Json data = {{"name", node.name}, {"matrix", packed(localMatrix(node))}, {"children", node.children}};
		if (node.mesh >= 0)
		{
			const auto& mesh = at(model.meshes, node.mesh);
			const auto [part, fresh] = parts.try_emplace({node.mesh, node.skin}, meshes.size());
			if (fresh)
			{
				auto cooked = cookGeometry(model, node, triangleCount);
				meshInfo.push_back({{"name", mesh.name.empty() ? node.name : mesh.name},
					{"sourceId", std::to_string(node.mesh) + "/" + std::to_string(node.skin)},
					{"vertices", cooked["positions"].size()}, {"triangles", cooked["triangles"].size() / 3},
					{"subMeshes", mesh.primitives.size()}});
				if (node.skin >= 0) meshInfo.back()["skeleton"] = skeletonIndex(node.skin);
				meshes.push_back(std::move(cooked));
			}
			std::vector<int> slots;
			slots.reserve(mesh.primitives.size());
			for (const auto& primitive : mesh.primitives) slots.push_back(primitive.material);
			data["part"] = part->second;
			data["materials"] = std::move(slots);
		}
		nodes[std::to_string(id)] = std::move(data);
	}
	for (size_t i = 0; i < model.animations.size(); ++i)
	{
		const auto& animation = model.animations[i];
		auto clip = cookClip(model, animation, active);
		if (clip["tracks"].empty()) continue;
		std::vector<int> targets;
		for (const auto& track : clip["tracks"]) targets.push_back(track.at("node").get<int>());
		clipInfo.push_back({{"name", animation.name}, {"sourceId", std::to_string(i)}, {"duration", clip["duration"]}, {"targets", targets}});
		clips.push_back(std::move(clip));
	}
	const Json info{{"kind", "model"}, {"nodes", std::move(nodes)}, {"roots", roots}, {"clips", std::move(clipInfo)},
		{"skeletons", std::move(skeletonInfo)}, {"meshes", parts.size()}, {"triangles", triangleCount}, {"parts", std::move(meshInfo)},
		{"materials", std::move(materials)}, {"textures", std::move(textureInfo)}};
	ModelAsset::write(output, info, meshes, clips, textures, skeletons);
}

void import_gltf_init(class App&) {}
