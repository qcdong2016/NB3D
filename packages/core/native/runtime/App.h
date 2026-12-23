#pragma once

#include "Viewport.h"
#include "Game.h"
#include "SystemRegistry.h"
#include "StandardMaterial.h"
#include "App.generated.h"
#include <string>
#include <vector>

struct SDL_GPUDevice;
struct SDL_Window;
class WindowCompositor;

NB3DClass({ Singleton: true })
class App
{
	GENERATED_BODY()
public:
	static App* get();

	bool boot(SDL_GPUDevice* device, SDL_Window* window, WindowCompositor& compositor);
	void shutdown();
	void stopGames();
	template<class T>
	void registerSystem(std::initializer_list<UpdatePhase> phases, int order = 0)
	{
		registry_.add<T>(phases, order);
	}
	void update();
	Game* currentGame() const;
	void addShutdownHook(void (*hook)());

	NB3DFunction()
	Viewport* mainViewport() const { return mainViewport_.get(); }
	NB3DFunction()
	void setWindowViewport(Viewport* viewport = nullptr);
	Viewport* defaultViewport() const;
	InputContext* defaultInput() const;
	NB3DFunction()
	void clearResourceCache();
	NB3DFunction()
	void setDefaultMaterial(StandardMaterial* material);
	NB3DFunction()
	void setPassShader(MaterialKind kind, PassShader* shader);
	NB3DFunction()
	std::vector<double> transcodeImageKtx(std::string source, std::string destination, bool srgb, bool mipmaps,
		bool kaiser, bool border, bool preserveCoverage, float alphaCutoff, bool fade, int fadeStart, int fadeEnd);
	NB3DFunction()
	bool setClipboardText(std::string text);
	NB3DFunction()
	void setWindowDragRegion(std::string elementId);
	const std::string& windowDragRegion() const { return dragRegion_; }
	NB3DFunction()
	bool minimizeWindow();
	NB3DFunction()
	bool toggleWindowMaximized();
	NB3DFunction()
	bool windowMaximized() const;
	NB3DFunction()
	bool requestWindowClose();

private:
	App();
	~App();

	friend class Game;
	SystemRegistry registry_;
	std::vector<SharedPtr<Game>> games_;
	Game* current_{};
	GameTime previewTime_;
	std::vector<void (*)()> shutdownHooks_;
	SharedPtr<Viewport> mainViewport_;
	WindowCompositor* compositor_{};
	std::string dragRegion_;
	SDL_Window* window_{};
};
