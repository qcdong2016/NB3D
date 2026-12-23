#include "WindowRuntime.h"
#include "App.h"
#include "ScriptSystem.h"
#include "UiJs.h"
#include "Viewport.h"
#include "Scene.h"
#include "Values.h"
#include "TypedArray.h"
#include "bind/bind.h"
#include <atomic>
#include <cmath>
#include <cstring>
#include <limits>
#include <memory>
#include <unordered_set>
#include <vector>
#include <tracy/Tracy.hpp>

namespace {

constexpr napi_type_tag engineTag{0x78d6b8a11a8b4c3d, 0x839857d23c311170};
std::atomic_flag windowOpen;
struct WrappedBox;
using Boxes = std::unordered_set<WrappedBox*>;

struct WrappedBox
{
	std::shared_ptr<Boxes> registry;
	Box* box;
	bool singleton;

	~WrappedBox()
	{
		registry->erase(this);
		freeBox(box);
	}

	void invalidate()
	{
		freeBox(std::exchange(box, nullptr));
	}
};

struct Addon
{
	napi_env env;
	std::shared_ptr<Boxes> boxes = std::make_shared<Boxes>();
	napi_ref prototypes[kBindClassCount]{};
	napi_ref constructors[kBindClassCount]{};
	std::unique_ptr<WindowRuntime> window;
	std::unique_ptr<NB3DUI::UiJs> ui;
	bool stepping{};
	bool closingEnvironment{};
	SharedPtr<Scene> observed;
	Scene::Observer observer;
	napi_ref listener{};

	void stopObserving()
	{
		if (observed) observed->observer = nullptr;
		observed = nullptr;
		observer.pending.clear();
		if (listener) napi_delete_reference(env, std::exchange(listener, nullptr));
	}

	void dispatchChanges()
	{
		if (observer.pending.empty()) return;
		// Dispatch only after the native call has completed. A callback may call
		// back into the engine or replace its subscription.
		auto changes = std::exchange(observer.pending, {});
		const auto callback = Napi::value(env, listener);
		for (const auto& change : changes)
		{
			const napi_value args[] = {Napi::number(env, static_cast<double>(change.node)),
				Napi::string(env, change.kind), Napi::number(env, change.index), Napi::string(env, change.field),
				Napi::number(env, change.destination)};
			Napi::call(env, Napi::undefined(env), callback, std::size(args), args);
		}
	}

	void stop()
	{
		stopObserving();
		if (!window) return;
		App::get()->stopGames();
		ui.reset();
		for (auto* box : *boxes)
			if (!box->singleton) box->invalidate();
		window.reset();
		windowOpen.clear();
	}

	void wrap(napi_value value, Box* box, bool singleton = false)
	{
		std::unique_ptr<Box, decltype(&freeBox)> owned(box, freeBox);
		auto wrapper = std::unique_ptr<WrappedBox>(new WrappedBox{boxes, owned.release(), singleton});
		boxes->insert(wrapper.get());
		Napi::check(napi_type_tag_object(env, value, &engineTag));
		Napi::check(napi_wrap(env, value, wrapper.get(),
			[](napi_env, void* data, void*) { delete static_cast<WrappedBox*>(data); }, nullptr, nullptr));
		wrapper.release();
	}

	napi_value makeBox(void* ptr, const std::type_info& type, bool singleton = false)
	{
		for (int i = 0; i < kBindClassCount; ++i)
		{
			if (kBindClasses[i].type != type) continue;
			const auto value = Napi::withPrototype(env, Napi::value(env, prototypes[i]));
			wrap(value, bindWrap(ptr, type), singleton);
			return value;
		}
		throw std::runtime_error("Unknown engine binding type");
	}
};

Addon& addon(napi_env env)
{
	void* data;
	Napi::check(napi_get_instance_data(env, &data));
	return *static_cast<Addon*>(data);
}

Box* boxOf(napi_env env, napi_value value)
{
	bool tagged = false;
	const auto type = Napi::type(env, value);
	if (type != napi_object && type != napi_function) return nullptr;
	Napi::check(napi_check_object_type_tag(env, value, &engineTag, &tagged));
	if (!tagged) return nullptr;
	void* data;
	Napi::check(napi_unwrap(env, value, &data));
	return static_cast<WrappedBox*>(data)->box;
}

class BindCall : public ScriptVM
{
	napi_env env_;
	std::span<const napi_value> args_;

