#pragma once

#include "Viewport.h"

struct SDL_Window;
namespace VibeUI { class Ui; }

class WindowCompositor
{
public:
	void setViewport(Viewport* viewport) { viewport_ = SharedPtr<Viewport>(viewport); }
	bool render(SDL_Window* window, SDL_GPUDevice* device, VibeUI::Ui& ui,
		Viewport* mainViewport, const Viewport::PrepareScene& prepareScene);

private:
	SharedPtr<Viewport> viewport_;
};
