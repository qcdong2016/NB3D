#include "Game.h"
#include "App.h"
#include "Scene.h"
#include "Camera.h"
#include <SDL3/SDL_timer.h>
#include <cmath>
#include <stdexcept>

struct Game::Scope
{
	Game& game;
	Game* previous;
	explicit Scope(Game& game) : game(game), previous(App::get()->current_)
	{
		if (game.busy_) throw std::runtime_error("Recursive game lifecycle operation");
		game.busy_ = true;
		App::get()->current_ = &game;
	}
	~Scope()
	{
		App::get()->current_ = previous;
		game.busy_ = false;
	}
};

Game::Game() = default;
Game::~Game() = default;

void Game::prepare(Node* root, Camera* camera)
{
	if (busy_ || state_ != GameState::Stopped || !root || (camera && !root->contains(camera->getNode())))
		throw std::runtime_error("Invalid game scene");
	auto& app = *App::get();
	if (app.registry_.entries.empty()) throw std::runtime_error("Application is not running");
	scene_ = makeShared<Scene>();
	scene_->setPipelineCache(&PipelineCache::get());
	input_ = makeShared<InputContext>();
	input_->setEnabled(false);
	root_.reset(root);
	camera_.reset(camera);
	scene_->addChild(root);
	time_.accumulator = 0;
	// Lifetime follows registration order. Phase order is independent.
	const auto& registry = app.registry_;
	for (const auto& entry : registry.entries) systems_.push_back(entry.create());
	for (auto i : registry.updateOrder)
		for (auto phase : registry.entries[i].phases) phases_[static_cast<size_t>(phase)].push_back(systems_[i].get());
	app.games_.emplace_back(this);
	setState(GameState::Starting);
}

SharedPtr<Viewport> Game::createViewport()
{
	if (!scene_) throw std::runtime_error("Game has no scene");
	auto view = makeShared<Viewport>(scene_, input_);
	view->setCamera(camera_.get());
	return view;
}

void Game::setTimeScale(double scale)
{
	if (!std::isfinite(scale) || scale < 0) throw std::runtime_error("Invalid time scale");
	time_.scale = scale;
}

void Game::setState(GameState state)
{
	if (state == GameState::Running) time_.lastTick = SDL_GetTicksNS();
	state_ = state;
	if (stateChanged) stateChanged();
}

void Game::start()
{
	if (state_ != GameState::Starting) throw std::runtime_error("Game is not prepared");
	try
	{
		Scope scope(*this);
		input_->setEnabled(true);
		while (started_ < systems_.size()) systems_[started_++]->onStart(*this);
		setState(GameState::Running);
	}
	catch (...)
	{
		stop();
		throw;
	}
}

void Game::pause()
{
	if (state_ != GameState::Running) return;
	Scope scope(*this);
	input_->setEnabled(false);
	for (auto& system : systems_) system->onPause(*this);
	setState(GameState::Paused);
}

void Game::resume()
{
	if (state_ != GameState::Paused) return;
	Scope scope(*this);
	input_->setEnabled(true);
	for (auto& system : systems_) system->onResume(*this);
	setState(GameState::Running);
}

void Game::stop(bool transition)
{
	if (state_ == GameState::Stopped || state_ == GameState::Stopping) return;
	SharedPtr<Game> keepAlive(this);
	Scope scope(*this);
	std::exception_ptr failure;
	auto cleanup = [&](auto fn) {
		try { fn(); }
		catch (...) { if (!failure) failure = std::current_exception(); }
	};
	cleanup([&] { setState(GameState::Stopping); });
	input_->setEnabled(false);
	for (size_t i = started_; i > 0; --i)
		cleanup([&] { systems_[i - 1]->onStop(*this, transition); });
	// Components detach while their system resources are still alive.
	while (scene_->childCount()) scene_->child(scene_->childCount() - 1)->removeFromParent();
	// Attaching a root can allocate resources even if loading was cancelled before start.
	for (auto it = systems_.rbegin(); it != systems_.rend(); ++it)
		cleanup([&] { (*it)->onRelease(*this); });
	started_ = 0;
	for (auto& phase : phases_) phase.clear();
	systems_.clear();
	camera_ = nullptr;
	root_ = nullptr;
	scene_ = nullptr;
	input_ = nullptr;
	std::erase_if(App::get()->games_, [this](const auto& game) { return game.get() == this; });
	cleanup([&] { setState(GameState::Stopped); });
	stateChanged = {};
	frameEnded = {};
	failed = {};
	if (failure) std::rethrow_exception(failure);
}

void Game::emitContact(ContactKind kind, Node* a, Node* b)
{
	for (auto& system : systems_) system->onContact(kind, a, b);
}

void Game::run(UpdatePhase phase, double dt)
{
	for (auto* system : phases_[static_cast<size_t>(phase)]) system->onUpdate(*this, phase, dt);
}

void Game::update(double dt)
{
	if (state_ != GameState::Running) return;
	Scope scope(*this);
	dt = time_.advance(dt);
	while (time_.takeFixedStep())
	{
		struct FixedScope
		{
			InputContext* input;
			~FixedScope() { input->endFixedStep(); }
		} fixed{input_.get()};
		input_->beginFixedStep();
		run(UpdatePhase::PreFixedUpdate, GameTime::fixedDelta);
		run(UpdatePhase::FixedUpdate, GameTime::fixedDelta);
		run(UpdatePhase::PostFixedUpdate, GameTime::fixedDelta);
	}
	run(UpdatePhase::PreUpdate, dt);
	run(UpdatePhase::Update, dt);
	run(UpdatePhase::PostUpdate, dt);
	run(UpdatePhase::PreRender, dt);
}
