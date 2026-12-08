#include "QjsVM.h"
#include "bind/bind.h"
#include <quickjs.h>
#include <tracy/Tracy.hpp>
#include <cstdio>
#include <fstream>
#include <limits>
#include <sstream>
#include <unordered_map>
#include <vector>

static std::unordered_map<void*, const char*> g_bindName;

static void remember(void* fn, const char* name)
{
	if (fn && name)
		g_bindName[fn] = name;
}

static JSClassID g_bindIds[32];
static bool g_ids = false;

class QjsVM : public ScriptVM
{
public:
	JSRuntime* rt = nullptr;
	JSContext* ctx = nullptr;
	struct Frame
	{
		int argc = 0;
		JSValueConst* argv = nullptr;
		JSValueConst self = JS_UNDEFINED;
		JSValue result = JS_UNDEFINED;
		bool has = false;
	} frame;

	Box* boxOf(JSValueConst v);
	JSValue makeBox(void* ptr, bool owned, const std::type_info& type);
	void dump(JSValue ex);
	void bind();

	int argCount() override { return frame.argc; }
	int argInt(int i) override;
	double argNum(int i) override;
	bool argBool(int i) override;
	std::string argStr(int i) override;
	std::string argDump(int i) override;
	Box* argBox(int i) override;
	bool argIsFunc(int i) override;
	ArgKind argKind(int i) override;
	void* pinFunc(int i) override;
	void unpinFunc(void* fn) override;
	int argType(int i) override;
	int argLen(int i) override;
	int argAtInt(int i, int index) override;
	double argAtNum(int i, int index) override;
	std::string argAtFieldStr(int i, int index, const char* field) override;
	int argAtFieldInt(int i, int index, const char* field) override;
	void retNil() override;
	void retBool(bool v) override;
	void retInt(int v) override;
	void retNum(double v) override;
	void retStr(std::string_view v) override;
	void retBox(void* ptr, bool owned, const std::type_info& type) override;
	void retNums(const double* v, int n) override;
	void retStrs(const std::string* v, int n) override;
	void retPair(const char* a, int av, const char* b, int bv) override;
	bool callEmit(const char* name, const EmitArg* args, int n, bool* outBool, std::string* outStr) override;

	void dropResult()
	{
		if (frame.has && !JS_IsUndefined(frame.result))
			JS_FreeValue(ctx, frame.result);
		frame.result = JS_UNDEFINED;
		frame.has = false;
	}
	void setResult(JSValue v)
	{
		dropResult();
		frame.result = v;
		frame.has = true;
	}
};

static QjsVM* g_qjs = nullptr;

static void initIds(JSRuntime* rt)
{
	if (g_ids)
		return;
	static_assert(kBindClassCount <= 32);
	for (int i = 0; i < kBindClassCount; ++i)
		JS_NewClassID(rt, &g_bindIds[i]);
	g_ids = true;
}

static void finBind(JSRuntime*, JSValue val)
{
	for (int i = 0; i < kBindClassCount; ++i)
	{
		if (void* p = JS_GetOpaque(val, g_bindIds[i]))
		{
			freeBox(static_cast<Box*>(p));
			return;
		}
	}
}

Box* QjsVM::boxOf(JSValueConst v)
{
	if (JS_IsUndefined(v) || JS_IsNull(v) || !JS_IsObject(v))
		return nullptr;
	for (int i = 0; i < kBindClassCount; ++i)
	{
		if (void* p = JS_GetOpaque(v, g_bindIds[i]))
			return static_cast<Box*>(p);
	}
	return nullptr;
}

JSValue QjsVM::makeBox(void* ptr, bool owned, const std::type_info& type)
{
	JSClassID id = g_bindIds[0];
	{
		for (int i = 0; i < kBindClassCount; ++i)
		{
			if (kBindClasses[i].type == type)
			{
				id = g_bindIds[i];
				break;
			}
		}
	}
	(void)owned;
	Box* box = bindWrap(ptr, type);
	JSValue o = JS_NewObjectClass(ctx, id);
	if (JS_IsException(o))
	{
		freeBox(box);
		return JS_EXCEPTION;
	}
	JS_SetOpaque(o, box);
	return o;
}

void QjsVM::dump(JSValue ex)
{
	JSValue st = JS_GetPropertyStr(ctx, ex, "stack");
	const char* s = nullptr;
	if (!JS_IsUndefined(st) && !JS_IsException(st))
		s = JS_ToCString(ctx, st);
	JS_FreeValue(ctx, st);
	if (!s)
		s = JS_ToCString(ctx, ex);
	if (s)
	{
		std::fprintf(stderr, "%s\n", s);
		JS_FreeCString(ctx, s);
	}
}

