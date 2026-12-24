#include "Profiler.h"
#if NB3D_ENABLE_PROFILER
#include "RenderStats.h"
#include <algorithm>
#include "json.hpp"
#include <SDL3/SDL_timer.h>
#include <condition_variable>
#include <deque>
#include <mutex>
#include <thread>

namespace {
using Stage = Profiler::Stage;
struct Sample
{
	uint64_t id{}, start{}, submitted{}, generation{};
	double times[size_t(Stage::Count)]{};
	double cpu{}, gpuLatency = -1;
	RenderStats::Frame stats;
	uint64_t buffers{}, textures{}, transfers{};
	SDL_GPUDevice* device{};
	SDL_GPUFence* fence{};
};

thread_local Sample current;
thread_local Stage stage = Stage::Update;
thread_local uint64_t lastTick{};
bool recording = false;
uint64_t sequence = 0;
std::atomic<uint64_t> generation{};
std::mutex lock;
std::condition_variable wake;
std::deque<Sample> pending, completed;
bool closing = false;
std::thread worker;

void transition(Stage next)
{
	if (!current.start) return;
	const auto now = SDL_GetTicksNS();
	current.times[size_t(stage)] += (now - lastTick) / 1e6;
	lastTick = now;
	stage = next;
}

// SDL exposes fence completion, not per-command GPU timestamps. Keep waits off the render thread.
void collect()
{
	std::unique_lock guard(lock);
	for (;;) {
		wake.wait(guard, [] { return closing || !pending.empty(); });
		if (pending.empty()) return;
		auto frame = pending.front();
		pending.pop_front();
		guard.unlock();
		if (frame.fence) {
			if (SDL_WaitForGPUFences(frame.device, true, &frame.fence, 1))
				frame.gpuLatency = (SDL_GetTicksNS() - frame.submitted) / 1e6;
			SDL_ReleaseGPUFence(frame.device, frame.fence);
		}
		guard.lock();
		if (frame.generation != generation) continue;
		if (completed.size() == 600) completed.pop_front();
		completed.push_back(frame);
	}
}

std::string serialize(const Sample& frame)
{
	const auto& stats = frame.stats;
	auto scene = stats.scene(), ui = stats.ui();
	auto ms = [&](Stage s) { return frame.times[size_t(s)]; };
	return nlohmann::json{
		{"id", frame.id}, {"cpu", frame.cpu}, {"gpuLatency", frame.gpuLatency},
		{"scripts", ms(Stage::Scripts)}, {"update", ms(Stage::Update)}, {"events", ms(Stage::Events)}, {"physics", ms(Stage::Physics)},
		{"navigation", ms(Stage::Navigation)}, {"audio", ms(Stage::Audio)}, {"render", ms(Stage::Render)}, {"wait", ms(Stage::Wait)},
		{"draws", scene.draws}, {"triangles", scene.triangles}, {"lines", scene.lines},
		{"instanceBytes", stats.instanceBytes}, {"lightBytes", stats.lightBytes}, {"localLights", stats.localLights},
		{"clusterReferences", stats.clusterReferences}, {"motionDraws", stats[RenderStats::Pass::Motion].draws}, {"depthDraws", stats[RenderStats::Pass::Depth].draws},
		{"shadowViews", stats.shadowViews}, {"cachedShadowViews", stats.cachedShadowViews},
		{"shadowDraws", stats[RenderStats::Pass::Shadow].draws},
		{"uiDraws", ui.draws}, {"uiTriangles", ui.triangles}, {"visible", stats.visible},
		{"batches", stats.batches}, {"instances", stats.meshInstances}, {"saved", stats.instanceDrawsSaved},
		{"buffers", frame.buffers}, {"textures", frame.textures}, {"transfers", frame.transfers}
	}.dump();
}
}

Profiler::Scope::Scope(Stage next) : previous(stage) { transition(next); }
Profiler::Scope::~Scope() { transition(previous); }

void Profiler::setRecording(bool enabled)
{
	if (enabled == recording) return;
	recording = enabled;
	if (enabled) {
		std::lock_guard guard(lock);
		++generation;
		completed.clear();
	}
}

void Profiler::beginFrame()
{
	if (!recording || current.start) return;
	current = {};
	current.id = ++sequence;
	current.generation = generation;
	current.start = lastTick = SDL_GetTicksNS();
	stage = Stage::Update;
}

void Profiler::endEvents()
{
	transition(Stage::Update);
}

void Profiler::beginEvents()
{
	beginFrame();
	transition(Stage::Events);
}

bool Profiler::submit(SDL_GPUDevice* device, SDL_GPUCommandBuffer* command)
{
	if (!current.start) return SDL_SubmitGPUCommandBuffer(command);
	current.device = device;
	current.submitted = SDL_GetTicksNS();
	current.fence = SDL_SubmitGPUCommandBufferAndAcquireFence(command);
	return current.fence != nullptr;
}

void Profiler::endFrame()
{
	if (!current.start) return;
	transition(Stage::Update);
	current.cpu = (lastTick - current.start) / 1e6;
	current.stats = RenderStats::recording;
	current.buffers = bufferBytes;
	current.textures = textureBytes;
	current.transfers = transferBytes;
	{
		std::lock_guard guard(lock);
		if (!worker.joinable()) worker = std::thread(collect);
		pending.push_back(current);
	}
	wake.notify_one();
	current = {};
}

std::vector<std::string> Profiler::drain()
{
	std::deque<Sample> samples;
	{
		std::lock_guard guard(lock);
		samples.swap(completed);
	}
	std::vector<std::string> rows;
	rows.reserve(samples.size());
	for (const auto& sample : samples) rows.push_back(serialize(sample));
	return rows;
}

void Profiler::shutdown()
{
	recording = false;
	if (current.fence) SDL_ReleaseGPUFence(current.device, current.fence);
	current = {};
	if (!worker.joinable()) return;
	{
		std::lock_guard guard(lock);
		closing = true;
	}
	wake.notify_one();
	worker.join();
	closing = false;
}

uint64_t Profiler::trackTexture(const SDL_GPUTextureCreateInfo& info)
{
	uint64_t bytes = 0;
	uint32_t width = info.width, height = info.height, layers = info.layer_count_or_depth;
	for (uint32_t level = 0; level < info.num_levels; ++level) {
		bytes += SDL_CalculateGPUTextureFormatSize(info.format, width, height, layers);
		width = std::max(1u, width / 2);
		height = std::max(1u, height / 2);
		if (info.type == SDL_GPU_TEXTURETYPE_3D) layers = std::max(1u, layers / 2);
	}
	bytes *= 1u << info.sample_count;
	NB3D_PROFILE_ALLOC(texture, bytes);
	return bytes;
}
#else
void Profiler::setRecording(bool) {}
void Profiler::beginFrame() {}
void Profiler::endEvents() {}
std::vector<std::string> Profiler::drain() { return {}; }
#endif
