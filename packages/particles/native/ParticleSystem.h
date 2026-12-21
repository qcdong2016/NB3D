#pragma once
#include "Component.h"
#include "NumericArray.h"
#include "StandardMaterial.h"
#include <random>
#include "ParticleSystem.generated.h"

class PipelineCache;

VibeEnum()
enum class ParticleShape : uint8_t
{
	Point,
	Cone,
	Sphere,
	Hemisphere,
	Box,
	Circle,
};

VibeEnum()
enum class ParticleFacing : uint8_t
{
	Billboard,
	Stretched,
	Horizontal,
};

VibeClass({ Group: "Effects" })
class ParticleSystem : public Drawable
{
	GENERATED_BODY()
public:
	ParticleSystem();
	~ParticleSystem() override;
	VibeProperty()
	bool emissionEnabled = true;
	VibeProperty()
	bool shapeEnabled = true;
	VibeProperty()
	bool velocityEnabled = true;
	VibeProperty()
	bool forceEnabled = true;
	VibeProperty()
	bool limitEnabled = true;
	VibeProperty()
	bool sizeEnabled = true;
	VibeProperty()
	bool rotationEnabled = true;
	VibeProperty()
	bool colorEnabled = true;
	VibeProperty()
	bool sheetEnabled = true;
	VibeProperty()
	bool rendererEnabled = true;

	// Birth curves use normalized time within the emitter cycle.
	VibeProperty()
	int lifetimeMode = -1;
	VibeProperty()
	Float32Array lifetimeMinCurve;
	VibeProperty()
	Float32Array lifetimeMinCurveTangents;
	VibeProperty()
	Float32Array lifetimeMaxCurve;
	VibeProperty()
	Float32Array lifetimeMaxCurveTangents;
	VibeProperty()
	int startSpeedMode = -1;
	VibeProperty()
	Float32Array startSpeedMinCurve;
	VibeProperty()
	Float32Array startSpeedMinCurveTangents;
	VibeProperty()
	Float32Array startSpeedMaxCurve;
	VibeProperty()
	Float32Array startSpeedMaxCurveTangents;
	VibeProperty()
	int startSizeMode = -1;
	VibeProperty()
	Float32Array startSizeMinCurve;
	VibeProperty()
	Float32Array startSizeMinCurveTangents;
	VibeProperty()
	Float32Array startSizeMaxCurve;
	VibeProperty()
	Float32Array startSizeMaxCurveTangents;
	VibeProperty()
	int startRotationMode = -1;
	VibeProperty()
	Float32Array startRotationMinCurve;
	VibeProperty()
	Float32Array startRotationMinCurveTangents;
	VibeProperty()
	Float32Array startRotationMaxCurve;
	VibeProperty()
	Float32Array startRotationMaxCurveTangents;
	VibeProperty()
	int initialColorMode = 0;
	VibeProperty()
	Color initialMinColor = Color(1, 1, 1, 1);
	VibeProperty()
	Float32Array initialMinGradient;
	VibeProperty()
	Float32Array initialMinOpacity;
	VibeProperty()
	bool initialMinFixed = false;
	VibeProperty()
	Color initialMaxColor = Color(1, 1, 1, 1);
	VibeProperty()
	Float32Array initialMaxGradient;
	VibeProperty()
	Float32Array initialMaxOpacity;
	VibeProperty()
	bool initialMaxFixed = false;
	VibeProperty()
	bool gradientFixed = false;

	VibeProperty()
	bool playOnAwake = true;
	VibeProperty()
	bool looping = true;
	VibeProperty()
	bool prewarm = false;
	VibeProperty()
	bool worldSpace = true;
	VibeProperty()
	float duration = 3.f;
	VibeProperty()
	float startDelay = 0.f;
	VibeProperty({ Range: "0,16" })
	float simulationSpeed = 1.f;
	VibeProperty({ Range: "0,1000000" })
	int maxParticles = 1000;
	VibeProperty()
	int randomSeed = 1;
	VibeProperty()
	float emissionRate = 30.f;
	VibeProperty()
	float rateOverDistance = 0.f;
	VibeProperty()
	int burstCount = 0;
	VibeProperty()
	float burstTime = 0.f;
	VibeProperty()
	int burstCycles = 1;
	VibeProperty()
	float burstInterval = 0.1f;
	VibeProperty({ Range: "0,1" })
	float burstProbability = 1.f;

	VibeProperty({ Name: "shape", Type: "ParticleShape", Get: "getShape", GetCall: "static_cast<int>(self->shape)", Set: "setShape" });
	ParticleShape getShape() const { return shape; }
	void setShape(ParticleShape value) { shape = value; }
	ParticleShape shape = ParticleShape::Cone;
	VibeProperty()
	float radius = 0.25f;
	VibeProperty()
	Vector3 boxSize{1, 1, 1};
	VibeProperty({ Range: "0,180" })
	float angle = 20.f;
	VibeProperty({ Range: "0,1" })
	float thickness = 1.f;
	VibeProperty()
	Vector3 offset{0, 0, 0};

	VibeProperty()
	Vector3 gravity{0, -1, 0};
	// Ranges are sampled once at birth. Angles are in degrees.
	VibeProperty()
	float lifetime = 2.f;
	VibeProperty()
	float lifetimeRandom = 0.5f;
	VibeProperty()
	float startSpeed = 2.f;
	VibeProperty()
	float speedRandom = 0.5f;
	VibeProperty()
	float startSize = 0.2f;
	VibeProperty()
	float sizeRandom = 0.05f;
	VibeProperty()
	float startRotation = 0.f;
	VibeProperty()
	float rotationRandom = 0.f;
	VibeProperty()
	float spin = 0.f;
	VibeProperty()
	Color startColor{1, 1, 1, 1};
	VibeProperty()
	Color endColor{1, 1, 1, 0};
	VibeProperty()
	Color randomTint{1, 1, 1, 1};
	VibeProperty()
	Vector3 velocity{0, 0, 0};
	VibeProperty()
	Vector3 force{0, 0, 0};
	VibeProperty()
	float drag = 0.f;
	VibeProperty()
	float speedLimit = 0.f;