static void clearEx(JSContext* ctx)
{
	if (JS_HasException(ctx))
	{
		JSValue ex = JS_GetException(ctx);
		JS_FreeValue(ctx, ex);
	}
}

int QjsVM::argInt(int i)
{
	if (i < 0 || i >= frame.argc)
		return 0;
	int32_t v = 0;
	if (JS_ToInt32(ctx, &v, frame.argv[i]) < 0)
	{
		clearEx(ctx);
		return 0;
	}
	return v;
}

double QjsVM::argNum(int i)
{
	if (i < 0 || i >= frame.argc)
		return 0;
	double v = 0;
	if (JS_ToFloat64(ctx, &v, frame.argv[i]) < 0)
	{
		clearEx(ctx);
		return 0;
	}
	return v;
}

bool QjsVM::argBool(int i)
{
	if (i < 0 || i >= frame.argc)
		return false;
	int v = JS_ToBool(ctx, frame.argv[i]);
	if (v < 0)
	{
		clearEx(ctx);
		return false;
	}
	return v != 0;
}

std::string QjsVM::argStr(int i)
{
	return argDump(i);
}

std::string QjsVM::argDump(int i)
{
	if (i < 0 || i >= frame.argc)
		return {};
	const char* s = JS_ToCString(ctx, frame.argv[i]);
	if (!s)
	{
		clearEx(ctx);
		return {};
	}
	std::string o = s;
	JS_FreeCString(ctx, s);
	return o;
}

Box* QjsVM::argBox(int i)
{
	if (i < 0 || i >= frame.argc)
		return nullptr;
	return boxOf(frame.argv[i]);
}

bool QjsVM::argIsFunc(int i)
{
	if (i < 0 || i >= frame.argc)
		return false;
	return JS_IsFunction(ctx, frame.argv[i]) != 0;
}

ArgKind QjsVM::argKind(int i)
{
	if (i < 0 || i >= frame.argc)
		return ArgKind::None;
	JSValueConst v = frame.argv[i];
	if (JS_IsUndefined(v) || JS_IsNull(v))
		return ArgKind::Nil;
	if (JS_IsBool(v))
		return ArgKind::Bool;
	if (JS_IsNumber(v))
		return ArgKind::Num;
	if (JS_IsString(v))
		return ArgKind::Str;
	if (JS_IsFunction(ctx, v))
		return ArgKind::Func;
	if (JS_IsArray(v))
		return ArgKind::Arr;
	if (JS_IsObject(v))
		return ArgKind::Box;
	return ArgKind::None;
}

void* QjsVM::pinFunc(int i)
{
	if (!argIsFunc(i))
		return nullptr;
	return new JSValue(JS_DupValue(ctx, frame.argv[i]));
}

void QjsVM::unpinFunc(void* fn)
{
	if (!fn || !ctx)
		return;
	auto* v = static_cast<JSValue*>(fn);
	JS_FreeValue(ctx, *v);
	delete v;
}

int QjsVM::argType(int i)
{
	if (i < 0 || i >= frame.argc || !JS_IsFunction(ctx, frame.argv[i]))
		return -1;
	JSValue n = JS_GetPropertyStr(ctx, frame.argv[i], "bindClass");
	int32_t cls = -1;
	if (JS_IsNumber(n))
		JS_ToInt32(ctx, &cls, n);
	JS_FreeValue(ctx, n);
	return cls;
}

static JSValue at(JSContext* ctx, JSValueConst arr, int index)
{
	return JS_GetPropertyUint32(ctx, arr, static_cast<uint32_t>(index));
}

int QjsVM::argLen(int i)
{
	if (i < 0 || i >= frame.argc)
		return -1;
	if (!JS_IsArray(frame.argv[i]))
		return -1;
	JSValue l = JS_GetPropertyStr(ctx, frame.argv[i], "length");
	int32_t n = 0;
	if (JS_ToInt32(ctx, &n, l) < 0)
	{
		clearEx(ctx);
		n = 0;
	}
	JS_FreeValue(ctx, l);
	return n;
}

