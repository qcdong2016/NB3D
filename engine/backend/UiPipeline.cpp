#include "UiPipeline.h"
#include "Shader.h"
#include "Ui.h"

bool VibeUI::initPipeline(Ui& ui, SDL_GPUDevice* device, SDL_GPUTextureFormat format)
{
	auto vertex = Shader::load(device, "ui-vertex");
	auto mesh = Shader::load(device, "ui-mesh");
	auto fragment = Shader::load(device, "ui-fragment");
	return vertex && mesh && fragment && ui.init(format, vertex->handle(), mesh->handle(), fragment->handle());
}
