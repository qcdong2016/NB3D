import { readFileSync, realpathSync } from "node:fs";
import { dirname, join, normalize, relative } from "node:path";
import { compileSolid } from "../../../../assets/project-template/solid.mjs";
import { t } from "../i18n";
import { text } from "../text";
import { assignable } from "../inspector/reflected-fields";
import { editorBindings } from "../runtime/paths";
import { endOfExpression, qualifiedName, readDecorator, scanModule, stringLiteral,
	type ClassDeclaration, type ScriptModule } from "./declarations";
import { identifier, split, type Token } from "./scan";
import { isValueType, matchesScriptValue, vectorLengths, type ScriptProperty, type ScriptType } from "./schema";
import { checkScriptSyntax } from "./syntax";

export interface ScriptSource {
	path: string;
	hash: string;
	guid?: string;
}

interface ComponentDeclaration extends ScriptType {
	className: string;
	exportName: string;
	label: string;
}

interface ReflectedScriptComponent extends ComponentDeclaration {
	properties: ScriptProperty[];
}

type Literal = string | boolean | number | null;
type Symbol =
	| { kind: "class"; module: ScriptModule; declaration: ClassDeclaration }
	| { kind: "constant"; module: ScriptModule; tokens: Token[] }
	| { kind: "sdk" | "global"; name: string };

const sdk = "vibe:script";
const primitives: Record<string, string> = { Number: "number", Boolean: "boolean", String: "string" };
const nativeTypes = () => {
	const types = new Set(["Node", ...Object.keys(vectorLengths)]);
	for (let i = 0; i < VibeRegistry.count(); i++) {
		const info = VibeRegistry.at(i);
		if (info && assignable(info, "Component")) types.add(info.name);
	}
	const bindings = readFileSync(editorBindings(), "utf8");
	return new Set([...types].filter(name => new RegExp(`\\bdeclare\\s+class\\s+${name}\\b`).test(bindings)));
};

function fail(module: ScriptModule, token: Token, message: string): never {
	const lines = module.source.slice(0, token.offset).split(/\r\n|[\n\r\u2028\u2029]/);
	throw new Error(`${module.path}:${lines.length}:${lines.at(-1)!.length + 1}: ${message}`);
}

function unwrapped(tokens: Token[]): Token[] {
	const annotation = tokens.findIndex(token => token.text === "as" || token.text === "satisfies");
	if (annotation > 0) tokens = tokens.slice(0, annotation);
	return tokens.length === 1 && tokens[0].text === "(" ? unwrapped(tokens[0].children!) : tokens;
}

function literal(tokens: Token[]): Literal | undefined {
	tokens = unwrapped(tokens);
	if (tokens.length === 1) {
		const { text } = tokens[0];
		if (text === "true" || text === "false") return text === "true";
		if (text === "null") return null;
		const string = stringLiteral(text);
		if (string !== undefined) return string;
	}
	const signed = tokens.length === 2 && /^[+-]$/.test(tokens[0].text);
	if (tokens.length !== 1 && !signed) return;
	const text = tokens.at(-1)!.text;
	if (!/^(?:\d|\.\d)/.test(text)) return;
	const value = Number(text.replaceAll("_", ""));
	if (Number.isFinite(value)) return tokens[0].text === "-" ? -value : value;
}

export class ScriptReflection {
	private modules = new Map<string, ScriptModule>();

	constructor(private readonly root: string) {}

	collect(sources: readonly ScriptSource[]) {
		checkScriptSyntax(this.root, sources.map(source => source.path));
		const modules = new Map<string, ScriptModule>();
		for (const { path, hash, guid } of sources) {
			const previous = this.modules.get(path);
			if (previous?.hash === hash && previous.guid === guid) {
				modules.set(path, previous);
				continue;
			}
			const filename = join(this.root, path);
			const source = readFileSync(filename, "utf8");
			// JSX text can contain unmatched punctuation. Only scan the lowered TypeScript for decorators.
			const code = /\.tsx$/i.test(path) ? compileSolid(source, filename) : source;
			modules.set(path, scanModule(path, hash, guid, code));
		}
		this.modules = modules;
		return this.reflect();
	}