int QjsVM::argAtInt(int i, int index)
{
	if (i < 0 || i >= frame.argc)
		return 0;
	JSValue v = at(ctx, frame.argv[i], index);
	int32_t n = 0;
	if (JS_ToInt32(ctx, &n, v) < 0)
	{
		clearEx(ctx);
		n = 0;
	}
	JS_FreeValue(ctx, v);
	return n;
}

double QjsVM::argAtNum(int i, int index)
{
	if (i < 0 || i >= frame.argc)
		return std::numeric_limits<double>::quiet_NaN();
	JSValue value = at(ctx, frame.argv[i], index);
	double number = std::numeric_limits<double>::quiet_NaN();
	if (JS_IsNumber(value)) JS_ToFloat64(ctx, &number, value);
	if (JS_IsException(value)) clearEx(ctx);
	JS_FreeValue(ctx, value);
	return number;
}

std::string QjsVM::argAtFieldStr(int i, int index, const char* field)
{
	if (i < 0 || i >= frame.argc)
		return {};
	JSValue item = at(ctx, frame.argv[i], index);
	JSValue f = JS_GetPropertyStr(ctx, item, field);
	const char* s = JS_ToCString(ctx, f);
	std::string o = s ? s : "";
	if (s)
		JS_FreeCString(ctx, s);
	else
		clearEx(ctx);
	JS_FreeValue(ctx, f);
	JS_FreeValue(ctx, item);
	return o;
}

int QjsVM::argAtFieldInt(int i, int index, const char* field)
{
	if (i < 0 || i >= frame.argc)
		return 0;
	JSValue item = at(ctx, frame.argv[i], index);
	JSValue f = JS_GetPropertyStr(ctx, item, field);
	int32_t n = 0;
	if (JS_ToInt32(ctx, &n, f) < 0)
	{
		clearEx(ctx);
		n = 0;
	}
	JS_FreeValue(ctx, f);
	JS_FreeValue(ctx, item);
	return n;
}

void QjsVM::retNil()
{
	setResult(JS_UNDEFINED);
}

void QjsVM::retBool(bool v)
{
	setResult(JS_NewBool(ctx, v));
}

void QjsVM::retInt(int v)
{
	setResult(JS_NewInt32(ctx, v));
}

void QjsVM::retNum(double v)
{
	setResult(JS_NewFloat64(ctx, v));
}

void QjsVM::retStr(std::string_view v)
{
	setResult(JS_NewStringLen(ctx, v.data(), v.size()));
}

void QjsVM::retBox(void* ptr, bool owned, const std::type_info& type)
{
	setResult(makeBox(ptr, owned, type));
}

void QjsVM::retNums(const double* v, int n)
{
	JSValue arr = JS_NewArray(ctx);
	for (int i = 0; i < n; ++i)
		JS_SetPropertyUint32(ctx, arr, static_cast<uint32_t>(i), JS_NewFloat64(ctx, v[i]));
	setResult(arr);
}

void QjsVM::retStrs(const std::string* v, int n)
{
	JSValue arr = JS_NewArray(ctx);
	for (int i = 0; i < n; ++i)
		JS_SetPropertyUint32(ctx, arr, static_cast<uint32_t>(i), JS_NewStringLen(ctx, v[i].data(), v[i].size()));
	setResult(arr);
}

void QjsVM::retPair(const char* a, int av, const char* b, int bv)
{
	JSValue o = JS_NewObject(ctx);
	JS_SetPropertyStr(ctx, o, a, JS_NewInt32(ctx, av));
	JS_SetPropertyStr(ctx, o, b, JS_NewInt32(ctx, bv));
	setResult(o);
}


static JSValue runBind(JSContext* ctx, JSValueConst this_val, int argc, JSValueConst* argv, void* opaque, bool set)
{
	if (!g_qjs || !opaque)
		return JS_UNDEFINED;
	QjsVM::Frame saved = g_qjs->frame;
	g_qjs->frame = {};
	g_qjs->frame.argc = argc;
	g_qjs->frame.argv = argv;
	g_qjs->frame.self = this_val;
	const char* zone = "bind";
	auto named = g_bindName.find(opaque);
	if (named != g_bindName.end())
		zone = named->second;
	ZoneTransientN(bindZone, zone, true);
	Call call;
	call.vm = g_qjs;
	call.wrap = g_qjs->boxOf(this_val);
	try
	{
		reinterpret_cast<BindFn>(opaque)(call);
	}
	catch (const BindError& e)
	{
		g_qjs->frame = saved;
		return JS_ThrowTypeError(ctx, "%s", e.what());
	}
	catch (const std::exception& e)
	{
		g_qjs->frame = saved;
		return JS_ThrowInternalError(ctx, "%s", e.what());
	}
	JSValue r = g_qjs->frame.has ? g_qjs->frame.result : JS_UNDEFINED;
	if (set)
	{
		if (g_qjs->frame.has && !JS_IsUndefined(r))
			JS_FreeValue(ctx, r);
		r = JS_UNDEFINED;
	}
	g_qjs->frame = saved;
	return r;
}

