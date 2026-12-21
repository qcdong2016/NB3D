#pragma once

#include <SDL3/SDL_gpu.h>

namespace NB3DUI {
class Ui;
bool initPipeline(Ui& ui, SDL_GPUDevice* device, SDL_GPUTextureFormat format);
}