	napi_value arg(int index) const
	{
		return index < static_cast<int>(args_.size()) ? args_[index] : Napi::undefined(env_);
	}

	napi_value element(int i, int index) const { return Napi::at(env_, arg(i), index); }

public:
	napi_value result{};

	BindCall(napi_env env, std::span<const napi_value> args) : env_(env), args_(args) {}

	int argCount() override { return static_cast<int>(args_.size()); }
	int argInt(int i) override { return Napi::integerValue(env_, arg(i)); }
	double argNum(int i) override { return Napi::numberValue(env_, arg(i)); }
	bool argBool(int i) override { return Napi::truthy(env_, arg(i)); }
	std::string argStr(int i) override { return Napi::text(env_, arg(i)); }
	std::string argDump(int i) override { return argStr(i); }
	Box* argBox(int i) override { return boxOf(env_, arg(i)); }
	bool argIsFunc(int i) override { return Napi::type(env_, arg(i)) == napi_function; }
	void* pinFunc(int i) override { return Napi::reference(env_, arg(i)); }
	void unpinFunc(void* fn) override { Napi::check(napi_delete_reference(env_, static_cast<napi_ref>(fn))); }

	ArgKind argKind(int i) override
	{
		if (i >= argCount()) return ArgKind::None;
		const auto value = arg(i);
		switch (Napi::type(env_, value))
		{
		case napi_null:
		case napi_undefined: return ArgKind::Nil;
		case napi_boolean: return ArgKind::Bool;
		case napi_number: return ArgKind::Num;
		case napi_string: return ArgKind::Str;
		case napi_function: return ArgKind::Func;
		case napi_object:
		{
			bool isArray;
			Napi::check(napi_is_array(env_, value, &isArray));
			return isArray ? ArgKind::Arr : ArgKind::Box;
		}
		default: return ArgKind::None;
		}
	}

	int argType(int i) override
	{
		if (!argIsFunc(i)) return -1;
		const auto& state = addon(env_);
		for (int index = 0; index < kBindClassCount; ++index)
		{
			bool same;
			Napi::check(napi_strict_equals(env_, arg(i), Napi::value(env_, state.constructors[index]), &same));
			if (same) return index;
		}
		return -1;
	}

	Float32Array argFloat32Array(int i) override { return Napi::TypedArray<float>::fromJS(env_, arg(i)); }
	Int32Array argInt32Array(int i) override { return Napi::TypedArray<int32_t>::fromJS(env_, arg(i)); }
	Uint8Array argUint8Array(int i) override { return Napi::TypedArray<uint8_t>::fromJS(env_, arg(i)); }
	Uint32Array argUint32Array(int i) override { return Napi::TypedArray<uint32_t>::fromJS(env_, arg(i)); }
	void retArray(const Float32Array& array) override { result = Napi::TypedArray<float>::toJS(env_, array); }
	void retArray(const Int32Array& array) override { result = Napi::TypedArray<int32_t>::toJS(env_, array); }
	void retArray(const Uint8Array& array) override { result = Napi::TypedArray<uint8_t>::toJS(env_, array); }
	void retArray(const Uint32Array& array) override { result = Napi::TypedArray<uint32_t>::toJS(env_, array); }

	int argLen(int i) override
	{
		uint32_t length;
		Napi::check(napi_get_array_length(env_, arg(i), &length));
		return static_cast<int>(length);
	}
	Box* argAtBox(int i, int index) override { return boxOf(env_, element(i, index)); }
	bool argAtNil(int i, int index) override
	{
		const auto type = Napi::type(env_, element(i, index));
		return type == napi_null || type == napi_undefined;
	}
	int argAtInt(int i, int index) override { return Napi::integerValue(env_, element(i, index)); }
	double argAtNum(int i, int index) override
	{
		const auto value = element(i, index);
		return Napi::type(env_, value) == napi_number ? Napi::numberValue(env_, value) :
			std::numeric_limits<double>::quiet_NaN();
	}
	std::string argAtFieldStr(int i, int index, const char* field) override
	{
		return Napi::text(env_, Napi::get(env_, element(i, index), field));
	}
	int argAtFieldInt(int i, int index, const char* field) override
	{
		return Napi::integerValue(env_, Napi::get(env_, element(i, index), field));
	}

