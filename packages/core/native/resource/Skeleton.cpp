#include "Skeleton.h"
#include "ModelAsset.h"
#include <array>
#include <cmath>
#include <cstring>
#include <unordered_set>

namespace
{
bool readMatrix(const nlohmann::json& value, Matrix& out)
{
	if (!value.is_array() || value.size() != 16) return false;
	const auto elements = value.get<std::array<float, 16>>();
	for (float element : elements)
		if (!std::isfinite(element)) return false;
	std::memcpy(out.v, elements.data(), sizeof(out.v));
	return true;
}
}

bool Skeleton::load(const std::string& path)
{
	try
	{
		const auto data = ModelAsset::readSkeleton(path);
		if (!data.is_object()) return false;
		const auto& bones = data.at("joints");
		if (!bones.is_array() || bones.empty() || bones.size() > maxJoints) return false;
		std::vector<Joint> joints(bones.size());
		std::unordered_set<int> nodes;
		for (size_t i = 0; i < bones.size(); ++i)
		{
			const auto& bone = bones[i];
			auto& joint = joints[i];
			joint.name = bone.at("name").get<std::string>();
			joint.node = bone.at("node").get<int>();
			joint.parent = bone.at("parent").get<int>();
			if (joint.node < 0 || !nodes.insert(joint.node).second ||
				joint.parent < -1 || joint.parent >= int(joints.size()) ||
				!readMatrix(bone.at("rest"), joint.rest) || !readMatrix(bone.at("inverseBind"), joint.inverseBind))
				return false;
		}
		// A parent can follow its children in the palette, but cannot form a cycle.
		for (const auto& joint : joints)
		{
			size_t depth = 0;
			for (int parent = joint.parent; parent >= 0; parent = joints[parent].parent)
				if (++depth >= joints.size()) return false;
		}
		const int root = data.at("root").get<int>();
		if (root < -1) return false;
		m_name = data.at("name").get<std::string>();
		m_root = root;
		m_joints = std::move(joints);
		path_ = path;
		return true;
	}
	catch (...) { return false; }
}
