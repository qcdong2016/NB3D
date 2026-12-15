#pragma once
#include "Resource.h"
#include "math_types.hpp"
#include <vector>
#include "Skeleton.generated.h"

// Shared rig data in vertex joint-index order. Scene nodes and poses belong to each instance.
VibeClass()
class Skeleton : public Resource
{
	GENERATED_BODY()
public:
	static constexpr int maxJoints = 128;

	Skeleton() : Resource({}) {}
	bool load(const std::string& path) override;

	VibeFunction()
	std::string name() const { return m_name; }
	VibeFunction()
	int rootNode() const { return m_root; }
	VibeFunction()
	int jointCount() const { return int(m_joints.size()); }
	VibeFunction()
	int jointNode(int index) const { return valid(index) ? m_joints[index].node : -1; }
	VibeFunction()
	std::string jointName(int index) const { return valid(index) ? m_joints[index].name : ""; }
	VibeFunction()
	int parentJoint(int index) const { return valid(index) ? m_joints[index].parent : -1; }
	VibeFunction()
	Matrix restPose(int index) const { return valid(index) ? m_joints[index].rest : Matrix::identity(); }
	VibeFunction()
	Matrix inverseBind(int index) const { return valid(index) ? m_joints[index].inverseBind : Matrix::identity(); }

private:
	struct Joint
	{
		std::string name;
		int node;   // Source node shared with animation tracks.
		int parent; // Palette index of the nearest ancestor joint, or -1.
		Matrix rest;
		Matrix inverseBind;
	};
	bool valid(int index) const { return index >= 0 && index < jointCount(); }

	std::string m_name;
	int m_root = -1;
	std::vector<Joint> m_joints;
};