	void retNil() override { result = Napi::undefined(env_); }
	void retBool(bool v) override { result = Napi::boolean(env_, v); }
	void retInt(int v) override { retNum(v); }
	void retNum(double v) override { result = Napi::number(env_, v); }
	void retStr(std::string_view v) override { result = Napi::string(env_, v); }
	void retBox(void* ptr, bool, const std::type_info& type) override { result = addon(env_).makeBox(ptr, type); }
	void retBoxes(const std::vector<void*>& values, const std::type_info& type) override
	{
		result = Napi::array(env_, values.size());
		for (uint32_t i = 0; i < values.size(); ++i)
		{
			const auto value = values[i] ? addon(env_).makeBox(values[i], type) : Napi::undefined(env_);
			Napi::check(napi_set_element(env_, result, i, value));
		}
	}

	void retBytes(std::span<const uint8_t> bytes) override
	{
		void* data;
		napi_value buffer;
		Napi::check(napi_create_arraybuffer(env_, bytes.size(), &data, &buffer));
		if (!bytes.empty()) std::memcpy(data, bytes.data(), bytes.size());
		Napi::check(napi_create_typedarray(env_, napi_uint8_array, bytes.size(), buffer, 0, &result));
	}

	void retNums(const double* values, int count) override
	{
		result = Napi::array(env_, count);
		for (int i = 0; i < count; ++i)
			Napi::check(napi_set_element(env_, result, i, Napi::number(env_, values[i])));
	}
	void retStrs(const std::string* values, int count) override
	{
		result = Napi::array(env_, count);
		for (int i = 0; i < count; ++i)
			Napi::check(napi_set_element(env_, result, i, Napi::string(env_, values[i])));
	}
	void retPair(const char* a, int av, const char* b, int bv) override
	{
		result = Napi::object(env_);
		Napi::set(env_, result, a, Napi::number(env_, av));
		Napi::set(env_, result, b, Napi::number(env_, bv));
	}

};

enum class Member { Method, Getter, Setter };

template<Member member>
napi_value invoke(napi_env env, napi_callback_info info)
{
	return Napi::callback(env, [&] {
		const Napi::Args args(env, info);
		BindCall frame(env, args.values);
		Call call{&frame, boxOf(env, args.self)};
		const char* name;
		BindFn fn;
		if constexpr (member == Member::Method)
		{
			const auto& method = *static_cast<const FnDef*>(args.data);
			fn = method.fn;
			name = method.name;
		}
		else
		{
			const auto& prop = *static_cast<const PropDef*>(args.data);
			fn = member == Member::Getter ? prop.get : prop.set;
			name = prop.name;
		}
		ZoneTransientN(bindZone, name, true);
		try { fn(call); }
		catch (const BindError& error) { return Napi::typeError(env, error.what()); }
		if constexpr (member != Member::Getter)
			addon(env).dispatchChanges();
		return frame.result ? frame.result : Napi::undefined(env);
	});
}

napi_value construct(napi_env env, napi_callback_info info)
{
	return Napi::callback(env, [&] {
		const Napi::Args args(env, info);
		const auto& cls = *static_cast<const BindClass*>(args.data);
		napi_value target;
		Napi::check(napi_get_new_target(env, info, &target));
		if (!target) return Napi::typeError(env, "Engine constructor requires new");
		std::vector<double> values;
		values.reserve(args.values.size());
		for (auto value : args.values) values.push_back(Napi::numberValue(env, value));
		auto* box = cls.alloc(values.data(), static_cast<int>(values.size()));
		if (!box) return Napi::typeError(env, "Engine type cannot be constructed");
		addon(env).wrap(args.self, box);
		return args.self;
	});
}

void addMethod(napi_env env, napi_value target, const FnDef& method)
{
	const napi_property_descriptor desc{method.name, nullptr, invoke<Member::Method>,
		nullptr, nullptr, nullptr, napi_default_method, const_cast<FnDef*>(&method)};
	Napi::check(napi_define_properties(env, target, 1, &desc));
}

void bind(napi_env env, napi_value exports)
{
	auto& state = addon(env);
	for (int i = 0; i < kBindEnumCount; ++i)
	{
		const auto& enumeration = kBindEnums[i];
		napi_value value = Napi::object(env);
		for (int j = 0; j < enumeration.count; ++j)
			Napi::set(env, value, enumeration.values[j].name, Napi::number(env, enumeration.values[j].value));
		Napi::set(env, exports, enumeration.name, value);
	}
	for (int i = 0; i < kBindClassCount; ++i)
	{
		const auto& cls = kBindClasses[i];
		napi_value ctor;
		Napi::check(napi_define_class(env, cls.name, NAPI_AUTO_LENGTH, construct, const_cast<BindClass*>(&cls),
			0, nullptr, &ctor));
		const auto prototype = Napi::get(env, ctor, "prototype");
		state.prototypes[i] = Napi::reference(env, prototype);
		state.constructors[i] = Napi::reference(env, ctor);
		int count = 0;
		const auto* methods = cls.fns(&count);
		for (int j = 0; j < count; ++j)
			addMethod(env, methods[j].isStatic ? ctor : prototype, methods[j]);
		if (cls.props)
		{
			const auto* props = cls.props(&count);
			for (int j = 0; j < count; ++j)
			{
				const auto& prop = props[j];
				const napi_property_descriptor desc{prop.name, nullptr, nullptr,
					prop.get ? invoke<Member::Getter> : nullptr, prop.set ? invoke<Member::Setter> : nullptr,
					nullptr, napi_configurable, const_cast<PropDef*>(&prop)};
				Napi::check(napi_define_properties(env, prototype, 1, &desc));
			}
		}

		bool singleton = false;
		for (int j = 0; j < kBindSingletonCount; ++j)
			singleton = singleton || kBindSingletons[j].cls == i;
		if (!singleton) Napi::set(env, exports, cls.name, ctor);
	}
	const auto object = Napi::get(env, Napi::global(env), "Object");
	const auto setPrototype = Napi::get(env, object, "setPrototypeOf");
	for (int i = 0; i < kBindClassCount; ++i)
	{
		const auto* base = kBindClasses[i].superType;
		if (!base) continue;
		for (int j = 0; j < kBindClassCount; ++j)
		{
			if (kBindClasses[j].type != *base) continue;
			const napi_value args[] = {Napi::value(env, state.prototypes[i]), Napi::value(env, state.prototypes[j])};
			Napi::call(env, object, setPrototype, 2, args);
			break;
		}
	}
	for (int i = 0; i < kBindNsCount; ++i)
	{
		const auto& ns = kBindNs[i];
		const auto object = Napi::object(env);
		int count;
		const auto* methods = ns.fns(&count);
		for (int j = 0; j < count; ++j) addMethod(env, object, methods[j]);
		Napi::set(env, exports, ns.name, object);
	}
	for (int i = 0; i < kBindSingletonCount; ++i)
	{
		const auto& singleton = kBindSingletons[i];
		Napi::set(env, exports, singleton.name, state.makeBox(singleton.get(), kBindClasses[singleton.cls].type, true));
	}
	for (int i = 0; i < kBindExportCount; ++i)
	{
		const auto& entry = kBindExports[i];
		auto module = Napi::get(env, exports, entry.module);
		if (Napi::type(env, module) == napi_undefined)
		{
			module = Napi::object(env);
			Napi::set(env, exports, entry.module, module);
		}
		Napi::set(env, module, entry.name, Napi::undefined(env));
	}
}

#ifdef TRACY_ENABLE
napi_value traceZone(napi_env env, napi_callback_info info)
{
	return Napi::callback(env, [&] {
		const Napi::Args args(env, info);
		if (args.values.size() < 2 || Napi::type(env, args.values[1]) != napi_function)
			return Napi::typeError(env, "traceZone expects a name and a function");
		ZoneScopedN("JS Trace");
		if (ZoneIsActive)
		{
			const auto name = Napi::text(env, args.values[0]);
			ZoneName(name.data(), name.size());
		}
		return Napi::call(env, Napi::undefined(env), args.values[1], 0, nullptr);
	});
}
#endif

napi_value start(napi_env env, napi_callback_info info)
{
	return Napi::callback(env, [&] {
		const Napi::Args args(env, info);
		if (args.values.size() < 3 || args.values.size() > 5 || Napi::type(env, args.values[0]) != napi_string)
			return Napi::typeError(env, "start requires a title, width, height and optional frame limit and borderless flag");
		const auto title = Napi::text(env, args.values[0]);
		auto wholeNumber = [&](size_t index, double minimum, double maximum) {
			const auto value = args.values[index];
			if (Napi::type(env, value) != napi_number) bindFail("Expected an integer");
			const auto number = Napi::numberValue(env, value);
			if (!(number >= minimum && number <= maximum) || std::floor(number) != number)
				bindFail("Integer out of range");
			return number;
		};
		const auto width = static_cast<int>(wholeNumber(1, 1, std::numeric_limits<int>::max()));
		const auto height = static_cast<int>(wholeNumber(2, 1, std::numeric_limits<int>::max()));
		const auto limit = args.values.size() >= 4 && Napi::type(env, args.values[3]) != napi_undefined ?
			static_cast<unsigned>(wholeNumber(3, 0, std::numeric_limits<unsigned>::max())) : 0;
		const bool borderless = args.values.size() == 5 && Napi::truthy(env, args.values[4]);
		auto& state = addon(env);
		if (windowOpen.test_and_set()) throw std::runtime_error("An application window is already open");
		try
		{
			state.window = std::make_unique<WindowRuntime>();
			state.window->start(title.c_str(), width, height, limit, borderless);
			state.ui = std::make_unique<NB3DUI::UiJs>(env, state.window->ui(), [](napi_env env, napi_value value) {
				const auto* box = boxOf(env, value);
				return boxIs(box, typeid(Viewport)) ? static_cast<Viewport*>(box->ptr) : nullptr;
			});
			return state.ui->bind();
		}
		catch (...)
		{
			if (state.window) state.stop();
			else windowOpen.clear();
			throw;
		}
	});
}

napi_value observeScene(napi_env env, napi_callback_info info)
{
	return Napi::callback(env, [&] {
		auto& state = addon(env);
		const Napi::Args args(env, info);
		if (args.values.empty())
		{
			state.stopObserving();
			return Napi::undefined(env);
		}
		auto* box = boxOf(env, args.values[0]);
		if (!boxIs(box, typeid(Node)) || args.values.size() < 2 || Napi::type(env, args.values[1]) != napi_function)
			return Napi::typeError(env, "Expected a scene node and a change listener");
		auto* scene = static_cast<Node*>(box->ptr)->getScene();
		if (!scene) return Napi::typeError(env, "Node is not attached to a scene");
		const auto target = args.values.size() > 2 ? Napi::numberValue(env, args.values[2]) : 0;
		if (!(target >= 0 && target <= 9007199254740991. && target == std::floor(target)))
			return Napi::typeError(env, "Expected a node ID");
		state.stopObserving();
		state.listener = Napi::reference(env, args.values[1]);
		state.observed = SharedPtr<Scene>(scene);
		state.observer.target = static_cast<uint64_t>(target);
		scene->observer = &state.observer;
		return Napi::undefined(env);
	});
}

struct GameListener
{
	Addon& addon;
	napi_ref ref;