static JSValue jsCall(JSContext* ctx, JSValueConst this_val, int argc, JSValueConst* argv, int, void* opaque)
{
	return runBind(ctx, this_val, argc, argv, opaque, false);
}

static JSValue jsSet(JSContext* ctx, JSValueConst this_val, int argc, JSValueConst* argv, int, void* opaque)
{
	return runBind(ctx, this_val, argc, argv, opaque, true);
}

static JSValue jsClassNew(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv, int magic)
{
	if (!g_qjs || magic < 0 || magic >= kBindClassCount)
		return JS_UNDEFINED;
	double a[8]{};
	int n = argc > 8 ? 8 : argc;
	for (int i = 0; i < n; ++i)
	{
		if (JS_ToFloat64(ctx, &a[i], argv[i]) < 0)
		{
			clearEx(ctx);
			a[i] = 0;
		}
	}
	void* p = kBindClasses[magic].alloc(a, n);
	if (!p)
		return JS_UNDEFINED;
	return g_qjs->makeBox(p, true, kBindClasses[magic].type);
}

static JSValue makeExport(JSContext* ctx, BindExportKind kind)
{
	switch (kind)
	{
	case BindExportKind::Contexts:
		return JS_UNDEFINED;
	}
	return JS_UNDEFINED;
}

static void addFns(JSContext* ctx, JSValue proto, const FnDef* fns, int n)
{
	for (int i = 0; i < n; ++i)
	{
		if (fns[i].isStatic)
			continue;
		remember(reinterpret_cast<void*>(fns[i].fn), fns[i].name);
		JSValue fn = JS_NewCClosure(ctx, jsCall, fns[i].name, nullptr, 0, 0, reinterpret_cast<void*>(fns[i].fn));
		JS_SetPropertyStr(ctx, proto, fns[i].name, fn);
	}
}

static void addProps(JSContext* ctx, JSValue proto, const PropDef* ps, int n)
{
	for (int i = 0; i < n; ++i)
	{
		JSAtom atom = JS_NewAtom(ctx, ps[i].name);
		remember(reinterpret_cast<void*>(ps[i].get), ps[i].name);
		JSValue get = JS_NewCClosure(ctx, jsCall, ps[i].name, nullptr, 0, 0, reinterpret_cast<void*>(ps[i].get));
		if (ps[i].set)
			remember(reinterpret_cast<void*>(ps[i].set), ps[i].name);
		JSValue set = ps[i].set ? JS_NewCClosure(ctx, jsSet, ps[i].name, nullptr, 1, 0, reinterpret_cast<void*>(ps[i].set)) : JS_UNDEFINED;
		JS_DefinePropertyGetSet(ctx, proto, atom, get, set, JS_PROP_C_W_E);
		JS_FreeAtom(ctx, atom);
	}
}

static void defClass(JSContext* ctx, JSRuntime* rt, JSClassID id, const char* name, JSClassFinalizer* fin, JSClassExoticMethods* exotic, const FnDef* fns, int nfn, const PropDef* ps, int nps)
{
	JSClassDef def{};
	def.class_name = name;
	def.finalizer = fin;
	def.exotic = exotic;
	JS_NewClass(rt, id, &def);
	JSValue proto = JS_NewObject(ctx);
	if (fns && nfn)
		addFns(ctx, proto, fns, nfn);
	if (ps && nps)
		addProps(ctx, proto, ps, nps);
	JS_SetClassProto(ctx, id, proto);
}

