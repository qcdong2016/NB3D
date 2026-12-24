#pragma once
#include "Component.h"
#include <array>
#include <cstdint>
#include "Camera.generated.h"

NB3DEnum()
enum class CameraClearFlags : uint8_t
{
	Skybox,
	SolidColor,
};

NB3DClass({ EditorHidden: true })
class Ray : public RefCounted
{
	GENERATED_BODY()
public:
	NB3DProperty()
	Vector3 origin{};
	NB3DProperty()
	Vector3 direction{0, 0, 1};
};

NB3DClass()
class Camera : public Component
{
	GENERATED_BODY()
public:
	NB3DProperty()
	bool allowHDR = true;
	NB3DProperty()
	bool allowPostProcessing = true;
	NB3DProperty()
	bool temporalAntiAliasing = false;
	NB3DProperty()
	bool depthOfField = false;
	NB3DProperty({ Range: "0.01,1000" })
	float focusDistance = 10.f;
	NB3DProperty({ Range: "0,16" })
	float maxBlurRadius = 5.f;
	NB3DProperty()
	float fov = 0.78539816f;
	NB3DProperty()
	float nearClip = 0.1f;
	NB3DProperty()
	float farClip = 1000.f;
	NB3DProperty({ Name: "clearFlags", Type: "CameraClearFlags", Get: "getClearFlags", GetCall: "static_cast<int>(self->getClearFlags())", Set: "setClearFlags" });
	CameraClearFlags getClearFlags() const { return m_clearFlags; }
	void setClearFlags(CameraClearFlags flags) { m_clearFlags = flags; }
	NB3DProperty()
	Color backgroundColor{0.12f, 0.12f, 0.14f};
	NB3DProperty({ EditAnywhere: false })
	int cullingMask = 0x7fffffff;

	static void orbit(Node* node, const Vector3& at, float yaw, float pitch, float dist);
	// Screen coordinates have their origin at the bottom left. Pass the logical
	// surface dimensions when the viewport is displayed at a different scale.
	NB3DFunction()
	SharedPtr<Ray> screenPointToRay(const Vector2& point, float width = 0.f, float height = 0.f) const;
	Vector3 position() const;
	Matrix view() const;
	Matrix proj(float aspect) const;
	Matrix viewProj(uint32_t w, uint32_t h);
	bool unproject(float nx, float ny, float nz, float out[3]) const;
	uint32_t width() const { return m_w; }
	uint32_t height() const { return m_h; }
	bool ready() const { return m_ready; }

	NB3DFunction()
	int visibleLODCount(int level) const { return level >= 0 && level < int(MaxLods) ? m_lodCounts[level] : 0; }

	static constexpr size_t MaxLods = 8;

private:
	friend class Renderer;
	CameraClearFlags m_clearFlags = CameraClearFlags::Skybox;
	std::array<int, MaxLods> m_lodCounts{};
	void apply(uint32_t w, uint32_t h);
	Matrix m_view;
	Matrix m_proj;
	Matrix m_vp;
	Matrix m_inv;
	uint32_t m_w = 0;
	uint32_t m_h = 0;
	bool m_ready = false;
};