	GameListener(Addon& addon, napi_value callbacks) : addon(addon), ref(Napi::reference(addon.env, callbacks)) {}
	~GameListener() { napi_delete_reference(addon.env, ref); }

	void call(const char* name, std::initializer_list<napi_value> args = {})
	{
		if (addon.closingEnvironment) return;
		const auto env = addon.env;
		addon.dispatchChanges();
		const auto receiver = Napi::value(env, ref);
		Napi::call(env, receiver, Napi::get(env, receiver, name), args.size(), args.begin());
	}

	void fail(const char* message)
	{
		const auto env = addon.env;
		bool pending = false;
		Napi::check(napi_is_exception_pending(env, &pending));
		napi_value error;
		if (pending) Napi::check(napi_get_and_clear_last_exception(env, &error));
		else Napi::check(napi_create_error(env, nullptr, Napi::string(env, message), &error));
		call("error", {error});
	}
};

napi_value bindGame(napi_env env, napi_callback_info info)
{
	return Napi::callback(env, [&] {
		auto& state = addon(env);
		const Napi::Args args(env, info);
		auto* box = args.values.empty() ? nullptr : boxOf(env, args.values[0]);
		if (!boxIs(box, typeid(Game)) || args.values.size() != 2 || Napi::type(env, args.values[1]) != napi_object)
			return Napi::typeError(env, "Expected a game and its script callbacks");
		auto& game = *static_cast<Game*>(box->ptr);
		auto* scripts = game.system<ScriptSystem>();
		if (!scripts || game.getState() != GameState::Starting || game.stateChanged)
			return Napi::typeError(env, "Expected an unbound, prepared game");
		for (auto name : {"start", "stop", "fixedUpdate", "update", "contact", "stateChanged", "frameEnded", "error"})
			if (Napi::type(env, Napi::get(env, args.values[1], name)) != napi_function)
				return Napi::typeError(env, "Missing game callback");

		auto listener = std::make_shared<GameListener>(state, args.values[1]);
		scripts->start = [listener] { listener->call("start"); };
		scripts->stop = [listener] { listener->call("stop"); };
		scripts->fixedUpdate = [listener, env](double dt) { listener->call("fixedUpdate", {Napi::number(env, dt)}); };
		scripts->update = [listener, env](double dt) { listener->call("update", {Napi::number(env, dt)}); };
		scripts->contact = [listener, env](ContactKind kind, Node* a, Node* b) {
			static constexpr const char* methods[] = {"onCollisionEnter", "onCollisionExit", "onTriggerEnter", "onTriggerExit"};
			listener->call("contact", {Napi::string(env, methods[static_cast<size_t>(kind)]),
				listener->addon.makeBox(a, typeid(Node)), listener->addon.makeBox(b, typeid(Node))});
		};
		game.stateChanged = [listener] { listener->call("stateChanged"); };
		game.frameEnded = [listener] { listener->call("frameEnded"); };
		game.failed = [listener](const char* message) { listener->fail(message); };
		return Napi::undefined(env);
	});
}

napi_value step(napi_env env, napi_callback_info info)
{
	return Napi::callback(env, [&] {
		auto& state = addon(env);
		if (!state.window) throw std::runtime_error("Application window is closed");
		if (state.stepping) throw std::runtime_error("Application is already rendering a frame");
		struct FrameGuard
		{
			bool& stepping;
			~FrameGuard() { stepping = false; }
		} guard{state.stepping};
		state.stepping = true;
		const Napi::Args args(env, info);
		auto callback = [&](size_t index) -> napi_value {
			if (index >= args.values.size() || Napi::type(env, args.values[index]) == napi_undefined)
				return nullptr;
			if (Napi::type(env, args.values[index]) != napi_function) bindFail("Expected a callback");
			return args.values[index];
		};
		const auto prepare = callback(0);
		const auto escape = callback(1);
		const auto close = callback(2);
		const bool inputBlocked = args.values.size() > 3 && Napi::truthy(env, args.values[3]);
		const bool running = state.window->step(
			[&](unsigned width, unsigned height) {
				if (!prepare) return;
				const napi_value size[]{Napi::number(env, width), Napi::number(env, height)};
				Napi::call(env, Napi::undefined(env), prepare, std::size(size), size);
			},
			[&] { return escape && Napi::truthy(env, Napi::call(env, Napi::undefined(env), escape, 0, nullptr)); },
			[&] { return !close || Napi::truthy(env, Napi::call(env, Napi::undefined(env), close, 0, nullptr)); },
			inputBlocked);
		state.dispatchChanges();
		return Napi::boolean(env, running);
	});
}

napi_value stop(napi_env env, napi_callback_info)
{
	return Napi::callback(env, [&] {
		auto& state = addon(env);
		if (Napi::callbackDepth > 1) throw std::runtime_error("Cannot close the application inside a native callback");
		state.stop();
		return Napi::undefined(env);
	});
}

}

