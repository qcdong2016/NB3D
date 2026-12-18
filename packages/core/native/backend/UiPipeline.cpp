#include "UiPipeline.h"
#include "Shader.h"
#include "Ui.h"

bool VibeUI::initPipeline(Ui& ui, SDL_GPUDevice* device, SDL_GPUTextureFormat format)
{
	auto vertex = Shader::loadUi(device, "ui-vertex");
	auto mesh = Shader::loadUi(device, "ui-mesh");
	auto fragment = Shader::loadUi(device, "ui-fragment");
	return vertex && mesh && fragment && ui.init(format, vertex->handle(), mesh->handle(), fragment->handle());
}
