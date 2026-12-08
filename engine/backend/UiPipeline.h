#pragma once

#include <SDL3/SDL_gpu.h>

namespace VibeUI {
class Ui;
bool initPipeline(Ui& ui, SDL_GPUDevice* device, SDL_GPUTextureFormat format);
}
