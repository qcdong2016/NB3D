#pragma once

#include "Ui.h"
#include <quickjs.h>

namespace VibeUI {

class UiJs {
public:
	explicit UiJs(Ui& ui);
	UiJs(Ui& ui, JSRuntime* runtime, JSContext* context);
	~UiJs();
	bool load(const char* path);
	bool evaluate(std::string_view code, const char* name);
	bool runJobs();
	JSContext* context() const { return context_; }
	void notify(const char* name, const char* value);
	bool healthy() const { return healthy_; }

private:
	bool dispatch(int id, const char* event, const std::string& value);
	void reportException(bool fatal = true);

	void bind();

	Ui& ui_;
	void* state_{};
	JSRuntime* runtime_{};
	JSContext* context_{};
	bool own_{true};
	bool healthy_{};
};

}
