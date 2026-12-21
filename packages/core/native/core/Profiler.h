#pragma once
#include "RenderStats.h"
#include <SDL3/SDL_gpu.h>
#include <atomic>
#include <string>
#include <vector>
#include "Profiler.generated.h"

VibeClass()
class Profiler
{
	GENERATED_BODY()
public:
	VibeFunction()
	static bool isAvailable() { return VIBE_ENABLE_PROFILER != 0; }
	VibeFunction()
	static void setRecording(bool enabled);
	VibeFunction()
	static void beginFrame();
	VibeFunction()
	static void setScriptsActive(bool active);
	VibeFunction()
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
#if VIBE_ENABLE_PROFILER
#define VIBE_PROFILE_JOIN_INNER(a, b) a##b
#define VIBE_PROFILE_JOIN(a, b) VIBE_PROFILE_JOIN_INNER(a, b)
#define VIBE_PROFILE_SCOPE(stage) ::Profiler::Scope VIBE_PROFILE_JOIN(vibeProfileScope_, __COUNTER__)(::Profiler::Stage::stage)
#define VIBE_PROFILE_ALLOC(kind, bytes) (::Profiler::kind##Bytes.fetch_add((bytes), std::memory_order_relaxed))
#define VIBE_PROFILE_FREE(kind, bytes) (::Profiler::kind##Bytes.fetch_sub((bytes), std::memory_order_relaxed))
#define VIBE_PROFILE_TEXTURE(target, info) ((target) = ::Profiler::trackTexture(info))
#define VIBE_PROFILE_COUNTER(name, value) (::RenderStats::recording.name += (value))
#define VIBE_PROFILE_BEGIN_EVENTS() ::Profiler::beginEvents()
#define VIBE_PROFILE_END_FRAME() ::Profiler::endFrame()
#define VIBE_PROFILE_SUBMIT(device, cmd) ::Profiler::submit((device), (cmd))
#define VIBE_PROFILE_SHUTDOWN() ::Profiler::shutdown()
#else
#define VIBE_PROFILE_SCOPE(stage) ((void)0)
#define VIBE_PROFILE_ALLOC(kind, bytes) ((void)0)
#define VIBE_PROFILE_FREE(kind, bytes) ((void)0)
#define VIBE_PROFILE_TEXTURE(target, info) ((void)0)
#define VIBE_PROFILE_COUNTER(name, value) ((void)0)
#define VIBE_PROFILE_BEGIN_EVENTS() ((void)0)
#define VIBE_PROFILE_END_FRAME() ((void)0)
#define VIBE_PROFILE_SUBMIT(device, cmd) SDL_SubmitGPUCommandBuffer(cmd)
#define VIBE_PROFILE_SHUTDOWN() ((void)0)
#endif
