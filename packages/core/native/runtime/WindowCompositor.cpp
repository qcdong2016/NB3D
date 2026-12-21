#include "Profiler.h"
#include "WindowCompositor.h"
#include "Ui.h"
#include <algorithm>
#include <cmath>
#include <memory>
#include <vector>

namespace {

struct Extent
{
	uint32_t width{}, height{};
	uint64_t area() const { return uint64_t(width) * height; }
};

struct View
{
	SharedPtr<Viewport> viewport;
	Extent extent;
	std::vector<int> elements;
};

// Snapshot the bindings because the scene callback can detach or replace UI elements.
std::vector<View> collectViews(NB3DUI::Ui& ui, Extent screen, const SharedPtr<Viewport>& windowViewport)
{
	const auto surfaces = ui.visibleViewports();
	const auto scale = ui.displayScale();
	std::vector<View> views;
	views.reserve(surfaces.size() + 1);
	if (windowViewport) views.push_back({windowViewport, screen, {}});
	for (const auto& surface : surfaces)
	{
		const auto& viewport = surface.viewport;
		const Extent extent{
			uint32_t(std::clamp(std::round(surface.size.x * scale), 1.f, float(screen.width))),
			uint32_t(std::clamp(std::round(surface.size.y * scale), 1.f, float(screen.height)))};
		auto it = std::find_if(views.begin(), views.end(), [&](const View& view) {
			return view.viewport.get() == viewport.get();
		});
		if (it == views.end()) views.push_back({viewport, extent, {surface.element}});
		else
		{
			// Mirrored elements share the largest requested image.
			if (extent.area() > it->extent.area()) it->extent = extent;
			it->elements.push_back(surface.element);
		}
	}
	return views;
}

}

bool WindowCompositor::render(SDL_Window* window, SDL_GPUDevice* device, NB3DUI::Ui& ui,
	Viewport* mainViewport, const Viewport::PrepareScene& prepareScene)
{
	NB3D_PROFILE_SCOPE(Render);
	auto* command = SDL_AcquireGPUCommandBuffer(device);
	if (!command) return false;
	SDL_GPUTexture* swapchain = nullptr;
	Extent screen;
	bool acquired;
	{
		NB3D_PROFILE_SCOPE(Wait);
		acquired = SDL_WaitAndAcquireGPUSwapchainTexture(command, window, &swapchain, &screen.width, &screen.height);
	}
	if (!acquired || !swapchain)
	{
		SDL_CancelGPUCommandBuffer(command);
		return acquired;
	}
	// SDL requires submission once a swapchain image has been acquired.
	std::unique_ptr<SDL_GPUCommandBuffer, decltype(&SDL_SubmitGPUCommandBuffer)> frame(command, SDL_SubmitGPUCommandBuffer);
	if (!screen.area()) return SDL_SubmitGPUCommandBuffer(frame.release());

	ui.layout();
	const auto windowViewport = viewport_;
	const auto views = collectViews(ui, screen, windowViewport);
	const auto format = SDL_GetGPUSwapchainTextureFormat(device, window);
	bool screenRendered = false;
	for (const auto& view : views)
	{
		const auto [width, height] = view.extent;
		const auto* prepare = view.viewport.get() == mainViewport ? &prepareScene : nullptr;
		const bool present = view.viewport.get() == windowViewport.get();
		// The swapchain is write-only. Mirroring and on-demand updates need a reusable color texture.
		const bool direct = present && view.elements.empty() && !view.viewport->updateOnDemand();
		auto* texture = view.viewport->render(device, command, format, width, height, direct ? swapchain : nullptr, prepare);
		if (!texture) continue;
		for (const int element : view.elements) ui.setViewportTexture(element, *view.viewport, texture);
		if (!present) continue;
		if (!direct)
		{
			SDL_GPUBlitInfo blit{};
			blit.source = {texture, 0, 0, 0, 0, width, height};
			blit.destination = {swapchain, 0, 0, 0, 0, width, height};
			blit.load_op = SDL_GPU_LOADOP_DONT_CARE;
			SDL_BlitGPUTexture(command, &blit);
		}
		screenRendered = true;
	}
	if (!ui.render(command, swapchain, screen.width, screen.height, !screenRendered)) return false;
	return NB3D_PROFILE_SUBMIT(device, frame.release());
}
