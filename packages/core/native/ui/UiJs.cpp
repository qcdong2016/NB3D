#include "UiJs.h"
#include "Ui.h"
#include "TextField.h"
#include "Values.h"
#include <algorithm>
#include <cmath>
#include <unordered_map>

namespace VibeUI {
namespace {

using Handle = std::shared_ptr<Node>;
struct NodeObject;
using NodeRegistry = std::unordered_map<int, NodeObject*>;

struct NodeObject
{
	Handle node;
	std::shared_ptr<NodeRegistry> registry;
	int id;
	napi_ref ref{};
};

constexpr napi_type_tag nodeTag{0xfeec071859094cd2, 0xbf1ad8ed5d08337e};

}

struct UiJs::Bindings
{
	napi_env env;
	Ui* ui;
	ResolveViewport resolveViewport;
	napi_ref prototype{};
	napi_ref linksKey{};
	std::shared_ptr<NodeRegistry> nodes = std::make_shared<NodeRegistry>();
};

namespace {

using Bindings = UiJs::Bindings;
thread_local Bindings* activeBindings = nullptr;

Bindings& bindings(napi_env env)
{
	if (!activeBindings || activeBindings->env != env)
		throw std::runtime_error("Editor UI is closed");
	return *activeBindings;
}

void finalize(napi_env env, void* data, void*)
{
	std::unique_ptr<NodeObject> object(static_cast<NodeObject*>(data));
	object->registry->erase(object->id);
	if (object->ref) napi_delete_reference(env, object->ref);
}

napi_value nodeValue(napi_env env, int id)
{
	const auto& nodes = *bindings(env).nodes;
	const auto found = nodes.find(id);
	if (found != nodes.end())
		if (auto value = Napi::value(env, found->second->ref)) return value;
	return Napi::null(env);
}

napi_value wrap(napi_env env, const Handle& node)
{
	auto& state = bindings(env);
	const auto result = Napi::withPrototype(env, Napi::value(env, state.prototype));
	const auto edges = Napi::object(env);
	const napi_property_descriptor descriptor{nullptr, Napi::value(env, state.linksKey),
		nullptr, nullptr, nullptr, edges, napi_default, nullptr};
	Napi::check(napi_define_properties(env, result, 1, &descriptor));
	Napi::check(napi_type_tag_object(env, result, &nodeTag));
	auto object = std::make_unique<NodeObject>(NodeObject{node, state.nodes, node->id});
	Napi::check(napi_wrap(env, result, object.get(), finalize, nullptr, &object->ref));
	state.nodes->emplace(node->id, object.release());
	return result;
}

NodeObject* getObject(napi_env env, napi_value value)
{
	bool tagged = false;
	void* data = nullptr;
	if (Napi::type(env, value) == napi_object)
		Napi::check(napi_check_object_type_tag(env, value, &nodeTag, &tagged));
	if (tagged) Napi::check(napi_unwrap(env, value, &data));
	auto* object = static_cast<NodeObject*>(data);
	if (object && object->node && object->registry == bindings(env).nodes) return object;
	Napi::typeError(env, "Expected a live Vibe UI node");
	return nullptr;
}

Node* getNode(napi_env env, napi_value value)
{
	const auto* object = getObject(env, value);
	return object ? object->node.get() : nullptr;
}

napi_value setViewport(napi_env env, napi_value self, int argc, const napi_value* argv)
{
	const auto* object = getObject(env, self);
	if (!object) return nullptr;
	auto& state = bindings(env);
	Viewport* viewport = nullptr;
	if (argc && Napi::type(env, argv[0]) != napi_undefined && Napi::type(env, argv[0]) != napi_null)
	{
		viewport = state.resolveViewport(env, argv[0]);
		if (!viewport) return Napi::typeError(env, "Expected a live Viewport");
	}
	state.ui->attachViewport(object->node, viewport);
	return Napi::undefined(env);
}

napi_value stringValue(napi_env env, std::string_view value)
{
	return Napi::string(env, value);
}

napi_value syntaxError(napi_env env, const std::string& message)
{
	const auto ctor = Napi::get(env, Napi::global(env), "SyntaxError");
	const auto arg = Napi::string(env, message);
	napi_value error;
	Napi::check(napi_new_instance(env, ctor, 1, &arg, &error));
	Napi::check(napi_throw(env, error));
	return nullptr;
}

napi_value createElement(napi_env env, napi_value, int argc, const napi_value* argv)
{
	auto tag = Napi::text(env, argc ? argv[0] : Napi::undefined(env));
	for (auto& ch : tag)
		if (ch >= 'A' && ch <= 'Z') ch += 'a' - 'A';
	auto kind = Kind::Box;
	if (tag == "#text") kind = Kind::Text;
	if (tag == "button") kind = Kind::Button;
	if (tag == "input") kind = Kind::Input;
	return wrap(env, bindings(env).ui->create(kind, tag));
}

napi_value createTextNode(napi_env env, napi_value, int argc, const napi_value* argv)
{
	const auto value = Napi::text(env, argc ? argv[0] : Napi::undefined(env));
	auto node = bindings(env).ui->create(Kind::Text, "#text");
	node->set("text", value);

	return wrap(env, node);
}

// The JS heap owns these links so detached subtrees can be collected as cycles.
napi_value links(napi_env env, napi_value node)
{
	napi_value result;
	Napi::check(napi_get_property(env, node, Napi::value(env, bindings(env).linksKey), &result));
	return result;
}

void unlinkRefs(napi_env env, napi_value child, int id)
{
	const auto childLinks = links(env, child);
	const auto parent = Napi::get(env, childLinks, "parent");
	if (Napi::type(env, parent) != napi_object) return;
	Napi::check(napi_delete_element(env, links(env, parent), id, nullptr));
	Napi::set(env, childLinks, "parent", Napi::null(env));
}

template<bool Append>
napi_value insertChild(napi_env env, napi_value self, int argc, const napi_value* argv)
{
	if (!argc) return Napi::typeError(env, "a child node is required");
	auto* parent = getObject(env, self);
	if (!parent) return nullptr;
	auto* child = getObject(env, argv[0]);
	if (!child) return nullptr;
	Handle before;
	if (!Append && argc > 1 && Napi::type(env, argv[1]) != napi_undefined &&
		Napi::type(env, argv[1]) != napi_null)
	{
		const auto* anchor = getObject(env, argv[1]);
		if (!anchor) return nullptr;
		if (anchor == child) return argv[0];
		before = anchor->node;
		if (before->parent != parent->node.get())
			return Napi::typeError(env, "anchor is not a child of parent");
	}
	if (parent->node->kind == Kind::Text || parent->node->kind == Kind::Input)
		return Napi::typeError(env, "this element cannot have children");
	for (auto* ancestor = parent->node.get(); ancestor; ancestor = ancestor->parent)
		if (ancestor == child->node.get()) return Napi::typeError(env, "cannot insert an ancestor");

	const bool moved = child->node->parent != parent->node.get();
	parent->node->insert(child->node, before);
	if (moved)
	{
		unlinkRefs(env, argv[0], child->id);
		Napi::set(env, links(env, argv[0]), "parent", self);
		Napi::check(napi_set_element(env, links(env, self), child->id, argv[0]));
	}
	return argv[0];
}

void detachChild(napi_env env, Node& parent, Handle child)
{
	const auto ref = nodeValue(env, child->id);
	parent.remove(child);
	if (Napi::type(env, ref) != napi_null) unlinkRefs(env, ref, child->id);
}

napi_value removeChild(napi_env env, napi_value self, int argc, const napi_value* argv)
{
	if (!argc) return Napi::typeError(env, "a child node is required");
	auto* parent = getNode(env, self);
	if (!parent) return nullptr;
	const auto* child = getObject(env, argv[0]);
	if (!child) return nullptr;
	if (child->node->parent != parent) return Napi::typeError(env, "element is not a child");
	detachChild(env, *parent, child->node);
	return argv[0];
}

napi_value parentNode(napi_env env, napi_value self)
{
	const auto* node = getNode(env, self);
	if (!node) return nullptr;
	return node->parent ? nodeValue(env, node->parent->id) : Napi::null(env);
}

napi_value childNodes(napi_env env, napi_value self)
{
	const auto* node = getNode(env, self);
	if (!node) return nullptr;
	auto result = Napi::array(env, node->children.size());
	for (uint32_t i = 0; i < node->children.size(); ++i)
		Napi::check(napi_set_element(env, result, i, nodeValue(env, node->children[i]->id)));
	return result;
}

napi_value firstChild(napi_env env, napi_value self)
{
	const auto* node = getNode(env, self);
	if (!node) return nullptr;
	return node->children.empty() ? Napi::null(env) : nodeValue(env, node->children.front()->id);
}

napi_value nextSibling(napi_env env, napi_value self)
{
	const auto* node = getNode(env, self);
	if (!node) return nullptr;
	if (!node->parent) return Napi::null(env);
	const auto& siblings = node->parent->children;
	const auto it = std::find_if(siblings.begin(), siblings.end(), [node](const Handle& child) {
		return child.get() == node;
	});
	return it == siblings.end() || it + 1 == siblings.end() ? Napi::null(env) : nodeValue(env, (*(it + 1))->id);
}

napi_value tagName(napi_env env, napi_value self)
{
	const auto* node = getNode(env, self);
	return node ? stringValue(env, node->tag) : nullptr;
}

napi_value getAttribute(napi_env env, napi_value self, int argc, const napi_value* argv)
{
	const auto* node = getNode(env, self);
	if (!node) return nullptr;
	const auto name = Napi::text(env, argc ? argv[0] : Napi::undefined(env));
	const auto* value = node->attribute(name);

	return value ? stringValue(env, *value) : Napi::null(env);
}

template<bool InlineProperty>
napi_value setAttribute(napi_env env, napi_value self, int argc, const napi_value* argv)
{
	auto* node = getNode(env, self);
	if (!node) return nullptr;
	const auto name = Napi::text(env, argc ? argv[0] : Napi::undefined(env));
	const auto value = Napi::text(env, argc > 1 ? argv[1] : Napi::undefined(env));
	if constexpr (InlineProperty) node->setStyleProperty(name, value);
	else node->setAttribute(name, value);
	return Napi::undefined(env);
}

napi_value removeAttribute(napi_env env, napi_value self, int argc, const napi_value* argv)
{
	auto* node = getNode(env, self);
	if (!node) return nullptr;
	const auto name = Napi::text(env, argc ? argv[0] : Napi::undefined(env));
	node->removeAttribute(name);

	return Napi::undefined(env);
}

enum class StringProperty { Id, ClassName, Value };

template<StringProperty Property>
constexpr std::string_view attributeName()
{
	if constexpr (Property == StringProperty::Id) return "id";
	if constexpr (Property == StringProperty::ClassName) return "class";
	return "value";
}

template<StringProperty Property>
napi_value readString(napi_env env, napi_value self)
{
	const auto* node = getNode(env, self);
	if (!node) return nullptr;
	if constexpr (Property == StringProperty::Value)
		if (node->input) return stringValue(env, node->input->value());
	const auto* value = node->attribute(attributeName<Property>());
	return stringValue(env, value ? std::string_view(*value) : std::string_view{});
}

template<StringProperty Property>
napi_value writeString(napi_env env, napi_value self, napi_value input)
{
	auto* node = getNode(env, self);
	if (!node) return nullptr;
	const auto value = Napi::text(env, input);
	const auto name = attributeName<Property>();
	if (Property == StringProperty::Value && node->input) node->set(name, value);
	else node->setAttribute(name, value);

	return Napi::undefined(env);
}

void collectText(const Node& node, std::string& result)
{
	if (node.kind == Kind::Text) result += node.text;
	else for (const auto& child : node.children) collectText(*child, result);
}

napi_value textContent(napi_env env, napi_value self)
{
	const auto* node = getNode(env, self);
	if (!node) return nullptr;
	if (node->kind == Kind::Text) return stringValue(env, node->text);
	std::string result;
	collectText(*node, result);
	return stringValue(env, result);
}

napi_value setTextContent(napi_env env, napi_value self, napi_value input)
{
	auto* node = getNode(env, self);
	if (!node) return nullptr;
	const auto value = Napi::text(env, input);
	if (node->kind == Kind::Text)
	{
		if (node->text != value) node->set("text", value);

		return Napi::undefined(env);
	}
	while (!node->children.empty()) detachChild(env, *node, node->children.front());
	if (value.empty()) return Napi::undefined(env);
	if (node->kind == Kind::Input) return Napi::typeError(env, "this element cannot have children");
	auto text = bindings(env).ui->create(Kind::Text, "#text");
	text->set("text", value);
	const auto child = wrap(env, text);
	if (!insertChild<true>(env, self, 1, &child)) return nullptr;
	return Napi::undefined(env);
}

napi_value loadFont(napi_env env, napi_value, int argc, const napi_value* argv)
{
	if (argc < 2) return Napi::typeError(env, "loadFont requires a family and a path");
	const auto family = Napi::text(env, argv[0]);
	const auto path = Napi::text(env, argv[1]);
	return Napi::boolean(env, bindings(env).ui->loadFont(family, path.c_str()));
}

napi_value setStyleSheet(napi_env env, napi_value, int argc, const napi_value* argv)
{
	if (!argc) return Napi::typeError(env, "setStyleSheet requires CSS source");
	const auto source = Napi::text(env, argv[0]);
	std::string error;
	const bool result = bindings(env).ui->setStyleSheet(source, error);

	return result ? Napi::undefined(env) : syntaxError(env, error);
}

template<bool All>
napi_value query(napi_env env, napi_value, int argc, const napi_value* argv)
{
	if (!argc) return Napi::typeError(env, "query requires a selector");
	const auto selector = Napi::text(env, argv[0]);
	std::string error;
	const auto matches = bindings(env).ui->query(selector, All, error);

	if (!error.empty()) return syntaxError(env, error);
	if constexpr (!All) return matches.empty() ? Napi::null(env) : nodeValue(env, matches.front());

	auto result = Napi::array(env, matches.size());
	for (uint32_t i = 0; i < matches.size(); ++i)
		Napi::check(napi_set_element(env, result, i, nodeValue(env, matches[i])));
	return result;
}

napi_value getElementById(napi_env env, napi_value, int argc, const napi_value* argv)
{
	if (!argc) return Napi::typeError(env, "getElementById requires an id");
	const auto id = Napi::text(env, argv[0]);
	const int node = bindings(env).ui->elementId(id);

	return nodeValue(env, node);
}

napi_value elementFromPoint(napi_env env, napi_value, int argc, const napi_value* argv)
{
	if (argc < 2) return Napi::typeError(env, "elementFromPoint requires x and y");
	const auto x = Napi::numberValue(env, argv[0]);
	const auto y = Napi::numberValue(env, argv[1]);
	return nodeValue(env, bindings(env).ui->elementFromPoint(float(x), float(y)));
}

enum ScrollMetric { ScrollLeft, ScrollTop, ClientWidth, ClientHeight, ScrollWidth, ScrollHeight };

template<ScrollMetric metric>
napi_value scrollMetric(napi_env env, napi_value self)
{
	const auto* node = getNode(env, self);
	if (!node) return nullptr;
	auto& ui = *bindings(env).ui;
	if (!ui.hasLayout(*node)) return Napi::number(env, 0);
	ui.updateGeometry();
	const auto& scroll = node->scroll;
	const float values[] = {scroll.left, scroll.top, scroll.clientWidth, scroll.clientHeight, scroll.width, scroll.height};
	return Napi::number(env, metric <= ScrollTop ? values[metric] : std::round(values[metric]));
}

napi_value boundingRect(napi_env env, napi_value self, int, const napi_value*)
{
	const auto* node = getNode(env, self);
	if (!node) return nullptr;
	const auto rect = bindings(env).ui->boundingRect(*node);
	const double x = rect.x, y = rect.y, w = rect.w, h = rect.h;
	const std::pair<const char*, double> properties[] = {
		{"x", x}, {"y", y}, {"width", w}, {"height", h},
		{"left", x}, {"top", y}, {"right", x + w}, {"bottom", y + h}
	};
	auto result = Napi::object(env);
	for (const auto& [name, value] : properties)
		Napi::set(env, result, name, Napi::number(env, value));
	return result;
}

template<bool Release>
napi_value pointerCapture(napi_env env, napi_value self, int argc, const napi_value* argv)
{
	const auto* object = getObject(env, self);
	if (!object) return nullptr;
	if (!argc || Napi::type(env, argv[0]) != napi_number) return Napi::undefined(env);
	const auto pointerId = Napi::numberValue(env, argv[0]);
	if (pointerId != 1) return Napi::undefined(env);
	auto& ui = *bindings(env).ui;
	if constexpr (Release) ui.releasePointerCapture(object->node);
	else ui.setPointerCapture(object->node);
	return Napi::undefined(env);
}

napi_value focusNode(napi_env env, napi_value self, int, const napi_value*)
{
	const auto* object = getObject(env, self);
	if (!object) return nullptr;
	bindings(env).ui->focusNode(object->node);
	return Napi::undefined(env);
}

napi_value scrollNode(napi_env env, napi_value self, napi_value x, napi_value y, bool relative)
{
	auto* node = getNode(env, self);
	if (!node) return nullptr;
	double left = 0, top = 0;
	const bool hasLeft = Napi::type(env, x) != napi_undefined;
	const bool hasTop = Napi::type(env, y) != napi_undefined;
	if (hasLeft) left = Napi::numberValue(env, x);
	if (hasTop) top = Napi::numberValue(env, y);
	auto& ui = *bindings(env).ui;
	if (!ui.hasLayout(*node)) return Napi::undefined(env);
	ui.updateGeometry();
	const auto& scroll = node->scroll;
	if (!std::isfinite(left)) left = 0;
	if (!std::isfinite(top)) top = 0;
	ui.scrollTo(*node, hasLeft ? float(left) + (relative ? scroll.left : 0.f) : scroll.left,
		hasTop ? float(top) + (relative ? scroll.top : 0.f) : scroll.top);
	return Napi::undefined(env);
}

template<bool Relative>
napi_value scrollTo(napi_env env, napi_value self, int argc, const napi_value* argv)
{
	const auto x = argc ? argv[0] : Napi::undefined(env);
	if (Napi::type(env, x) != napi_object)
		return scrollNode(env, self, x, argc > 1 ? argv[1] : Napi::undefined(env), Relative);
	const auto left = Napi::get(env, x, "left");
	const auto top = Napi::get(env, x, "top");
	return scrollNode(env, self, left, top, Relative);
}

template<ScrollMetric metric>
napi_value setScrollMetric(napi_env env, napi_value self, napi_value value)
{
	if (metric == ScrollLeft) return scrollNode(env, self, value, Napi::undefined(env), false);
	return scrollNode(env, self, Napi::undefined(env), value, false);
}

template<auto Fn>
napi_value invoke(napi_env env, napi_callback_info info)
{
	return Napi::callback(env, [&] {
		bindings(env);
		const Napi::Args args(env, info);
		if constexpr (std::is_invocable_v<decltype(Fn), napi_env, napi_value, int, const napi_value*>)
			return Fn(env, args.self, static_cast<int>(args.values.size()), args.values.data());
		else if constexpr (std::is_invocable_v<decltype(Fn), napi_env, napi_value, napi_value>)
			return Fn(env, args.self, args.values.empty() ? Napi::undefined(env) : args.values[0]);
		else
			return Fn(env, args.self);
	});
}

template<auto Fn>
constexpr napi_property_descriptor method(const char* name)
{
	return {name, nullptr, invoke<Fn>, nullptr, nullptr, nullptr, napi_default_method, nullptr};
}

template<auto Get, auto Set = nullptr>
constexpr napi_property_descriptor property(const char* name)
{
	napi_callback setter = nullptr;
	if constexpr (Set != nullptr) setter = invoke<Set>;
	return {name, nullptr, nullptr, invoke<Get>, setter, nullptr, napi_configurable, nullptr};
}

bool dispatch(Bindings& state, int id, const char* event, const std::string& value)
{
	const auto env = state.env;
	const auto target = nodeValue(env, id);
	if (Napi::type(env, target) == napi_null) return false;
	const auto* node = getNode(env, target);
	while (node && node != state.ui->root.get()) node = node->parent;
	if (!node) return false;

	const auto global = Napi::global(env);
	const auto callback = Napi::get(env, global, "__vibeDispatch");
	if (Napi::type(env, callback) != napi_function) return false;
	const napi_value args[]{target, Napi::string(env, event), Napi::string(env, value)};
	return Napi::truthy(env, Napi::call(env, global, callback, std::size(args), args));
}

}

UiJs::UiJs(napi_env env, Ui& ui, ResolveViewport resolveViewport)
	: state_(std::make_unique<Bindings>(Bindings{env, &ui, resolveViewport}))
{
	activeBindings = state_.get();
}

UiJs::~UiJs()
{
	auto& state = *state_;
	state.ui->dispatch = {};
	for (auto& [id, object] : *state.nodes)
		object->node.reset();
	if (state.prototype) napi_delete_reference(state.env, state.prototype);
	if (state.linksKey) napi_delete_reference(state.env, state.linksKey);
	activeBindings = nullptr;
}

napi_value UiJs::bind()
{
	static const napi_property_descriptor nodeMethods[] = {
		property<tagName, nullptr>("tagName"),
		property<parentNode, nullptr>("parentNode"),
		property<childNodes, nullptr>("childNodes"),
		property<firstChild, nullptr>("firstChild"),
		property<nextSibling, nullptr>("nextSibling"),
		property<readString<StringProperty::Id>, writeString<StringProperty::Id>>("id"),
		property<readString<StringProperty::ClassName>, writeString<StringProperty::ClassName>>("className"),
		property<readString<StringProperty::Value>, writeString<StringProperty::Value>>("value"),
		property<textContent, setTextContent>("textContent"),
		property<scrollMetric<ScrollLeft>, setScrollMetric<ScrollLeft>>("scrollLeft"),
		property<scrollMetric<ScrollTop>, setScrollMetric<ScrollTop>>("scrollTop"),
		property<scrollMetric<ClientWidth>>("clientWidth"),
		property<scrollMetric<ClientHeight>>("clientHeight"),
		property<scrollMetric<ScrollWidth>>("scrollWidth"),
		property<scrollMetric<ScrollHeight>>("scrollHeight"),
		method<insertChild<true>>("appendChild"),
		method<insertChild<false>>("insertBefore"),
		method<removeChild>("removeChild"),
		method<setAttribute<false>>("setAttribute"),
		method<getAttribute>("getAttribute"),
		method<removeAttribute>("removeAttribute"),
		method<setAttribute<true>>("_setStyleProperty"),
		method<boundingRect>("getBoundingClientRect"),
		method<setViewport>("setViewport"),
		method<scrollTo<false>>("scrollTo"),
		method<scrollTo<false>>("scroll"),
		method<scrollTo<true>>("scrollBy"),
		method<focusNode>("focus"),
		method<pointerCapture<false>>("setPointerCapture"),
		method<pointerCapture<true>>("releasePointerCapture"),
	};
	static const napi_property_descriptor documentMethods[] = {
		method<createElement>("createElement"),
		method<createTextNode>("createTextNode"),
		method<getElementById>("getElementById"),
		method<elementFromPoint>("elementFromPoint"),
		method<query<false>>("querySelector"),
		method<query<true>>("querySelectorAll"),
		method<loadFont>("loadFont"),
		method<setStyleSheet>("setStyleSheet"),
	};
	auto& state = *state_;
	const auto env = state.env;
	const auto prototype = Napi::object(env);
	Napi::check(napi_define_properties(env, prototype, std::size(nodeMethods), nodeMethods));
	state.prototype = Napi::reference(env, prototype);
	napi_value key;
	Napi::check(napi_create_symbol(env, nullptr, &key));
	state.linksKey = Napi::reference(env, key);
	const auto api = Napi::object(env);
	Napi::check(napi_define_properties(env, api, std::size(documentMethods), documentMethods));
	Napi::set(env, api, "root", wrap(env, state.ui->root));
	state.ui->dispatch = [&state](int id, const char* event, const std::string& value) {
		return dispatch(state, id, event, value);
	};
	return api;
}

}
