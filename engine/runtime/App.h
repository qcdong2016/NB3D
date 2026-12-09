#pragma once

#include "Ptr.h"
#include "App.generated.h"
#include <string>
#include <vector>

struct SDL_GPUDevice;
struct SDL_Window;
class Camera;
class Node;
class Scene;

VibeClass({ Singleton: true })
class App
{
	GENERATED_BODY()
public:
	static App* get();

	bool boot(SDL_GPUDevice* device, SDL_Window* window);
	void shutdown();
	Scene* scene() const { return scene_.get(); }
	Camera* camera() const { return camera_.get(); }
	const std::string& sceneViewport() const { return viewport_; }

	VibeFunction()
	Node* sceneRoot();
	VibeFunction()
	Node* loadScene(std::string path);
	VibeFunction()
	void setSceneViewport(std::string elementId);
	VibeFunction()
	void setSceneCamera(Camera* camera);
	VibeFunction()
	void setSceneFullscreen(bool fullscreen) { fullscreen_ = fullscreen; }
	bool sceneFullscreen() const { return fullscreen_; }
	VibeFunction()
	void clearResourceCache();
	VibeFunction()
	std::vector<double> transcodeImagePng(std::string source, std::string destination);

private:
	App();
	~App();

	SDL_GPUDevice* device_ = nullptr;
	SharedPtr<Scene> scene_;
	SharedPtr<Camera> camera_;
	std::string viewport_;
	bool fullscreen_{};
};
