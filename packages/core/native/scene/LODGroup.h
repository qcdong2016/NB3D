#pragma once
#include "StaticMeshRenderer.h"
#include "Camera.h"
#include "LODGroup.generated.h"

NB3DEnum()
enum class LODFadeMode : uint8_t
{
	None,
	CrossFade,
};

NB3DClass()
class LODGroup : public StaticMeshRenderer
{
	GENERATED_BODY()
public:
	// The inherited mesh is level zero. Each height is the lower bound of a level.
	NB3DProperty({ Name: "lowerMeshes", Type: "std::vector<Mesh*>", Get: "lowerMeshes", Set: "setLowerMeshes" });
	NB3DProperty({ Name: "screenHeights", Type: "std::vector<double>", Get: "screenHeights", Set: "setScreenHeights" });
	NB3DProperty({ Name: "fadeWidths", Type: "std::vector<double>", Get: "fadeWidths", Set: "setFadeWidths" });
	NB3DProperty({ Name: "fadeMode", Type: "LODFadeMode", Get: "fadeMode", GetCall: "static_cast<int>(self->fadeMode())", Set: "setFadeMode" });
	LODFadeMode fadeMode() const { return m_fadeMode; }
	void setFadeMode(LODFadeMode mode) { m_fadeMode = mode; }
	NB3DProperty()
	bool animateCrossFade = true;

	std::vector<Mesh*> lowerMeshes() const;
	void setLowerMeshes(const std::vector<Mesh*>& meshes);
	std::vector<double> screenHeights() const { return m_heights; }
	void setScreenHeights(const std::vector<double>& values);
	std::vector<double> fadeWidths() const { return m_widths; }
	void setFadeWidths(const std::vector<double>& values);
	void setMesh(Mesh* mesh = nullptr) override;
	std::vector<Material*> getMaterials() const override;
	NB3DFunction()
	void recalculateBounds();
	NB3DFunction()
	static double crossFadeAnimationDuration();
	NB3DFunction()
	static bool setCrossFadeAnimationDuration(double seconds);
	NB3DFunction()
	void previewHeight(Camera* camera, double height);
	NB3DFunction()
	int currentLOD() const { return m_level; }
	AABB localBounds() const override { return m_bounds; }
	Mesh* renderMesh() const override { return levelMesh(m_level); }
	Mesh* transitionMesh() const override { return levelMesh(m_other); }
	bool selectLOD(const Vector3& eye, float projectionScale, Camera* camera, bool shadow = false);

private:
	LODFadeMode m_fadeMode = LODFadeMode::None;
	Mesh* levelMesh(int level) const;
	void animate(int target, Camera* camera);
	std::vector<SharedPtr<Mesh>> m_lower;
	std::vector<double> m_heights{0.01};
	std::vector<double> m_widths{0.2};
	AABB m_bounds;
	WeakPtr<Camera> m_previewCamera;
	double m_preview = -1.;
	int m_level = 0, m_other = -1;
	struct Transition
	{
		WeakPtr<Camera> camera;
		int target, from;
		double start;
	};
	std::vector<Transition> m_transitions;
};
