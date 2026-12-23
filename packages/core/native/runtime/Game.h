#pragma once

#include "Ptr.h"
#include "GameTime.h"
#include "System.h"
#include "Game.generated.h"
#include <array>
#include <functional>
#include <memory>
#include <vector>

class Camera;
class Scene;
class Viewport;
class InputContext;

NB3DEnum()
enum class GameState
{
	Stopped, Starting, Running, Paused, Stopping
};

NB3DClass({ EditorHidden: true })
class Game : public RefCounted
{
	GENERATED_BODY()
public:
	Game();
	~Game() override;

	NB3DFunction()
	void prepare(Node* root, Camera* camera = nullptr);
	NB3DFunction()
	SharedPtr<Viewport> createViewport();
	NB3DFunction()
	void start();
	NB3DFunction()
	void pause();
	NB3DFunction()
	void resume();
	NB3DFunction()
	void stop(bool transition = false);
	NB3DFunction()
	GameState getState() const { return state_; }
	NB3DFunction()
	double getTimeScale() const { return time_.scale; }
	NB3DFunction()
	void setTimeScale(double scale);
	NB3DFunction()
	InputContext* getInput() const { return input_.get(); }

	Node* root() const { return root_.get(); }
	Scene* scene() const { return scene_.get(); }
	Camera* camera() const { return camera_.get(); }
	void update(double dt);
	void emitContact(ContactKind kind, Node* a, Node* b);
	template<class T> T* system() const
	{
		for (const auto& entry : systems_)
			if (auto* result = dynamic_cast<T*>(entry.get())) return result;
		return nullptr;
	}

	std::function<void()> stateChanged;
	std::function<void()> frameEnded;
	std::function<void(const char*)> failed;

private:
	friend class App;
	struct Scope;
	void setState(GameState state);
	void run(UpdatePhase phase, double dt);
	GameState state_{GameState::Stopped};
	SharedPtr<Scene> scene_;
	SharedPtr<Node> root_;
	SharedPtr<Camera> camera_;
	SharedPtr<InputContext> input_;
	std::vector<std::unique_ptr<System>> systems_;
	std::array<std::vector<System*>, static_cast<size_t>(UpdatePhase::Count)> phases_;
	size_t started_{};
	GameTime time_;
	bool busy_{};
};