void QjsVM::bind()
{
	for (int i = 0; i < kBindClassCount; ++i)
	{
		int nfn = 0;
		int nps = 0;
		const FnDef* f = kBindClasses[i].fns(&nfn);
		const PropDef* p = kBindClasses[i].props ? kBindClasses[i].props(&nps) : nullptr;
		defClass(ctx, rt, g_bindIds[i], kBindClasses[i].name, finBind, nullptr, f, nfn, p, nps);
	}


	JSValue global = JS_GetGlobalObject(ctx);
	JSValue vibe = JS_NewObject(ctx);
	auto put = [&](const char* name, JSValue v) {
		JS_SetPropertyStr(ctx, vibe, name, JS_DupValue(ctx, v));
		JS_SetPropertyStr(ctx, global, name, v);
	};
	for (int k = 0; k < kBindNsCount; ++k)
	{
		JSValue obj = JS_NewObject(ctx);
		int nns = 0;
		const FnDef* fs = kBindNs[k].fns(&nns);
		for (int i = 0; i < nns; ++i)
		{
			remember(reinterpret_cast<void*>(fs[i].fn), fs[i].name);
			JSValue fn = JS_NewCClosure(ctx, jsCall, fs[i].name, nullptr, 0, 0, reinterpret_cast<void*>(fs[i].fn));
			JS_SetPropertyStr(ctx, obj, fs[i].name, fn);
		}
		put(kBindNs[k].name, obj);
	}
	for (int i = 0; i < kBindClassCount; ++i)
	{
		JSValue ctor = JS_NewCFunctionMagic(ctx, jsClassNew, kBindClasses[i].name, 0, JS_CFUNC_constructor_magic, i);
		JSAtom atom = JS_NewAtom(ctx, "bindClass");
		JS_DefinePropertyValue(ctx, ctor, atom, JS_NewInt32(ctx, i), JS_PROP_CONFIGURABLE);
		JS_FreeAtom(ctx, atom);
		int nfn = 0;
		const FnDef* f = kBindClasses[i].fns(&nfn);
		for (int j = 0; j < nfn; ++j)
		{
			if (!f[j].isStatic)
				continue;
			remember(reinterpret_cast<void*>(f[j].fn), f[j].name);
			JSValue fn = JS_NewCClosure(ctx, jsCall, f[j].name, nullptr, 0, 0, reinterpret_cast<void*>(f[j].fn));
			JS_SetPropertyStr(ctx, ctor, f[j].name, fn);
		}
		bool singleton = false;
		for (int s = 0; s < kBindSingletonCount; ++s)
			singleton = singleton || kBindSingletons[s].cls == i;
		if (!singleton)
			put(kBindClasses[i].name, ctor);
		else
			JS_FreeValue(ctx, ctor);
	}
	for (int s = 0; s < kBindSingletonCount; ++s)
	{
		void* p = kBindSingletons[s].get();
		int cls = kBindSingletons[s].cls;
		put(kBindSingletons[s].name, makeBox(p, false, kBindClasses[cls].type));
	}
	for (int i = 0; i < kBindExportCount; ++i)
	{
		JSAtom atom = JS_NewAtom(ctx, kBindExports[i].module);
		JSValue obj = JS_GetProperty(ctx, vibe, atom);
		if (!JS_IsObject(obj))
		{
			JS_FreeValue(ctx, obj);
			obj = JS_NewObject(ctx);
			put(kBindExports[i].module, JS_DupValue(ctx, obj));
		}
		JS_SetPropertyStr(ctx, obj, kBindExports[i].name, makeExport(ctx, kBindExports[i].kind));
		JS_FreeValue(ctx, obj);
		JS_FreeAtom(ctx, atom);
	}
	JS_SetPropertyStr(ctx, global, "vibe", vibe);
	JS_FreeValue(ctx, global);
}

