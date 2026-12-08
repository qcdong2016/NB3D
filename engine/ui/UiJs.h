#pragma once

#include <node_api.h>
#include <memory>

namespace VibeUI {

class Ui;

class UiJs
{
public:
	struct Bindings;

	UiJs(napi_env env, Ui& ui);
	~UiJs();
	napi_value bind();

private:
	std::unique_ptr<Bindings> state_;
};

}