	// Normalized time followed by a scalar or RGBA. Empty tracks use the base properties.
	VibeProperty()
	Float32Array sizeCurve;
	VibeProperty()
	Float32Array speedCurve;
	VibeProperty()
	Float32Array spinCurve;
	VibeProperty()
	Float32Array forceCurve;
	VibeProperty()
	Float32Array gravityCurve;
	VibeProperty()
	Float32Array alphaCurve;
	// Each scalar segment stores mode, two normalized X positions and Y offsets from its endpoints.
	VibeProperty()
	Float32Array sizeCurveTangents;
	VibeProperty()
	Float32Array speedCurveTangents;
	VibeProperty()
	Float32Array spinCurveTangents;
	VibeProperty()
	Float32Array forceCurveTangents;
	VibeProperty()
	Float32Array gravityCurveTangents;
	VibeProperty()
	Float32Array alphaCurveTangents;
	VibeProperty()
	Float32Array gradient;
	// Independent opacity stops override the RGBA track's alpha before lifetime scaling.
	VibeProperty()
	Float32Array opacityStops;
	VibeProperty({ Name: "facing", Type: "ParticleFacing", Get: "getFacing", GetCall: "static_cast<int>(self->facing)", Set: "setFacing" });
	ParticleFacing getFacing() const { return facing; }
	void setFacing(ParticleFacing value) { facing = value; }
	ParticleFacing facing = ParticleFacing::Billboard;
	VibeProperty()
	float stretch = 0.1f;
	VibeProperty()
	bool additive = false;
	VibeProperty({ Range: "0,1" })
	float softness = 0.85f;
	VibeProperty({ Name: "texture", Type: "Texture2D*", Get: "getTexture", Set: "setTexture", Optional: true });
	Texture2D* getTexture() const { return texture.get(); }
	void setTexture(Texture2D* value) { texture = value; }
	SharedPtr<Texture2D> texture;
	VibeProperty({ Name: "material", Type: "StandardMaterial*", Get: "getMaterial", Set: "setMaterial", Optional: true });
	StandardMaterial* getMaterial() const { return material.get(); }
	void setMaterial(StandardMaterial* value) { material = value; }
	SharedPtr<StandardMaterial> material;
	VibeProperty({ Range: "1,1024" })
	int columns = 1;
	VibeProperty({ Range: "1,1024" })
	int rows = 1;
	VibeProperty()
	float frameRate = 0.f;
	VibeProperty()
	float frameCycles = 1.f;
	VibeProperty()
	bool randomFrame = false;
	VibeProperty()
	bool randomRow = false;
	VibeProperty({ Range: "-1,1023" })
	int frameRow = -1;
	VibeProperty()
	bool interpolateFrames = false;

	VibeFunction()
	void play();
	VibeFunction()
	void pause();
	VibeFunction()
	void restart();
	VibeFunction()
	void stop();
	VibeFunction()
	void clear();
	VibeFunction()
	void emit(int count);
	VibeFunction()
	void simulate(double seconds);
	VibeFunction()
	int particleCount() const { return m_count; }
	VibeFunction()
	bool isPlaying() const { return m_playing; }
	VibeFunction()
	double elapsed() const { return m_elapsed; }

	void onSceneSet(Scene* scene) override;
	void updateRender(double seconds) override;
	void prepareView(Scene& scene, SDL_GPUCommandBuffer* cmd, const Matrix& view) override;
	void draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& vp, RenderPassKind bucket) override;

private:
	static SDL_GPUGraphicsPipeline* particlePipeline(PipelineCache& cache, bool additive);
	struct Step
	{
		uint32_t count, distributed, seed, integrate;
		Vector4 originPhase, travel;
	};
	std::vector<Step> m_steps;
	std::mt19937 m_random;
	bool m_initialized = false, m_playing = false, m_manual = false;
	bool m_ready = false, m_spawnedSinceRead = false, m_countDirty = false;
	double m_elapsed = 0, m_fraction = 0, m_accumulator = 0;
	Vector3 m_previous{};
	int m_count = 0;
	// The initialized prefix can be smaller than the allocated buffer.
	uint32_t m_capacity = 0, m_slots = 0;
	bool empty() const { return !m_slots && m_steps.empty(); }
	SharedPtr<GpuBuffer> m_pool, m_scratch, m_indirect, m_instances, m_tracks;
	SharedPtr<GpuTransferBuffer> m_transfer, m_readback;
	SDL_GPUFence* m_fence = nullptr;
	std::vector<Vector4> m_trackData, m_staging;
	void step(double seconds, const Vector3& origin);
	void enqueue(int count, int distributed, const Vector3& origin, bool integrate);
	void runSimulation();
	void pollCount();
	void releaseFence();
	struct Warmup { uint32_t first, records, total, ticks; };
	Warmup batchWarmup(std::vector<Vector4>& data) const;
	bool prepareBuffers(SDL_GPUDevice* device, SDL_GPUCommandBuffer* cmd, Warmup& warmup);
	bool dispatch(SDL_GPUCommandBuffer* cmd, const Matrix* view);
	float random();
};
