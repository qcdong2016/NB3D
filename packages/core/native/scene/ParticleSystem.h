#pragma once
#include "Component.h"
#include "StandardMaterial.h"
#include <random>
#include "ParticleSystem.generated.h"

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
	VibeProperty({ Name: "lifetimeMinCurve", Type: "std::vector<double>", GetCall: "self->lifetimeMinCurve", SetCall: "self->lifetimeMinCurve = a0" });
	std::vector<double> lifetimeMinCurve;
	VibeProperty({ Name: "lifetimeMinCurveTangents", Type: "std::vector<double>", GetCall: "self->lifetimeMinCurveTangents", SetCall: "self->lifetimeMinCurveTangents = a0" });
	std::vector<double> lifetimeMinCurveTangents;
	VibeProperty({ Name: "lifetimeMaxCurve", Type: "std::vector<double>", GetCall: "self->lifetimeMaxCurve", SetCall: "self->lifetimeMaxCurve = a0" });
	std::vector<double> lifetimeMaxCurve;
	VibeProperty({ Name: "lifetimeMaxCurveTangents", Type: "std::vector<double>", GetCall: "self->lifetimeMaxCurveTangents", SetCall: "self->lifetimeMaxCurveTangents = a0" });
	std::vector<double> lifetimeMaxCurveTangents;
	VibeProperty()
	int startSpeedMode = -1;
	VibeProperty({ Name: "startSpeedMinCurve", Type: "std::vector<double>", GetCall: "self->startSpeedMinCurve", SetCall: "self->startSpeedMinCurve = a0" });
	std::vector<double> startSpeedMinCurve;
	VibeProperty({ Name: "startSpeedMinCurveTangents", Type: "std::vector<double>", GetCall: "self->startSpeedMinCurveTangents", SetCall: "self->startSpeedMinCurveTangents = a0" });
	std::vector<double> startSpeedMinCurveTangents;
	VibeProperty({ Name: "startSpeedMaxCurve", Type: "std::vector<double>", GetCall: "self->startSpeedMaxCurve", SetCall: "self->startSpeedMaxCurve = a0" });
	std::vector<double> startSpeedMaxCurve;
	VibeProperty({ Name: "startSpeedMaxCurveTangents", Type: "std::vector<double>", GetCall: "self->startSpeedMaxCurveTangents", SetCall: "self->startSpeedMaxCurveTangents = a0" });
	std::vector<double> startSpeedMaxCurveTangents;
	VibeProperty()
	int startSizeMode = -1;
	VibeProperty({ Name: "startSizeMinCurve", Type: "std::vector<double>", GetCall: "self->startSizeMinCurve", SetCall: "self->startSizeMinCurve = a0" });
	std::vector<double> startSizeMinCurve;
	VibeProperty({ Name: "startSizeMinCurveTangents", Type: "std::vector<double>", GetCall: "self->startSizeMinCurveTangents", SetCall: "self->startSizeMinCurveTangents = a0" });
	std::vector<double> startSizeMinCurveTangents;
	VibeProperty({ Name: "startSizeMaxCurve", Type: "std::vector<double>", GetCall: "self->startSizeMaxCurve", SetCall: "self->startSizeMaxCurve = a0" });
	std::vector<double> startSizeMaxCurve;
	VibeProperty({ Name: "startSizeMaxCurveTangents", Type: "std::vector<double>", GetCall: "self->startSizeMaxCurveTangents", SetCall: "self->startSizeMaxCurveTangents = a0" });
	std::vector<double> startSizeMaxCurveTangents;
	VibeProperty()
	int startRotationMode = -1;
	VibeProperty({ Name: "startRotationMinCurve", Type: "std::vector<double>", GetCall: "self->startRotationMinCurve", SetCall: "self->startRotationMinCurve = a0" });
	std::vector<double> startRotationMinCurve;
	VibeProperty({ Name: "startRotationMinCurveTangents", Type: "std::vector<double>", GetCall: "self->startRotationMinCurveTangents", SetCall: "self->startRotationMinCurveTangents = a0" });
	std::vector<double> startRotationMinCurveTangents;
	VibeProperty({ Name: "startRotationMaxCurve", Type: "std::vector<double>", GetCall: "self->startRotationMaxCurve", SetCall: "self->startRotationMaxCurve = a0" });
	std::vector<double> startRotationMaxCurve;
	VibeProperty({ Name: "startRotationMaxCurveTangents", Type: "std::vector<double>", GetCall: "self->startRotationMaxCurveTangents", SetCall: "self->startRotationMaxCurveTangents = a0" });
	std::vector<double> startRotationMaxCurveTangents;
	VibeProperty()
	int initialColorMode = 0;
	VibeProperty()
	Color initialMinColor = Color(1, 1, 1, 1);
	VibeProperty({ Name: "initialMinGradient", Type: "std::vector<double>", GetCall: "self->initialMinGradient", SetCall: "self->initialMinGradient = a0" });
	std::vector<double> initialMinGradient;
	VibeProperty({ Name: "initialMinOpacity", Type: "std::vector<double>", GetCall: "self->initialMinOpacity", SetCall: "self->initialMinOpacity = a0" });
	std::vector<double> initialMinOpacity;
	VibeProperty()
	bool initialMinFixed = false;
	VibeProperty()
	Color initialMaxColor = Color(1, 1, 1, 1);
	VibeProperty({ Name: "initialMaxGradient", Type: "std::vector<double>", GetCall: "self->initialMaxGradient", SetCall: "self->initialMaxGradient = a0" });
	std::vector<double> initialMaxGradient;
	VibeProperty({ Name: "initialMaxOpacity", Type: "std::vector<double>", GetCall: "self->initialMaxOpacity", SetCall: "self->initialMaxOpacity = a0" });
	std::vector<double> initialMaxOpacity;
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
	VibeProperty({ Name: "sizeCurve", Type: "std::vector<double>", GetCall: "self->sizeCurve", SetCall: "self->sizeCurve = a0" });
	std::vector<double> sizeCurve;
	VibeProperty({ Name: "speedCurve", Type: "std::vector<double>", GetCall: "self->speedCurve", SetCall: "self->speedCurve = a0" });
	std::vector<double> speedCurve;
	VibeProperty({ Name: "spinCurve", Type: "std::vector<double>", GetCall: "self->spinCurve", SetCall: "self->spinCurve = a0" });
	std::vector<double> spinCurve;
	VibeProperty({ Name: "forceCurve", Type: "std::vector<double>", GetCall: "self->forceCurve", SetCall: "self->forceCurve = a0" });
	std::vector<double> forceCurve;
	VibeProperty({ Name: "gravityCurve", Type: "std::vector<double>", GetCall: "self->gravityCurve", SetCall: "self->gravityCurve = a0" });
	std::vector<double> gravityCurve;
	VibeProperty({ Name: "alphaCurve", Type: "std::vector<double>", GetCall: "self->alphaCurve", SetCall: "self->alphaCurve = a0" });
	std::vector<double> alphaCurve;
	// Each scalar segment stores mode, two normalized X positions and Y offsets from its endpoints.
	VibeProperty({ Name: "sizeCurveTangents", Type: "std::vector<double>", GetCall: "self->sizeCurveTangents", SetCall: "self->sizeCurveTangents = a0" });
	std::vector<double> sizeCurveTangents;
	VibeProperty({ Name: "speedCurveTangents", Type: "std::vector<double>", GetCall: "self->speedCurveTangents", SetCall: "self->speedCurveTangents = a0" });
	std::vector<double> speedCurveTangents;
	VibeProperty({ Name: "spinCurveTangents", Type: "std::vector<double>", GetCall: "self->spinCurveTangents", SetCall: "self->spinCurveTangents = a0" });
	std::vector<double> spinCurveTangents;
	VibeProperty({ Name: "forceCurveTangents", Type: "std::vector<double>", GetCall: "self->forceCurveTangents", SetCall: "self->forceCurveTangents = a0" });
	std::vector<double> forceCurveTangents;
	VibeProperty({ Name: "gravityCurveTangents", Type: "std::vector<double>", GetCall: "self->gravityCurveTangents", SetCall: "self->gravityCurveTangents = a0" });
	std::vector<double> gravityCurveTangents;
	VibeProperty({ Name: "alphaCurveTangents", Type: "std::vector<double>", GetCall: "self->alphaCurveTangents", SetCall: "self->alphaCurveTangents = a0" });
	std::vector<double> alphaCurveTangents;
	VibeProperty({ Name: "gradient", Type: "std::vector<double>", GetCall: "self->gradient", SetCall: "self->gradient = a0" });
	std::vector<double> gradient;
	// Independent opacity stops override the RGBA track's alpha before lifetime scaling.
	VibeProperty({ Name: "opacityStops", Type: "std::vector<double>", GetCall: "self->opacityStops", SetCall: "self->opacityStops = a0" });
	std::vector<double> opacityStops;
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
	void advance(double seconds);
	void prepareParticles(SDL_GPUCommandBuffer* cmd, const Matrix& view);
	void draw(SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& vp, RenderPassKind bucket) override;

private:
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
