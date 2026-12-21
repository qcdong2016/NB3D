#pragma once

#include <node_api.h>
#include <memory>

class Viewport;

namespace NB3DUI {

class Ui;

class UiJs
{
public:
	struct Bindings;
	using ResolveViewport = Viewport* (*)(napi_env, napi_value);

	UiJs(napi_env env, Ui& ui, ResolveViewport resolveViewport);
	~UiJs();
	napi_value bind();

private:
	std::unique_ptr<Bindings> state_;
};

}
