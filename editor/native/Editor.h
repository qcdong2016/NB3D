#pragma once

#include <memory>
#include <string>

namespace VibeUI { class Ui; }

class Editor
{
public:
	Editor();
	~Editor();
	void start(const std::string& assets, const std::string& project, unsigned frames);
	bool step();
	VibeUI::Ui& ui();

private:
	struct State;
	std::unique_ptr<State> state_;
};
