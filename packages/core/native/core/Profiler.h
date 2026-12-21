#pragma once
#include "RenderStats.h"
#include <SDL3/SDL_gpu.h>
#include <atomic>
#include <string>
#include <vector>
#include "Profiler.generated.h"

NB3DClass()
class Profiler
{
	GENERATED_BODY()
public:
	NB3DFunction()
	static bool isAvailable() { return NB3D_ENABLE_PROFILER != 0; }
	NB3DFunction()
	static void setRecording(bool enabled);
	NB3DFunction()
	static void beginFrame();
	NB3DFunction()
	static void setScriptsActive(bool active);
	NB3DFunction()
	static std::vector<std::string> drain();

	enum class Stage { Update, Scripts, Events, Physics, Navigation, Audio, Render, Wait, Count };
	class Scope
	{
	public:
		explicit Scope(Stage stage);
		~Scope();
		Scope(const Scope&) = delete;
		Scope& operator=(const Scope&) = delete;
	private:
		Stage previous;
	};

	static uint64_t trackTexture(const SDL_GPUTextureCreateInfo& info);
	static void beginEvents();
	static bool submit(SDL_GPUDevice* device, SDL_GPUCommandBuffer* command);
	static void endFrame();
	static void shutdown();
	static inline std::atomic<uint64_t> bufferBytes{}, textureBytes{}, transferBytes{};
};

// Disabled builds discard instrumentation arguments, but must still submit the command buffer.
#if NB3D_ENABLE_PROFILER
#define NB3D_PROFILE_JOIN_INNER(a, b) a##b
#define NB3D_PROFILE_JOIN(a, b) NB3D_PROFILE_JOIN_INNER(a, b)
#define NB3D_PROFILE_SCOPE(stage) ::Profiler::Scope NB3D_PROFILE_JOIN(nb3dProfileScope_, __COUNTER__)(::Profiler::Stage::stage)
#define NB3D_PROFILE_ALLOC(kind, bytes) (::Profiler::kind##Bytes.fetch_add((bytes), std::memory_order_relaxed))
#define NB3D_PROFILE_FREE(kind, bytes) (::Profiler::kind##Bytes.fetch_sub((bytes), std::memory_order_relaxed))
#define NB3D_PROFILE_TEXTURE(target, info) ((target) = ::Profiler::trackTexture(info))
#define NB3D_PROFILE_COUNTER(name, value) (::RenderStats::recording.name += (value))
#define NB3D_PROFILE_BEGIN_EVENTS() ::Profiler::beginEvents()
#define NB3D_PROFILE_END_FRAME() ::Profiler::endFrame()
#define NB3D_PROFILE_SUBMIT(device, cmd) ::Profiler::submit((device), (cmd))
#define NB3D_PROFILE_SHUTDOWN() ::Profiler::shutdown()
#else
#define NB3D_PROFILE_SCOPE(stage) ((void)0)
#define NB3D_PROFILE_ALLOC(kind, bytes) ((void)0)
#define NB3D_PROFILE_FREE(kind, bytes) ((void)0)
#define NB3D_PROFILE_TEXTURE(target, info) ((void)0)
#define NB3D_PROFILE_COUNTER(name, value) ((void)0)
#define NB3D_PROFILE_BEGIN_EVENTS() ((void)0)
#define NB3D_PROFILE_END_FRAME() ((void)0)
#define NB3D_PROFILE_SUBMIT(device, cmd) SDL_SubmitGPUCommandBuffer(cmd)
#define NB3D_PROFILE_SHUTDOWN() ((void)0)
#endif
