#include "App.h"
#include "Emit.h"
#include "Log.h"
#include "QjsVM.h"
#include "RenderStats.h"
#include "Scene.h"
#include "Texture2D.h"
#include "Ui.h"
#include "UiJs.h"
#include "UiPipeline.h"
#include <SDL3/SDL.h>
#include <algorithm>
#include <charconv>
#include <cmath>
#include <filesystem>
#include <memory>
#include <string_view>
#include <tracy/Tracy.hpp>

namespace {

using Window = std::unique_ptr<SDL_Window, decltype(&SDL_DestroyWindow)>;
using Device = std::unique_ptr<SDL_GPUDevice, decltype(&SDL_DestroyGPUDevice)>;

bool handleEvents(VibeUI::Ui& ui)
{
	SDL_Event event;
	while (SDL_PollEvent(&event))
	{
		if (event.type == SDL_EVENT_QUIT || event.type == SDL_EVENT_WINDOW_CLOSE_REQUESTED)
			return false;
		if (event.type == SDL_EVENT_KEY_DOWN && event.key.key == SDLK_ESCAPE && !ui.textFocused() &&
			!event.key.repeat && emit<bool>("onUiEscape"))
			continue;
		ui.handle(event);
	}
	return true;
}

bool renderFrame(SDL_Window* window, SDL_GPUDevice* device, VibeUI::Ui& ui, SharedPtr<Texture2D>& viewport)
{
	auto* command = SDL_AcquireGPUCommandBuffer(device);
	if (!command)
		return false;
	SDL_GPUTexture* swapchain = nullptr;
	uint32_t width = 0, height = 0;
	if (!SDL_WaitAndAcquireGPUSwapchainTexture(command, window, &swapchain, &width, &height))
	{
		SDL_CancelGPUCommandBuffer(command);
		return false;
	}
	if (!swapchain || !width || !height)
	{
		SDL_CancelGPUCommandBuffer(command);
		return true;
	}

	auto* app = App::get();
	ui.setViewportTexture(0, nullptr);
	ui.layout();
	if (const auto* node = ui.findElement(app->sceneViewport()))
	{
		const auto rect = ui.boundingRect(*node);
		if (rect.w > 0 && rect.h > 0)
		{
			const auto scale = ui.displayScale();
			const auto w = uint32_t(std::clamp(std::round(rect.w * scale), 1.f, float(width)));
			const auto h = uint32_t(std::clamp(std::round(rect.h * scale), 1.f, float(height)));
			if (!viewport || viewport->width() != w || viewport->height() != h)
			{
				SDL_GPUTextureCreateInfo info{};
				info.type = SDL_GPU_TEXTURETYPE_2D;
				info.format = SDL_GetGPUSwapchainTextureFormat(device, window);
				info.usage = SDL_GPU_TEXTUREUSAGE_COLOR_TARGET | SDL_GPU_TEXTUREUSAGE_SAMPLER;
				info.width = w;
				info.height = h;
				info.layer_count_or_depth = 1;
				info.num_levels = 1;
				viewport = Texture2D::create(device, info);
			}
			const int element = node->id;
			app->prepareViewport();
			emit("onScenePrepare", w, h);
			if (viewport && app->scene()->render(device, command, viewport->handle(), w, h, app->camera()))
				ui.setViewportTexture(element, viewport->handle());
		}
	}

	SDL_GPUColorTargetInfo color{};
	color.texture = swapchain;
	color.load_op = SDL_GPU_LOADOP_CLEAR;
	color.store_op = SDL_GPU_STOREOP_STORE;
	color.clear_color = {0.055f, 0.055f, 0.055f, 1.f};
	if (auto* pass = SDL_BeginGPURenderPass(command, &color, 1, nullptr))
		SDL_EndGPURenderPass(pass);
	ui.render(command, swapchain, width, height);
	return SDL_SubmitGPUCommandBuffer(command);
}

bool runEditor(SDL_Window* window, SDL_GPUDevice* device, const char* script, unsigned frameLimit)
{
	auto ui = VibeUI::Ui(window, device);
	if (!VibeUI::initPipeline(ui, device, SDL_GetGPUSwapchainTextureFormat(device, window)))
		return false;
	if (!qjsStart())
		return false;
	VibeUI::UiJs js(ui, qjsRuntime(), qjsContext());
	if (!js.healthy() || !qjsLoad(script))
	{
		LOG_ERROR("Could not start editor script {}", script);
		qjsStop();
		return false;
	}

	SharedPtr<Texture2D> viewport;
	unsigned frameCount = 0;
	bool ok = true;
	while (handleEvents(ui))
	{
		js.runJobs();
		RenderStats::recording = {};
		if (!renderFrame(window, device, ui, viewport))
		{
			ok = false;
			break;
		}
		FrameMark;
		if (frameLimit && ++frameCount == frameLimit)
		{
			const auto scene = RenderStats::recording.scene();
			const auto overlay = RenderStats::recording.ui();
			LOG_INFO("Rendered {} frames. Scene: {} draws, {} triangles, {} lines. UI: {} draws, {} triangles.",
				frameCount, scene.draws, scene.triangles, scene.lines, overlay.draws, overlay.triangles);
			ok = overlay.draws > 0 && (App::get()->sceneViewport().empty() || scene.draws > 0);
			break;
		}
	}
	SDL_WaitForGPUIdle(device);
	qjsStop();
	return ok;
}

int launch(unsigned frames, const std::filesystem::path& project)
{
	const char* basePath = SDL_GetBasePath();
	if (!basePath)
		return 1;
	const auto base = std::filesystem::path(basePath);
	const auto script = (base / "editor" / "main.js").string();
	std::error_code error;
	const auto launchPath = project.empty() ? std::filesystem::path{} : std::filesystem::absolute(project, error);
	if (error)
	{
		LOG_ERROR("Could not resolve launch path: {}", error.message());
		return 1;
	}
	std::filesystem::current_path(base / "assets", error);
	if (error)
	{
		LOG_ERROR("Could not open project directory: {}", error.message());
		return 1;
	}

	SDL_SetHint(SDL_HINT_IME_IMPLEMENTED_UI, "composition");
	SDL_SetHint(SDL_HINT_MOUSE_FOCUS_CLICKTHROUGH, "1");
	SDL_SetHint(SDL_HINT_TOUCH_MOUSE_EVENTS, "0");
	Window window(SDL_CreateWindow("Vibe Editor", 1280, 720, SDL_WINDOW_RESIZABLE | SDL_WINDOW_HIGH_PIXEL_DENSITY), SDL_DestroyWindow);
	if (!window)
		return 1;
	Device device(SDL_CreateGPUDevice(SDL_GPU_SHADERFORMAT_SPIRV | SDL_GPU_SHADERFORMAT_DXIL |
		SDL_GPU_SHADERFORMAT_MSL, false, nullptr), SDL_DestroyGPUDevice);
	if (!device || !SDL_ClaimWindowForGPUDevice(device.get(), window.get()))
		return 1;

	auto* app = App::get();
	const bool ok = app->boot(device.get(), window.get(), (base / "assets").string(), launchPath.generic_string()) &&
		runEditor(window.get(), device.get(), script.c_str(), frames);
	app->shutdown();
	SDL_ReleaseWindowFromGPUDevice(device.get(), window.get());
	return ok ? 0 : 1;
}

}

int main(int argc, char** argv)
{
	unsigned frames = 0;
	std::filesystem::path project;
	for (int i = 1; i < argc; ++i)
	{
		const std::string_view arg(argv[i]);
		if (arg == "--frames" && i + 1 < argc)
		{
			const std::string_view value(argv[++i]);
			const auto end = value.data() + value.size();
			const auto result = std::from_chars(value.data(), end, frames);
			if (result.ec != std::errc{} || result.ptr != end)
				return 2;
		}
		else if (arg == "--project" && i + 1 < argc)
			project = argv[++i];
		else
		{
			SDL_Log("Usage: vibe-editor [--frames count] [--project directory]");
			return 2;
		}
	}
	LOG_INIT();
	const int result = SDL_Init(SDL_INIT_VIDEO) ? launch(frames, project) : 1;
	if (result) LOG_ERROR("Vibe Editor startup or rendering failed: {}", SDL_GetError());
	SDL_Quit();
	return result;
}