bool QjsVM::callEmit(const char* name, const EmitArg* args, int n, bool* outBool, std::string* outStr)
{
	ZoneTransientN(emitZone, name ? name : "emit", true);
	Frame saved = frame;
	JSValue global = JS_GetGlobalObject(ctx);
	JSValue fn = JS_GetPropertyStr(ctx, global, "emit");
	JS_FreeValue(ctx, global);
	if (!JS_IsFunction(ctx, fn))
	{
		JS_FreeValue(ctx, fn);
		frame = saved;
		if (outBool)
			*outBool = false;
		return false;
	}
	std::vector<JSValue> argv(static_cast<size_t>(n) + 1);
	argv[0] = JS_NewString(ctx, name);
	for (int i = 0; i < n; ++i)
	{
		const EmitArg& a = args[i];
		if (a.kind == EmitArg::Bool)
			argv[static_cast<size_t>(i) + 1] = JS_NewBool(ctx, a.b);
		else if (a.kind == EmitArg::Int)
			argv[static_cast<size_t>(i) + 1] = JS_NewInt64(ctx, a.i);
		else if (a.kind == EmitArg::Num)
			argv[static_cast<size_t>(i) + 1] = JS_NewFloat64(ctx, a.d);
		else if (a.kind == EmitArg::Str)
			argv[static_cast<size_t>(i) + 1] = JS_NewString(ctx, a.s ? a.s : "");
		else
		{
			auto* b = new Buffer();
			if (a.bytes && a.len)
				b->buf.assign(static_cast<const uint8_t*>(a.bytes), static_cast<const uint8_t*>(a.bytes) + a.len);
			argv[static_cast<size_t>(i) + 1] = makeBox(b, true, typeid(Buffer));
		}
	}
	JSValue ret = JS_Call(ctx, fn, JS_UNDEFINED, n + 1, argv.data());
	for (JSValue v : argv)
		JS_FreeValue(ctx, v);
	JS_FreeValue(ctx, fn);
	bool ok = true;
	if (JS_IsException(ret))
	{
		JSValue ex = JS_GetException(ctx);
		dump(ex);
		JS_FreeValue(ctx, ex);
		ok = false;
		if (outBool)
			*outBool = false;
		if (outStr)
			outStr->clear();
	}
	else
	{
		if (outBool)
			*outBool = JS_ToBool(ctx, ret) == 1;
		if (outStr)
		{
			const char* s = JS_ToCString(ctx, ret);
			*outStr = s ? s : "";
			if (s)
				JS_FreeCString(ctx, s);
			else
				clearEx(ctx);
		}
	}
	JS_FreeValue(ctx, ret);
	frame = saved;
	return ok;
}


static QjsVM* g_owner = nullptr;

#ifdef TRACY_ENABLE
static JSValue traceZone(JSContext* ctx, JSValueConst, int argc, JSValueConst* argv)
{
	if (argc < 2 || !JS_IsFunction(ctx, argv[1]))
		return JS_ThrowTypeError(ctx, "traceZone expects a name and a function");
	ZoneScopedN("JS Trace");
	if (ZoneIsActive)
	{
		size_t length;
		if (const char* name = JS_ToCStringLen(ctx, &length, argv[0]))
		{
			ZoneName(name, length);
			JS_FreeCString(ctx, name);
		}
		else return JS_EXCEPTION;
	}
	return JS_Call(ctx, argv[1], JS_UNDEFINED, 0, nullptr);
}
#endif

bool qjsStart()
{
	if (g_owner)
		return true;
	auto* vm = new QjsVM();
	vm->rt = JS_NewRuntime();
	if (!vm->rt)
	{
		delete vm;
		return false;
	}
	initIds(vm->rt);
	vm->ctx = JS_NewContext(vm->rt);
	if (!vm->ctx)
	{
		JS_FreeRuntime(vm->rt);
		delete vm;
		return false;
	}
	g_qjs = vm;
	g_owner = vm;
	ScriptVM::set(vm);
	vm->bind();
#ifdef TRACY_ENABLE
	const auto global = JS_GetGlobalObject(vm->ctx);
	JS_SetPropertyStr(vm->ctx, global, "traceZone", JS_NewCFunction(vm->ctx, traceZone, "traceZone", 2));
	JS_FreeValue(vm->ctx, global);
#endif
	return true;
}

void qjsStop()
{
	if (!g_owner)
		return;
	ScriptVM::set(nullptr);
	g_qjs = nullptr;
	JS_FreeContext(g_owner->ctx);
	g_owner->ctx = nullptr;
	JS_FreeRuntime(g_owner->rt);
	g_owner->rt = nullptr;
	delete g_owner;
	g_owner = nullptr;
}

JSRuntime* qjsRuntime()
{
	return g_owner ? g_owner->rt : nullptr;
}

JSContext* qjsContext()
{
	return g_owner ? g_owner->ctx : nullptr;
}

bool qjsLoad(const char* path)
{
	if (!g_owner || !path)
		return false;
	std::ifstream in(path, std::ios::binary);
	if (!in)
		return false;
	std::stringstream ss;
	ss << in.rdbuf();
	std::string code = ss.str();
	JSValue r = JS_Eval(g_owner->ctx, code.data(), code.size(), path, JS_EVAL_TYPE_GLOBAL);
	if (JS_IsException(r))
	{
		JSValue ex = JS_GetException(g_owner->ctx);
		g_owner->dump(ex);
		JS_FreeValue(g_owner->ctx, ex);
		JS_FreeValue(g_owner->ctx, r);
		return false;
	}
	JS_FreeValue(g_owner->ctx, r);
	return true;
}