	private reflect(): ReflectedScriptComponent[] {
		const classes = new Map<ClassDeclaration, ComponentDeclaration>();
		const root = this.root;
		const canonicalRoot = realpathSync(root);
		const fromPath = (path: string, base = root) => this.modules.get(relative(base, path).replaceAll("\\", "/"));
		const componentIds = new Set<string>();
		const native = nativeTypes();

		const findModule = (module: ScriptModule, specifier: string) => {
			const from = join(this.root, module.path);
			if (specifier.startsWith(".")) {
				const path = normalize(join(dirname(from), specifier)).replaceAll("\\", "/");
				const stem = path.replace(/\.(?:[cm]?js|jsx)$/i, "");
				for (const candidate of [path, stem + ".ts", stem + ".tsx", stem + ".mts", stem + ".cts", stem + "/index.ts", stem + "/index.tsx"]) {
					const target = fromPath(candidate);
					if (target) return target;
				}
			}
			try { return fromPath(Bun.resolveSync(specifier, from), canonicalRoot); }
			catch { return undefined; }
		};

		function imported(module: ScriptModule, specifier: string, name: string, seen: Set<string>): Symbol | undefined {
			if (specifier === sdk) return { kind: "sdk", name };
			const target = findModule(module, specifier);
			if (!target) return;
			const key = target.path + "\0" + name;
			if (seen.has(key)) return;
			const chain = new Set(seen).add(key);
			const entry = target.exports.get(name);
			if (typeof entry === "string") return lookup(target, entry, chain);
			if (entry) return imported(target, entry.module, entry.name, chain);
			if (name === "default") return;
			for (const reexport of target.reexports) {
				const value = imported(target, reexport, name, chain);
				if (value) return value;
			}
		}

		function lookup(module: ScriptModule, name: string, seen = new Set<string>()): Symbol | undefined {
			const [local, member] = name.split(".");
			const ref = module.imports.get(local);
			if (ref) {
				if (ref.typeOnly || (ref.name === "*") !== Boolean(member)) return;
				const value = imported(module, ref.module, member ?? ref.name, seen);
				return value?.kind === "global" ? undefined : value;
			}
			if (member) return;
			const declaration = module.classes.get(name);
			if (declaration) return { kind: "class", module, declaration };
			const tokens = module.constants.get(name);
			if (tokens) return { kind: "constant", module, tokens };
			if (!module.locals.has(name)) return { kind: "global", name };
		}

		function constant(module: ScriptModule, input: Token[]) {
			let tokens = input;
			const seen = new Set<Token[]>();
			for (;;) {
				tokens = unwrapped(tokens);
				const name = qualifiedName(tokens);
				const value = name && lookup(module, name);
				if (!value || value.kind !== "constant" || seen.has(value.tokens)) return { module, tokens };
				seen.add(value.tokens);
				({ module, tokens } = value);
			}
		}

		function decoratorIs(module: ScriptModule, name: string, kind: string) {
			const binding = lookup(module, name);
			return binding?.kind === "sdk" && binding.name === kind;
		}

		function options(module: ScriptModule, argument: Token[] | undefined, site: Token) {
			const result = new Map<string, Literal>();
			if (!argument) return result;
			const source = constant(module, argument);
			const fields = source.tokens.length === 1 && source.tokens[0].text === "{" && source.tokens[0].children;
			if (!fields) fail(module, argument[0] ?? site, t(text.scriptReflectionLiteralOptions));
			for (const field of split(fields, ",")) {
				if (!field.length) fail(module, site, t(text.scriptReflectionLiteralOptions));
				const token = field[0].text;
				const name = identifier.test(token) ? token : stringLiteral(token);
				const value = field[1]?.text === ":" ? literal(constant(source.module, field.slice(2)).tokens) : undefined;
				if (!name || value === undefined) fail(source.module, field[0], t(text.scriptReflectionLiteralOptions));
				result.set(name, value);
			}
			return result;
		}

		function label(module: ScriptModule, value: Literal | undefined, fallback: string, at: Token, component = false) {
			if (value === undefined) return fallback;
			if (typeof value !== "string" || !value.trim())
				fail(module, at, t(component ? text.componentLabelRequired : text.propertyLabelRequired));
			return value;
		}

		for (const module of this.modules.values()) {
			for (const declaration of module.classes.values()) {
				if (!module.guid) continue;
				const decorators = declaration.decorators.filter(item => decoratorIs(module, item.name, "VibeComponent"));
				if (!decorators.length) continue;
				const [call] = decorators;
				if (decorators.length > 1) fail(module, call.token, t(text.componentRegisteredTwice));
				const exported = [...module.exports].find(([, local]) => local === declaration.name);
				if (!exported) fail(module, declaration.token, t(text.registrationExportRequired));
				const config = options(module, call.arguments[0], call.token);
				const id = label(module, config.get("id"), declaration.name, call.token, true);
				const uid = `uid://${module.guid}` as const;
				const key = uid + ":" + id;
				if (componentIds.has(key)) fail(module, call.token, t(text.duplicateScriptComponentId) + " " + id);
				componentIds.add(key);
				classes.set(declaration, { className: declaration.name, exportName: exported[0], script: uid, component: id,
					label: label(module, config.get("label"), id, call.token, true) });
			}
		}

		function resolveType(module: ScriptModule, argument: Token[] | undefined, site: Token) {
			if (!argument?.length) fail(module, site, t(text.invalidPropertyType));
			const source = constant(module, argument);
			const name = qualifiedName(source.tokens);
			const binding = name && lookup(source.module, name);
			if (binding && binding.kind === "class") {
				const script = classes.get(binding.declaration);
				if (script) return { kind: "script" as const, type: script.className,
					scriptType: { script: script.script, component: script.component } };
			}
			if (binding && binding.kind === "global") {
				const type = binding.name;
				if (Object.hasOwn(primitives, type)) return { kind: "value" as const, type: primitives[type] };
				if (native.has(type)) return { kind: isValueType(type) ? "value" as const : "native" as const, type };
			}
			fail(module, argument[0], t(text.invalidPropertyType));
		}

		const fields = new Map<ClassDeclaration, Map<string, ScriptProperty>>();
		const visiting = new Set<ClassDeclaration>();
		function collectFields(module: ScriptModule, declaration: ClassDeclaration): Map<string, ScriptProperty> {
			const cached = fields.get(declaration);
			if (cached) return cached;
			if (visiting.has(declaration)) fail(module, declaration.token, t(text.scriptReflectionCircularBase));
			visiting.add(declaration);
			const base = declaration.base && lookup(module, declaration.base);
			const result = new Map(base && base.kind === "class" ? collectFields(base.module, base.declaration) : []);
			const body = declaration.body;
			for (let i = 0; i < body.length; i++) {
				if (body[i].text !== "@") continue;
				let call;
				while (body[i]?.text === "@") {
					const { end, decorator } = readDecorator(body, i);
					if (decorator && decoratorIs(module, decorator.name, "VibeProperty")) {
						if (call) fail(module, decorator.token, t(text.scriptReflectionDuplicateProperty));
						call = decorator;
					}
					i = end;
				}
				if (!call) { i--; continue; }
				while (/^(?:public|readonly|declare|override|abstract)$/.test(body[i]?.text ?? "")) i++;
				const field = body[i];
				const name = field && (identifier.test(field.text) ? field.text : stringLiteral(field.text));
				const next = body[i + 1];
				if (!name || /^(?:private|protected|static|accessor)$/.test(name) ||
					next && (/^[<(]$/.test(next.text) ||
					/^(?:get|set)$/.test(name) && identifier.test(next.text))) fail(module, field ?? call.token, t(text.propertyMustBePublic));
				const resolved = resolveType(module, call.arguments[0], call.token);
				const config = options(module, call.arguments[1], call.token);
				const description = config.get("description"), readOnly = config.get("readOnly");
				const min = config.get("min"), max = config.get("max"), step = config.get("step");
				if ((description !== undefined && typeof description !== "string") ||
					(readOnly !== undefined && typeof readOnly !== "boolean") ||
					(min !== undefined && typeof min !== "number") ||
					(max !== undefined && typeof max !== "number") ||
					(step !== undefined && (typeof step !== "number" || step <= 0)) ||
					(min !== undefined && max !== undefined && min > max)) fail(module, call.token, t(text.invalidPropertyOptions));
				const end = endOfExpression(module.source, body, i);
				const assignment = body.slice(i + 1, end).findIndex(token => token.text === "=");
				const initial = assignment >= 0 ? literal(body.slice(i + assignment + 2, end)) : undefined;
				result.set(name, {
					name, ...resolved, label: label(module, config.get("label"), name, call.token),
					description, readOnly, min, max, step,
					default: resolved.kind === "value" && matchesScriptValue(resolved.type, initial) ? initial : undefined,
				});
				i = end - 1;
			}
			visiting.delete(declaration);
			fields.set(declaration, result);
			return result;
		}

		return [...this.modules.values()].flatMap(module => [...module.classes.values()].flatMap(declaration => {
			const component = classes.get(declaration);
			return component ? [{ ...component, properties: [...collectFields(module, declaration).values()] }] : [];
		}));
	}
}