NAPI_MODULE_INIT()
{
	return Napi::callback(env, [&] {
		auto state = std::make_unique<Addon>(Addon{env});
		Napi::check(napi_set_instance_data(env, state.get(), [](napi_env, void* data, void*) {
			delete static_cast<Addon*>(data);
		}, nullptr));
		auto* instance = state.release();
		Napi::check(napi_add_env_cleanup_hook(env, [](void* data) {
			auto* addon = static_cast<Addon*>(data);
			addon->closingEnvironment = true;
			addon->stop();
		}, instance));
		bind(env, exports);
		const napi_property_descriptor methods[] = {
			{"start", nullptr, start, nullptr, nullptr, nullptr, napi_default_method, nullptr},
			{"observeScene", nullptr, observeScene, nullptr, nullptr, nullptr, napi_default_method, nullptr},
			{"bindGame", nullptr, bindGame, nullptr, nullptr, nullptr, napi_default_method, nullptr},
			{"step", nullptr, step, nullptr, nullptr, nullptr, napi_default_method, nullptr},
			{"stop", nullptr, stop, nullptr, nullptr, nullptr, napi_default_method, nullptr},
		};
		Napi::check(napi_define_properties(env, exports, std::size(methods), methods));
#ifdef TRACY_ENABLE
		napi_value trace;
		Napi::check(napi_create_function(env, "traceZone", NAPI_AUTO_LENGTH, traceZone, nullptr, &trace));
		Napi::set(env, exports, "traceZone", trace);
#endif
		return exports;
	});
}
