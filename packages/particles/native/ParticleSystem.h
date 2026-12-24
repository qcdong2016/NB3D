#pragma once
#include "Component.h"
#include "NumericArray.h"
#include "StandardMaterial.h"
#include <random>
#include "ParticleSystem.generated.h"

class PipelineCache;

NB3DEnum()
enum class ParticleShape : uint8_t
{
	Point,
	Cone,
	Sphere,
	Hemisphere,
	Box,
	Circle,
};

NB3DEnum()
enum class ParticleFacing : uint8_t
{
	Billboard,
	Stretched,
	Horizontal,
};

NB3DClass({ Group: "Effects" })
class ParticleSystem : public Drawable
{
	GENERATED_BODY()
public:
	ParticleSystem();
	~ParticleSystem() override;
	NB3DProperty()
	bool emissionEnabled = true;
	NB3DProperty()
	bool shapeEnabled = true;
	NB3DProperty()
	bool velocityEnabled = true;
	NB3DProperty()
	bool forceEnabled = true;
	NB3DProperty()
	bool limitEnabled = true;
	NB3DProperty()
	bool sizeEnabled = true;
	NB3DProperty()
	bool rotationEnabled = true;
	NB3DProperty()
	bool colorEnabled = true;
	NB3DProperty()
	bool sheetEnabled = true;
	NB3DProperty()
	bool rendererEnabled = true;

	// Birth curves use normalized time within the emitter cycle.
	NB3DProperty()
	int lifetimeMode = -1;
	NB3DProperty()
	Float32Array lifetimeMinCurve;
	NB3DProperty()
	Float32Array lifetimeMinCurveTangents;
	NB3DProperty()
	Float32Array lifetimeMaxCurve;
	NB3DProperty()
	Float32Array lifetimeMaxCurveTangents;
	NB3DProperty()
	int startSpeedMode = -1;
	NB3DProperty()
	Float32Array startSpeedMinCurve;
	NB3DProperty()
	Float32Array startSpeedMinCurveTangents;
	NB3DProperty()
	Float32Array startSpeedMaxCurve;
	NB3DProperty()
	Float32Array startSpeedMaxCurveTangents;
	NB3DProperty()
	int startSizeMode = -1;
	NB3DProperty()
	Float32Array startSizeMinCurve;
	NB3DProperty()
	Float32Array startSizeMinCurveTangents;
	NB3DProperty()
	Float32Array startSizeMaxCurve;
	NB3DProperty()
	Float32Array startSizeMaxCurveTangents;
	NB3DProperty()
	int startRotationMode = -1;
	NB3DProperty()
	Float32Array startRotationMinCurve;
	NB3DProperty()
	Float32Array startRotationMinCurveTangents;
	NB3DProperty()
	Float32Array startRotationMaxCurve;
	NB3DProperty()
	Float32Array startRotationMaxCurveTangents;
	NB3DProperty()
	int initialColorMode = 0;
	NB3DProperty()
	Color initialMinColor = Color(1, 1, 1, 1);
	NB3DProperty()
	Float32Array initialMinGradient;
	NB3DProperty()
	Float32Array initialMinOpacity;
	NB3DProperty()
	bool initialMinFixed = false;
	NB3DProperty()
	Color initialMaxColor = Color(1, 1, 1, 1);
	NB3DProperty()
	Float32Array initialMaxGradient;
	NB3DProperty()
	Float32Array initialMaxOpacity;
	NB3DProperty()
	bool initialMaxFixed = false;
	NB3DProperty()
	bool gradientFixed = false;

	NB3DProperty()
	bool playOnAwake = true;
	NB3DProperty()
	bool looping = true;
	NB3DProperty()
	bool prewarm = false;
	NB3DProperty()
	bool worldSpace = true;
	NB3DProperty()
	float duration = 3.f;
	NB3DProperty()
	float startDelay = 0.f;
	NB3DProperty({ Range: "0,16" })
	float simulationSpeed = 1.f;
	NB3DProperty({ Range: "0,1000000" })
	int maxParticles = 1000;
	NB3DProperty()
	int randomSeed = 1;
	NB3DProperty()
	float emissionRate = 30.f;
	NB3DProperty()
	float rateOverDistance = 0.f;
	NB3DProperty()
	int burstCount = 0;
	NB3DProperty()
	float burstTime = 0.f;
	NB3DProperty()
	int burstCycles = 1;
	NB3DProperty()
	float burstInterval = 0.1f;
	NB3DProperty({ Range: "0,1" })
	float burstProbability = 1.f;

	NB3DProperty({ Name: "shape", Type: "ParticleShape", Get: "getShape", GetCall: "static_cast<int>(self->shape)", Set: "setShape" });
	ParticleShape getShape() const { return shape; }
	void setShape(ParticleShape value) { shape = value; }
	ParticleShape shape = ParticleShape::Cone;
	NB3DProperty()
	float radius = 0.25f;
	NB3DProperty()
	Vector3 boxSize{1, 1, 1};
	NB3DProperty({ Range: "0,180" })
	float angle = 20.f;
	NB3DProperty({ Range: "0,1" })
	float thickness = 1.f;
	NB3DProperty()
	Vector3 offset{0, 0, 0};

