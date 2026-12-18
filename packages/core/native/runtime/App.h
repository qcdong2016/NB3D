#pragma once

#include "Viewport.h"
#include "StandardMaterial.h"
#include "App.generated.h"
#include <string>
#include <vector>

struct SDL_GPUDevice;
struct SDL_Window;
class WindowCompositor;

VibeClass({ Singleton: true })
class App
{
	GENERATED_BODY()
public:
	static App* get();

	bool boot(SDL_GPUDevice* device, SDL_Window* window, WindowCompositor& compositor);
	void shutdown();
	void addShutdownHook(void (*hook)());

	VibeFunction()
	Viewport* mainViewport() const { return mainViewport_.get(); }
	VibeFunction()
	void setWindowViewport(Viewport* viewport = nullptr);
	VibeFunction()
	void clearResourceCache();
	VibeFunction()
	void setDefaultMaterial(StandardMaterial* material);
	VibeFunction()
	void setPassShader(MaterialKind kind, PassShader* shader);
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
	SharedPtr<Viewport> mainViewport_;
	WindowCompositor* compositor_{};
	std::string dragRegion_;
	SDL_Window* window_{};
};
