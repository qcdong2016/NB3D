#include "UiPipeline.h"
#include "Shader.h"
#include "Ui.h"
#include "UiPipeline.embed.h"

EMBED(kVibeUiSlang, "../shaders/vibe_ui.slang")

bool VibeUI::initPipeline(Ui& ui, SDL_GPUDevice* device, SDL_GPUTextureFormat format)
{
	auto vertex = Shader::compile(device, SDL_GPU_SHADERSTAGE_VERTEX, kVibeUiSlang, "vertexMain");
	auto mesh = Shader::compile(device, SDL_GPU_SHADERSTAGE_VERTEX, kVibeUiSlang, "vertexMesh");
	const ShaderDefine fragmentOnly[] = {{"UI_FRAGMENT", "1"}};
	auto fragment = Shader::compile(device, SDL_GPU_SHADERSTAGE_FRAGMENT, kVibeUiSlang, "fragmentMain", fragmentOnly, 1);
	return vertex && mesh && fragment && ui.init(format, vertex->handle(), mesh->handle(), fragment->handle());
}
