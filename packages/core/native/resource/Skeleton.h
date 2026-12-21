#pragma once
#include "Resource.h"
#include "math_types.hpp"
#include <vector>
#include "Skeleton.generated.h"

// Shared rig data in vertex joint-index order. Scene nodes and poses belong to each instance.
NB3DClass()
class Skeleton : public Resource
{
	GENERATED_BODY()
public:
	static constexpr int maxJoints = 128;

	Skeleton() : Resource({}) {}
	bool load(const std::string& path) override;

	NB3DFunction()
	std::string name() const { return m_name; }
	NB3DFunction()
	int rootNode() const { return m_root; }
	NB3DFunction()
	int jointCount() const { return int(m_joints.size()); }
	NB3DFunction()
	int jointNode(int index) const { return valid(index) ? m_joints[index].node : -1; }
	NB3DFunction()
	std::string jointName(int index) const { return valid(index) ? m_joints[index].name : ""; }
	NB3DFunction()
	int parentJoint(int index) const { return valid(index) ? m_joints[index].parent : -1; }
	NB3DFunction()
	Matrix restPose(int index) const { return valid(index) ? m_joints[index].rest : Matrix::identity(); }
	NB3DFunction()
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
