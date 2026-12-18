#pragma once
#include "Component.h"
#include <array>
#include <cstdint>
#include "Camera.generated.h"

VibeClass()
class Camera : public Component
{
	GENERATED_BODY()
public:
	VibeProperty()
	float fov = 0.78539816f;
	VibeProperty()
	float nearClip = 0.1f;
	VibeProperty()
	float farClip = 1000.f;
	VibeProperty({ EditAnywhere: false })
	int cullingMask = 0x7fffffff;

	static void orbit(Node* node, const Vector3& at, float yaw, float pitch, float dist);
	Vector3 position() const;
	Matrix view() const;
	Matrix proj(float aspect) const;
	Matrix viewProj(uint32_t w, uint32_t h);
	bool unproject(float nx, float ny, float nz, float out[3]) const;
	uint32_t width() const { return m_w; }
	uint32_t height() const { return m_h; }
	bool ready() const { return m_ready; }

	VibeFunction()
	int visibleLODCount(int level) const { return level >= 0 && level < int(MaxLods) ? m_lodCounts[level] : 0; }

	static constexpr size_t MaxLods = 8;

private:
	friend class Scene;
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
