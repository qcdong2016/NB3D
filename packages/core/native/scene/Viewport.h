#pragma once

#include "Environment.h"
#include "RenderTarget.h"
#include "Viewport.generated.h"
#include <functional>

class Camera;
class Node;
class Scene;

NB3DClass()
class Viewport : public RefCounted
{
	GENERATED_BODY()
public:
	using PrepareScene = std::function<void(unsigned width, unsigned height)>;

	Viewport();
	explicit Viewport(SharedPtr<Scene> scene);
	~Viewport() override;

	NB3DFunction()
	SharedPtr<Viewport> createView() const;
	NB3DFunction()
	void shareScene(Viewport* source);
	NB3DFunction()
	Node* sceneRoot() const;
	NB3DFunction()
	RenderSettings* getRenderSettings() const;
	NB3DFunction()
	void setRenderSettings(RenderSettings* settings);
	NB3DFunction()
	void setCamera(Camera* camera = nullptr);
	NB3DFunction()
	void setUpdateOnDemand(bool enabled);
	NB3DFunction()
	void requestUpdate();
	NB3DFunction()
	void updateRenderComponents(double seconds);

	bool updateOnDemand() const { return updateOnDemand_; }
	SDL_GPUTexture* render(SDL_GPUDevice* device, SDL_GPUCommandBuffer* command,
		SDL_GPUTextureFormat format, uint32_t width, uint32_t height, SDL_GPUTexture* screen,
		const PrepareScene* prepare);

private:
	SharedPtr<Scene> scene_;
	SharedPtr<Camera> camera_;
	RenderTarget target_;
	bool updateOnDemand_{};
	bool dirty_{true};
};
