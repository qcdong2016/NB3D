#include "UiJs.h"
#include "Embed.h"
#include "UiJs.embed.h"
#include "TextField.h"
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <fstream>
#include <sstream>
#include <unordered_map>

EMBED(kVibeDomJs, "vibe-dom.js")

namespace VibeUI {
namespace {

using Handle = std::shared_ptr<Node>;
using NodeRegistry = std::unordered_map<int, JSValue>;

struct Bindings {
	Ui* ui;
	JSClassID nodeClass{};
	std::shared_ptr<NodeRegistry> nodes = std::make_shared<NodeRegistry>();
};

struct NodeObject {
	Handle node;
	std::shared_ptr<NodeRegistry> registry;
	// These references keep the native tree visible to QuickJS's cycle collector.
	// Node::parent and Node::children still determine navigation and child order.
	JSValue parentRef{JS_NULL};
	std::vector<JSValue> childRefs;
};

Bindings& bindings(JSContext* ctx)
{
	return *static_cast<Bindings*>(JS_GetContextOpaque(ctx));
}

void finalize(JSRuntime* rt, JSValue val)
{
	auto* object = static_cast<NodeObject*>(JS_GetOpaque(val, JS_GetClassID(val)));
	if (!object) return;
	object->registry->erase(object->node->id);
	JS_FreeValueRT(rt, object->parentRef);
	for (auto child : object->childRefs) JS_FreeValueRT(rt, child);
	delete object;
}

void markNode(JSRuntime* rt, JSValueConst val, JS_MarkFunc* mark)
{
	const auto* object = static_cast<NodeObject*>(JS_GetOpaque(val, JS_GetClassID(val)));
	if (!object) return;
	JS_MarkValue(rt, object->parentRef, mark);
	for (auto child : object->childRefs) JS_MarkValue(rt, child, mark);
}

JSValue nodeValue(JSContext* ctx, int id)
{
	const auto& nodes = *bindings(ctx).nodes;
	const auto found = nodes.find(id);
	return found == nodes.end() ? JS_NULL : JS_DupValue(ctx, found->second);
}

JSValue wrap(JSContext* ctx, const Handle& node)
{
	auto& state = bindings(ctx);
	JSValue result = JS_NewObjectClass(ctx, state.nodeClass);
	if (!JS_IsException(result))
	{
		JS_SetOpaque(result, new NodeObject{node, state.nodes});
		state.nodes->emplace(node->id, result);
	}
	return result;
}

NodeObject* getObject(JSContext* ctx, JSValueConst val)
{
	return static_cast<NodeObject*>(JS_GetOpaque2(ctx, val, bindings(ctx).nodeClass));
}

Node* getNode(JSContext* ctx, JSValueConst val)
{
	const auto* object = getObject(ctx, val);
	return object ? object->node.get() : nullptr;
}

JSValue stringValue(JSContext* ctx, std::string_view value)
{
	return JS_NewStringLen(ctx, value.empty() ? "" : value.data(), value.size());
}

JSValue createElement(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv)
{
	size_t length;
	const char* name = JS_ToCStringLen(ctx, &length, argc ? argv[0] : JS_UNDEFINED);
	if (!name) return JS_EXCEPTION;
	std::string tag(name, length);
	JS_FreeCString(ctx, name);
	for (auto& ch : tag)
		if (ch >= 'A' && ch <= 'Z') ch += 'a' - 'A';
	auto kind = Kind::Box;
	if (tag == "#text") kind = Kind::Text;
	if (tag == "button") kind = Kind::Button;
	if (tag == "input") kind = Kind::Input;
	return wrap(ctx, bindings(ctx).ui->create(kind, tag));
}

JSValue createTextNode(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv)
{
	size_t length;
	const char* value = JS_ToCStringLen(ctx, &length, argc ? argv[0] : JS_UNDEFINED);
	if (!value) return JS_EXCEPTION;
	auto node = bindings(ctx).ui->create(Kind::Text, "#text");
	node->set("text", {value, length});
	JS_FreeCString(ctx, value);
	return wrap(ctx, node);
}

void unlinkRefs(JSContext* ctx, NodeObject& child, JSValueConst ref)
{
	if (JS_IsNull(child.parentRef)) return;
	auto& children = getObject(ctx, child.parentRef)->childRefs;
	const auto it = std::find_if(children.begin(), children.end(), [ref](JSValue candidate) {
		return JS_VALUE_GET_PTR(candidate) == JS_VALUE_GET_PTR(ref);
	});
	if (it != children.end())
	{
		JS_FreeValue(ctx, *it);
		*it = children.back();
		children.pop_back();
	}
	JS_FreeValue(ctx, child.parentRef);
	child.parentRef = JS_NULL;
}

template<bool Append>
JSValue insertChild(JSContext* ctx, JSValueConst self, int argc, JSValueConst* argv)
{
	if (!argc) return JS_ThrowTypeError(ctx, "a child node is required");
	auto* parent = getObject(ctx, self);
	if (!parent) return JS_EXCEPTION;
	auto* child = getObject(ctx, argv[0]);
	if (!child) return JS_EXCEPTION;
	Handle before;
	if (!Append && argc > 1 && !JS_IsUndefined(argv[1]) && !JS_IsNull(argv[1]))
	{
		const auto* anchor = getObject(ctx, argv[1]);
		if (!anchor) return JS_EXCEPTION;
		if (anchor == child) return JS_DupValue(ctx, argv[0]);
		before = anchor->node;
		if (before->parent != parent->node.get())
			return JS_ThrowTypeError(ctx, "anchor is not a child of parent");
	}
	if (parent->node->kind == Kind::Text || parent->node->kind == Kind::Input)
		return JS_ThrowTypeError(ctx, "this element cannot have children");
	for (auto* ancestor = parent->node.get(); ancestor; ancestor = ancestor->parent)
		if (ancestor == child->node.get()) return JS_ThrowTypeError(ctx, "cannot insert an ancestor");

	const bool moved = child->node->parent != parent->node.get();
	parent->node->insert(child->node, before);
	if (moved)
	{
		unlinkRefs(ctx, *child, argv[0]);
		child->parentRef = JS_DupValue(ctx, self);
		parent->childRefs.push_back(JS_DupValue(ctx, argv[0]));
	}
	return JS_DupValue(ctx, argv[0]);
}

void detachChild(JSContext* ctx, Node& parent, Handle child)
{
	const auto ref = nodeValue(ctx, child->id);
	parent.remove(child);
	if (!JS_IsNull(ref)) unlinkRefs(ctx, *getObject(ctx, ref), ref);
	JS_FreeValue(ctx, ref);
}

JSValue removeChild(JSContext* ctx, JSValueConst self, int argc, JSValueConst* argv)
{
	if (!argc) return JS_ThrowTypeError(ctx, "a child node is required");
	auto* parent = getNode(ctx, self);
	if (!parent) return JS_EXCEPTION;
	const auto* child = getObject(ctx, argv[0]);
	if (!child) return JS_EXCEPTION;
	if (child->node->parent != parent) return JS_ThrowTypeError(ctx, "element is not a child");
	detachChild(ctx, *parent, child->node);
	return JS_DupValue(ctx, argv[0]);
}

JSValue parentNode(JSContext* ctx, JSValueConst self)
{
	const auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	return node->parent ? nodeValue(ctx, node->parent->id) : JS_NULL;
}

JSValue childNodes(JSContext* ctx, JSValueConst self)
{
	const auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	auto result = JS_NewArray(ctx);
	if (JS_IsException(result)) return result;
	for (uint32_t i = 0; i < node->children.size(); ++i)
		if (JS_SetPropertyUint32(ctx, result, i, nodeValue(ctx, node->children[i]->id)) < 0)
		{
			JS_FreeValue(ctx, result);
			return JS_EXCEPTION;
		}
	return result;
}

JSValue firstChild(JSContext* ctx, JSValueConst self)
{
	const auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	return node->children.empty() ? JS_NULL : nodeValue(ctx, node->children.front()->id);
}

JSValue nextSibling(JSContext* ctx, JSValueConst self)
{
	const auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	if (!node->parent) return JS_NULL;
	const auto& siblings = node->parent->children;
	const auto it = std::find_if(siblings.begin(), siblings.end(), [node](const Handle& child) {
		return child.get() == node;
	});
	return it == siblings.end() || it + 1 == siblings.end() ? JS_NULL : nodeValue(ctx, (*(it + 1))->id);
}

JSValue tagName(JSContext* ctx, JSValueConst self)
{
	const auto* node = getNode(ctx, self);
	return node ? stringValue(ctx, node->tag) : JS_EXCEPTION;
}

JSValue getAttribute(JSContext* ctx, JSValueConst self, int argc, JSValueConst* argv)
{
	const auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	size_t length;
	const char* name = JS_ToCStringLen(ctx, &length, argc ? argv[0] : JS_UNDEFINED);
	if (!name) return JS_EXCEPTION;
	const auto* value = node->attribute({name, length});
	JS_FreeCString(ctx, name);
	return value ? stringValue(ctx, *value) : JS_NULL;
}

template<bool InlineProperty>
JSValue setAttribute(JSContext* ctx, JSValueConst self, int argc, JSValueConst* argv)
{
	auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	size_t nameLength, valueLength;
	const char* name = JS_ToCStringLen(ctx, &nameLength, argc ? argv[0] : JS_UNDEFINED);
	if (!name) return JS_EXCEPTION;
	const char* value = JS_ToCStringLen(ctx, &valueLength, argc > 1 ? argv[1] : JS_UNDEFINED);
	if (value)
	{
		if constexpr (InlineProperty) node->setStyleProperty({name, nameLength}, {value, valueLength});
		else node->setAttribute({name, nameLength}, {value, valueLength});
		JS_FreeCString(ctx, value);
	}
	JS_FreeCString(ctx, name);
	return value ? JS_UNDEFINED : JS_EXCEPTION;
}

JSValue removeAttribute(JSContext* ctx, JSValueConst self, int argc, JSValueConst* argv)
{
	auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	size_t length;
	const char* name = JS_ToCStringLen(ctx, &length, argc ? argv[0] : JS_UNDEFINED);
	if (!name) return JS_EXCEPTION;
	node->removeAttribute({name, length});
	JS_FreeCString(ctx, name);
	return JS_UNDEFINED;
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
JSValue readString(JSContext* ctx, JSValueConst self)
{
	const auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	if constexpr (Property == StringProperty::Value)
		if (node->input) return stringValue(ctx, node->input->value());
	const auto* value = node->attribute(attributeName<Property>());
	return stringValue(ctx, value ? std::string_view(*value) : std::string_view{});
}

template<StringProperty Property>
JSValue writeString(JSContext* ctx, JSValueConst self, JSValueConst input)
{
	auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	size_t length;
	const char* value = JS_ToCStringLen(ctx, &length, input);
	if (!value) return JS_EXCEPTION;
	const auto name = attributeName<Property>();
	if (Property == StringProperty::Value && node->input) node->set(name, {value, length});
	else node->setAttribute(name, {value, length});
	JS_FreeCString(ctx, value);
	return JS_UNDEFINED;
}

void collectText(const Node& node, std::string& result)
{
	if (node.kind == Kind::Text) result += node.text;
	else for (const auto& child : node.children) collectText(*child, result);
}

JSValue textContent(JSContext* ctx, JSValueConst self)
{
	const auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	if (node->kind == Kind::Text) return stringValue(ctx, node->text);
	std::string result;
	collectText(*node, result);
	return stringValue(ctx, result);
}

JSValue setTextContent(JSContext* ctx, JSValueConst self, JSValueConst input)
{
	auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	size_t length;
	const char* value = JS_ToCStringLen(ctx, &length, input);
	if (!value) return JS_EXCEPTION;
	if (node->kind == Kind::Text)
	{
		if (node->text != std::string_view(value, length)) node->set("text", {value, length});
		JS_FreeCString(ctx, value);
		return JS_UNDEFINED;
	}
	while (!node->children.empty()) detachChild(ctx, *node, node->children.front());
	if (!length || node->kind == Kind::Input)
	{
		JS_FreeCString(ctx, value);
		return length ? JS_ThrowTypeError(ctx, "this element cannot have children") : JS_UNDEFINED;
	}
	auto text = bindings(ctx).ui->create(Kind::Text, "#text");
	text->set("text", {value, length});
	JS_FreeCString(ctx, value);
	auto child = wrap(ctx, text);
	if (JS_IsException(child)) return child;
	auto result = insertChild<true>(ctx, self, 1, &child);
	JS_FreeValue(ctx, child);
	if (JS_IsException(result)) return result;
	JS_FreeValue(ctx, result);
	return JS_UNDEFINED;
}

JSValue loadFont(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv)
{
	if (argc < 2) return JS_ThrowTypeError(ctx, "loadFont requires a family and a path");
	const char* family = JS_ToCString(ctx, argv[0]);
	if (!family) return JS_EXCEPTION;
	const char* path = JS_ToCString(ctx, argv[1]);
	const bool loaded = path && bindings(ctx).ui->loadFont(family, path);
	if (path) JS_FreeCString(ctx, path);
	JS_FreeCString(ctx, family);
	return path ? JS_NewBool(ctx, loaded) : JS_EXCEPTION;
}

JSValue setStyleSheet(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv)
{
	if (!argc) return JS_ThrowTypeError(ctx, "setStyleSheet requires CSS source");
	size_t length;
	const char* source = JS_ToCStringLen(ctx, &length, argv[0]);
	if (!source) return JS_EXCEPTION;
	std::string error;
	const bool result = bindings(ctx).ui->setStyleSheet(std::string_view(source, length), error);
	JS_FreeCString(ctx, source);
	return result ? JS_UNDEFINED : JS_ThrowSyntaxError(ctx, "%s", error.c_str());
}

template<bool All>
JSValue query(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv)
{
	if (!argc) return JS_ThrowTypeError(ctx, "query requires a selector");
	size_t length;
	const char* selector = JS_ToCStringLen(ctx, &length, argv[0]);
	if (!selector) return JS_EXCEPTION;
	std::string error;
	const auto matches = bindings(ctx).ui->query({selector, length}, All, error);
	JS_FreeCString(ctx, selector);
	if (!error.empty()) return JS_ThrowSyntaxError(ctx, "%s", error.c_str());
	if constexpr (!All) return matches.empty() ? JS_NULL : nodeValue(ctx, matches.front());

	auto result = JS_NewArray(ctx);
	if (JS_IsException(result)) return result;
	for (uint32_t i = 0; i < matches.size(); ++i)
		if (JS_SetPropertyUint32(ctx, result, i, nodeValue(ctx, matches[i])) < 0)
		{
			JS_FreeValue(ctx, result);
			return JS_EXCEPTION;
		}
	return result;
}

JSValue getElementById(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv)
{
	if (!argc) return JS_ThrowTypeError(ctx, "getElementById requires an id");
	size_t length;
	const char* id = JS_ToCStringLen(ctx, &length, argv[0]);
	if (!id) return JS_EXCEPTION;
	const int node = bindings(ctx).ui->elementId({id, length});
	JS_FreeCString(ctx, id);
	return nodeValue(ctx, node);
}

enum ScrollMetric { ScrollLeft, ScrollTop, ClientWidth, ClientHeight, ScrollWidth, ScrollHeight };

JSValue scrollMetric(JSContext* ctx, JSValueConst self, int metric)
{
	const auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	auto& ui = *bindings(ctx).ui;
	if (!ui.hasLayout(*node)) return JS_NewInt32(ctx, 0);
	ui.updateGeometry();
	const auto& scroll = node->scroll;
	const float values[] = {scroll.left, scroll.top, scroll.clientWidth, scroll.clientHeight, scroll.width, scroll.height};
	return JS_NewFloat64(ctx, metric <= ScrollTop ? values[metric] : std::round(values[metric]));
}

JSValue boundingRect(JSContext* ctx, JSValueConst self, int, JSValueConst*)
{
	const auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	const auto rect = bindings(ctx).ui->boundingRect(*node);
	const double x = rect.x, y = rect.y, w = rect.w, h = rect.h;
	const std::pair<const char*, double> properties[] = {
		{"x", x}, {"y", y}, {"width", w}, {"height", h},
		{"left", x}, {"top", y}, {"right", x + w}, {"bottom", y + h}
	};
	auto result = JS_NewObject(ctx);
	if (JS_IsException(result)) return result;
	for (const auto& [name, value] : properties)
		if (JS_SetPropertyStr(ctx, result, name, JS_NewFloat64(ctx, value)) < 0)
		{
			JS_FreeValue(ctx, result);
			return JS_EXCEPTION;
		}
	return result;
}

template<bool Release>
JSValue pointerCapture(JSContext* ctx, JSValueConst self, int argc, JSValueConst* argv)
{
	const auto* object = getObject(ctx, self);
	if (!object) return JS_EXCEPTION;
	double pointerId;
	if (!argc || !JS_IsNumber(argv[0])) return JS_UNDEFINED;
	if (JS_ToFloat64(ctx, &pointerId, argv[0]) < 0) return JS_EXCEPTION;
	if (pointerId != 1) return JS_UNDEFINED;
	auto& ui = *bindings(ctx).ui;
	if constexpr (Release) ui.releasePointerCapture(object->node);
	else ui.setPointerCapture(object->node);
	return JS_UNDEFINED;
}

JSValue focusNode(JSContext* ctx, JSValueConst self, int, JSValueConst*)
{
	const auto* object = getObject(ctx, self);
	if (!object) return JS_EXCEPTION;
	bindings(ctx).ui->focusNode(object->node);
	return JS_UNDEFINED;
}

JSValue scrollNode(JSContext* ctx, JSValueConst self, JSValueConst x, JSValueConst y, bool relative)
{
	auto* node = getNode(ctx, self);
	if (!node) return JS_EXCEPTION;
	double left = 0, top = 0;
	const bool hasLeft = !JS_IsUndefined(x);
	const bool hasTop = !JS_IsUndefined(y);
	if ((hasLeft && JS_ToFloat64(ctx, &left, x) < 0) || (hasTop && JS_ToFloat64(ctx, &top, y) < 0))
		return JS_EXCEPTION;
	auto& ui = *bindings(ctx).ui;
	if (!ui.hasLayout(*node)) return JS_UNDEFINED;
	ui.updateGeometry();
	const auto& scroll = node->scroll;
	if (!std::isfinite(left)) left = 0;
	if (!std::isfinite(top)) top = 0;
	ui.scrollTo(*node, hasLeft ? float(left) + (relative ? scroll.left : 0.f) : scroll.left,
		hasTop ? float(top) + (relative ? scroll.top : 0.f) : scroll.top);
	return JS_UNDEFINED;
}

template<bool Relative>
JSValue scrollTo(JSContext* ctx, JSValueConst self, int argc, JSValueConst* argv)
{
	const auto x = argc ? argv[0] : JS_UNDEFINED;
	if (!JS_IsObject(x) || JS_IsFunction(ctx, x))
		return scrollNode(ctx, self, x, argc > 1 ? argv[1] : JS_UNDEFINED, Relative);
	const auto left = JS_GetPropertyStr(ctx, x, "left");
	if (JS_IsException(left)) return left;
	const auto top = JS_GetPropertyStr(ctx, x, "top");
	const auto result = JS_IsException(top) ? JS_EXCEPTION : scrollNode(ctx, self, left, top, Relative);
	JS_FreeValue(ctx, top);
	JS_FreeValue(ctx, left);
	return result;
}

JSValue setScrollMetric(JSContext* ctx, JSValueConst self, JSValueConst value, int metric)
{
	if (metric == ScrollLeft) return scrollNode(ctx, self, value, JS_UNDEFINED, false);
	return scrollNode(ctx, self, JS_UNDEFINED, value, false);
}

}

void UiJs::bind()
{
	JS_SetMaxStackSize(runtime_, 2 * 1024 * 1024);
	auto* state = new Bindings{&ui_};
	state_ = state;
	JS_SetContextOpaque(context_, state);
	JS_NewClassID(runtime_, &state->nodeClass);
	JSClassDef definition{};
	definition.class_name = "VibeNativeNode";
	definition.finalizer = finalize;
	definition.gc_mark = markNode;
	if (JS_NewClass(runtime_, state->nodeClass, &definition) < 0) return;

	static const JSCFunctionListEntry nodeMethods[] = {
		JS_CGETSET_DEF("tagName", tagName, nullptr),
		JS_CGETSET_DEF("parentNode", parentNode, nullptr),
		JS_CGETSET_DEF("childNodes", childNodes, nullptr),
		JS_CGETSET_DEF("firstChild", firstChild, nullptr),
		JS_CGETSET_DEF("nextSibling", nextSibling, nullptr),
		JS_CGETSET_DEF("id", readString<StringProperty::Id>, writeString<StringProperty::Id>),
		JS_CGETSET_DEF("className", readString<StringProperty::ClassName>, writeString<StringProperty::ClassName>),
		JS_CGETSET_DEF("value", readString<StringProperty::Value>, writeString<StringProperty::Value>),
		JS_CGETSET_DEF("textContent", textContent, setTextContent),
		JS_CGETSET_MAGIC_DEF("scrollLeft", scrollMetric, setScrollMetric, ScrollLeft),
		JS_CGETSET_MAGIC_DEF("scrollTop", scrollMetric, setScrollMetric, ScrollTop),
		JS_CGETSET_MAGIC_DEF("clientWidth", scrollMetric, nullptr, ClientWidth),
		JS_CGETSET_MAGIC_DEF("clientHeight", scrollMetric, nullptr, ClientHeight),
		JS_CGETSET_MAGIC_DEF("scrollWidth", scrollMetric, nullptr, ScrollWidth),
		JS_CGETSET_MAGIC_DEF("scrollHeight", scrollMetric, nullptr, ScrollHeight),
		JS_CFUNC_DEF("appendChild", 1, insertChild<true>),
		JS_CFUNC_DEF("insertBefore", 2, insertChild<false>),
		JS_CFUNC_DEF("removeChild", 1, removeChild),
		JS_CFUNC_DEF("setAttribute", 2, setAttribute<false>),
		JS_CFUNC_DEF("getAttribute", 1, getAttribute),
		JS_CFUNC_DEF("removeAttribute", 1, removeAttribute),
		JS_CFUNC_DEF("_setStyleProperty", 2, setAttribute<true>),
		JS_CFUNC_DEF("getBoundingClientRect", 0, boundingRect),
		JS_CFUNC_DEF("scrollTo", 2, scrollTo<false>),
		JS_CFUNC_DEF("scroll", 2, scrollTo<false>),
		JS_CFUNC_DEF("scrollBy", 2, scrollTo<true>),
		JS_CFUNC_DEF("focus", 0, focusNode),
		JS_CFUNC_DEF("setPointerCapture", 1, pointerCapture<false>),
		JS_CFUNC_DEF("releasePointerCapture", 1, pointerCapture<true>),
	};
	static const JSCFunctionListEntry documentMethods[] = {
		JS_CFUNC_DEF("createElement", 1, createElement),
		JS_CFUNC_DEF("createTextNode", 1, createTextNode),
		JS_CFUNC_DEF("getElementById", 1, getElementById),
		JS_CFUNC_DEF("querySelector", 1, query<false>),
		JS_CFUNC_DEF("querySelectorAll", 1, query<true>),
		JS_CFUNC_DEF("loadFont", 2, loadFont),
		JS_CFUNC_DEF("setStyleSheet", 1, setStyleSheet),
	};
	auto prototype = JS_NewObject(context_);
	if (JS_SetPropertyFunctionList(context_, prototype, nodeMethods, std::size(nodeMethods)) < 0)
	{
		JS_FreeValue(context_, prototype);
		return;
	}
	JS_SetClassProto(context_, state->nodeClass, prototype);
	auto global = JS_GetGlobalObject(context_);
	auto api = JS_NewObject(context_);
	if (JS_SetPropertyFunctionList(context_, api, documentMethods, std::size(documentMethods)) < 0)
	{
		JS_FreeValue(context_, api);
		JS_FreeValue(context_, global);
		return;
	}
	JS_SetPropertyStr(context_, api, "root", wrap(context_, ui_.root));
	JS_SetPropertyStr(context_, global, "__vibeNative", api);
	JS_FreeValue(context_, global);
	ui_.dispatch = [this](int id, const char* event, const std::string& value) {
		return dispatch(id, event, value);
	};
	healthy_ = true;
	evaluate(std::string_view(kVibeDomJs.data, kVibeDomJs.size), kVibeDomJs.name);
}

UiJs::UiJs(Ui& ui) : ui_(ui)
{
	runtime_ = JS_NewRuntime();
	if (!runtime_) return;
	context_ = JS_NewContext(runtime_);
	if (!context_) return;
	bind();
}

UiJs::UiJs(Ui& ui, JSRuntime* runtime, JSContext* context) : ui_(ui), own_(false)
{
	runtime_ = runtime;
	context_ = context;
	if (!runtime_ || !context_) return;
	bind();
}

UiJs::~UiJs()
{
	ui_.dispatch = {};
	if (own_ && context_) JS_FreeContext(context_);
	delete static_cast<Bindings*>(state_);
	state_ = nullptr;
	context_ = nullptr;
	if (own_ && runtime_) JS_FreeRuntime(runtime_);
	runtime_ = nullptr;
}

void UiJs::reportException(bool fatal)
{
	auto exception = JS_GetException(context_);
	auto stack = JS_GetPropertyStr(context_, exception, "stack");
	const char* message = JS_ToCString(context_, exception);
	const char* trace = JS_IsString(stack) ? JS_ToCString(context_, stack) : nullptr;
	std::fprintf(stderr, "Vibe UI JS: %s\n%s\n", message ? message : "exception", trace ? trace : "");
	if (trace) JS_FreeCString(context_, trace);
	if (message) JS_FreeCString(context_, message);
	JS_FreeValue(context_, stack);
	JS_FreeValue(context_, exception);
	if (fatal) healthy_ = false;
}

bool UiJs::evaluate(std::string_view code, const char* name)
{
	if (!healthy_) return false;
	auto result = JS_Eval(context_, code.data(), code.size(), name, JS_EVAL_TYPE_GLOBAL);
	if (JS_IsException(result)) reportException();
	JS_FreeValue(context_, result);
	return runJobs();
}

bool UiJs::load(const char* path)
{
	std::ifstream file(path, std::ios::binary);
	if (!file)
	{
		std::fprintf(stderr, "Vibe UI: cannot open %s\n", path);
		return false;
	}
	std::ostringstream buffer;
	buffer << file.rdbuf();
	return evaluate(buffer.str(), path);
}

bool UiJs::runJobs()
{
	if (!healthy_) return false;
	ui_.dispatchScrollEvents();
	if (!healthy_) return false;
	JSContext* context = nullptr;
	int status;
	do { status = JS_ExecutePendingJob(runtime_, &context); } while (status > 0);
	if (status < 0) reportException();
	return healthy_;
}

bool UiJs::dispatch(int id, const char* event, const std::string& value)
{
	if (!healthy_) return false;
	auto target = nodeValue(context_, id);
	if (JS_IsNull(target)) return false;
	const auto* node = getNode(context_, target);
	while (node && node != ui_.root.get()) node = node->parent;
	if (!node)
	{
		JS_FreeValue(context_, target);
		return false;
	}
	bool prevented = false;
	auto global = JS_GetGlobalObject(context_);
	auto callback = JS_GetPropertyStr(context_, global, "__vibeDispatch");
	if (JS_IsFunction(context_, callback))
	{
		JSValue argv[] = {target, JS_NewString(context_, event),
			JS_NewStringLen(context_, value.data(), value.size())};
		auto result = JS_Call(context_, callback, JS_UNDEFINED, 3, argv);
		if (JS_IsException(result)) reportException(false);
		else prevented = JS_ToBool(context_, result) > 0;
		JS_FreeValue(context_, result);
		JS_FreeValue(context_, argv[1]);
		JS_FreeValue(context_, argv[2]);
	}
	JS_FreeValue(context_, target);
	JS_FreeValue(context_, callback);
	JS_FreeValue(context_, global);
	return prevented;
}

void UiJs::notify(const char* name, const char* value)
{
	if (!healthy_) return;
	auto global = JS_GetGlobalObject(context_);
	auto callback = JS_GetPropertyStr(context_, global, name);
	if (JS_IsFunction(context_, callback))
	{
		auto argument = JS_NewString(context_, value);
		auto result = JS_Call(context_, callback, JS_UNDEFINED, 1, &argument);
		if (JS_IsException(result)) reportException();
		JS_FreeValue(context_, result);
		JS_FreeValue(context_, argument);
	}
	JS_FreeValue(context_, callback);
	JS_FreeValue(context_, global);
}

}
