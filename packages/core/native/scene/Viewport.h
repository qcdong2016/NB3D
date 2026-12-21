#pragma once

#include "RenderTarget.h"
#include "Viewport.generated.h"
#include <functional>

class Camera;
class Node;
class Scene;

VibeClass()
class Viewport : public RefCounted
{
	GENERATED_BODY()
public:
	using PrepareScene = std::function<void(unsigned width, unsigned height)>;

	Viewport();
	explicit Viewport(SharedPtr<Scene> scene);
	~Viewport() override;

	VibeFunction()
	SharedPtr<Viewport> createView() const;
	VibeFunction()
	void shareScene(Viewport* source);
	VibeFunction()
	Node* sceneRoot() const;
	VibeFunction()
	void setCamera(Camera* camera = nullptr);
	VibeFunction()
	void setUpdateOnDemand(bool enabled);
	VibeFunction()
	void requestUpdate();
	VibeFunction()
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
