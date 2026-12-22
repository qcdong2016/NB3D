#pragma once

#include "Viewport.h"

struct SDL_Window;
namespace NB3DUI { class Ui; }

class WindowCompositor
{
public:
	void setViewport(Viewport* viewport) { viewport_ = SharedPtr<Viewport>(viewport); }
	Viewport* windowViewport() const { return viewport_.get(); }
	bool render(SDL_Window* window, SDL_GPUDevice* device, NB3DUI::Ui& ui,
		Viewport* mainViewport, const Viewport::PrepareScene& prepareScene);

private:
	SharedPtr<Viewport> viewport_;
};
