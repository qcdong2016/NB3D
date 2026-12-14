#pragma once

#include "Framebuffer.h"
#include "Ptr.h"
#include "App.generated.h"
#include <map>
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
	void addShutdownHook(void (*hook)());
	Scene* scene() const { return scene_.get(); }
	Camera* camera() const { return camera_.get(); }
	const std::string& sceneViewport() const { return viewport_; }

	struct SceneFramebuffer
	{
		SharedPtr<Scene> scene;
		SharedPtr<Camera> camera;
		Framebuffer target;
		bool dirty{true};
	};
	auto& sceneFramebuffers() { return sceneFramebuffers_; }

	VibeFunction()
	Node* sceneRoot();
	VibeFunction()
	SharedPtr<Node> createScene();
	VibeFunction()
	bool setSceneFramebuffer(std::string elementId, Node* root = nullptr, Camera* camera = nullptr);
	VibeFunction()
	void invalidateSceneFramebuffer(std::string elementId);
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
	VibeFunction()
	bool setClipboardText(std::string text);
	VibeFunction()
	void setWindowDragRegion(std::string elementId);
	const std::string& windowDragRegion() const { return dragRegion_; }
	VibeFunction()
	bool minimizeWindow();
	VibeFunction()
	bool toggleWindowMaximized();
	VibeFunction()
	bool windowMaximized() const;
	VibeFunction()
	bool requestWindowClose();

private:
	App();
	~App();

	std::vector<void (*)()> shutdownHooks_;
	SharedPtr<Scene> scene_;
	SharedPtr<Camera> camera_;
	std::map<std::string, SceneFramebuffer> sceneFramebuffers_;
	std::string viewport_;
	std::string dragRegion_;
	SDL_Window* window_{};
	bool fullscreen_{};
};