	NB3DProperty()
	Vector3 gravity{0, -1, 0};
	// Ranges are sampled once at birth. Angles are in degrees.
	NB3DProperty()
	float lifetime = 2.f;
	NB3DProperty()
	float lifetimeRandom = 0.5f;
	NB3DProperty()
	float startSpeed = 2.f;
	NB3DProperty()
	float speedRandom = 0.5f;
	NB3DProperty()
	float startSize = 0.2f;
	NB3DProperty()
	float sizeRandom = 0.05f;
	NB3DProperty()
	float startRotation = 0.f;
	NB3DProperty()
	float rotationRandom = 0.f;
	NB3DProperty()
	float spin = 0.f;
	NB3DProperty()
	Color startColor{1, 1, 1, 1};
	NB3DProperty()
	Color endColor{1, 1, 1, 0};
	NB3DProperty()
	Color randomTint{1, 1, 1, 1};
	NB3DProperty()
	Vector3 velocity{0, 0, 0};
	NB3DProperty()
	Vector3 force{0, 0, 0};
	NB3DProperty()
	float drag = 0.f;
	NB3DProperty()
	float speedLimit = 0.f;

	// Normalized time followed by a scalar or RGBA. Empty tracks use the base properties.
	NB3DProperty()
	Float32Array sizeCurve;
	NB3DProperty()
	Float32Array speedCurve;
	NB3DProperty()
	Float32Array spinCurve;
	NB3DProperty()
	Float32Array forceCurve;
	NB3DProperty()
	Float32Array gravityCurve;
	NB3DProperty()
	Float32Array alphaCurve;
	// Each scalar segment stores mode, two normalized X positions and Y offsets from its endpoints.
	NB3DProperty()
	Float32Array sizeCurveTangents;
	NB3DProperty()
	Float32Array speedCurveTangents;
	NB3DProperty()
	Float32Array spinCurveTangents;
	NB3DProperty()
	Float32Array forceCurveTangents;
	NB3DProperty()
	Float32Array gravityCurveTangents;
	NB3DProperty()
	Float32Array alphaCurveTangents;
	NB3DProperty()
	Float32Array gradient;
	// Independent opacity stops override the RGBA track's alpha before lifetime scaling.
	NB3DProperty()
	Float32Array opacityStops;
	NB3DProperty({ Name: "facing", Type: "ParticleFacing", Get: "getFacing", GetCall: "static_cast<int>(self->facing)", Set: "setFacing" });
	ParticleFacing getFacing() const { return facing; }
	void setFacing(ParticleFacing value) { facing = value; }
	ParticleFacing facing = ParticleFacing::Billboard;
	NB3DProperty()
	float stretch = 0.1f;
	NB3DProperty()
	bool additive = false;
	NB3DProperty({ Range: "0,1" })
	float softness = 0.85f;
	NB3DProperty({ Name: "texture", Type: "Texture2D*", Get: "getTexture", Set: "setTexture", Optional: true });
	Texture2D* getTexture() const { return texture.get(); }
	void setTexture(Texture2D* value) { texture = value; }
	SharedPtr<Texture2D> texture;
	NB3DProperty({ Name: "material", Type: "StandardMaterial*", Get: "getMaterial", Set: "setMaterial", Optional: true });
	StandardMaterial* getMaterial() const { return material.get(); }
	void setMaterial(StandardMaterial* value) { material = value; }
	SharedPtr<StandardMaterial> material;
	NB3DProperty({ Range: "1,1024" })
	int columns = 1;
	NB3DProperty({ Range: "1,1024" })
	int rows = 1;
	NB3DProperty()
	float frameRate = 0.f;
	NB3DProperty()
	float frameCycles = 1.f;
	NB3DProperty()
	bool randomFrame = false;
	NB3DProperty()
	bool randomRow = false;
	NB3DProperty({ Range: "-1,1023" })
	int frameRow = -1;
	NB3DProperty()
	bool interpolateFrames = false;

	NB3DFunction()
	void play();
	NB3DFunction()
	void pause();
	NB3DFunction()
	void restart();
	NB3DFunction()
	void stop();
	NB3DFunction()
	void clear();
	NB3DFunction()
	void emit(int count);
	NB3DFunction()
	void simulate(double seconds);
	NB3DFunction()
	int particleCount() const { return m_count; }
	NB3DFunction()
	bool isPlaying() const { return m_playing; }
	NB3DFunction()
	double elapsed() const { return m_elapsed; }

	void onSceneSet(Scene* scene) override;
	void updateRender(double seconds) override;
	void prepareView(RenderView& scene, SDL_GPUCommandBuffer* cmd, const Matrix& view) override;
	void draw(RenderView& renderView, SDL_GPUCommandBuffer* cmd, SDL_GPURenderPass* pass, const Matrix& vp, RenderPassKind bucket, const RenderItem& item) override;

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
