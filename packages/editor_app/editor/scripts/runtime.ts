import { createRequire } from "node:module";
import { join } from "node:path";
import * as solid from "solid-js";
import * as store from "solid-js/store";
import { createRenderer } from "solid-js/universal";
import type { GameScript, ScriptContext } from "nb3d:script";
import { compileSolid } from "../../../../assets/project-template/solid.mjs";
import { assetReference } from "../assets/reference";
import { t } from "../i18n";
import { projects } from "../project/store";
import type { SceneReferences } from "../scene/scene-references";
import { text } from "../text";
import type { ScriptAttachment, ScriptComponent } from "./schema";

export interface ScriptInstance {
	attachment: ScriptAttachment;
	context: ScriptContext;
	script: GameScript;
	source: string;
}

interface Binding {
	node: Node;
	attachment: ScriptAttachment;
	definition: ScriptComponent;
	path: string;
}

interface GameHost {
	readonly root: Node;
	instantiatePrefab: ScriptContext["instantiatePrefab"];
	viewport: Viewport;
	readonly input: InputContext;
	openScene: ScriptContext["openScene"];
	dispatchEvent(handler: () => void): void;
}

function gameRenderer(game: GameHost) {
	// Keep pause and error handling local to the game, including handlers changed by Solid effects.
	const listeners = new WeakMap<Function, (event: unknown) => void>();
	function listener(value: unknown) {
		if (typeof value !== "function") return value;
		let wrapped = listeners.get(value);
		if (!wrapped) {
			wrapped = event => game.dispatchEvent(() => value(event));
			listeners.set(value, wrapped);
		}
		return wrapped;
	}
	return globalThis.__nb3dUI.createSolidRenderer(host => createRenderer({
		...host,
		setProperty(node, name, value, previous) {
			if (/^on[A-Z]/.test(name)) host.setProperty(node, name, listener(value), listener(previous));
			else host.setProperty(node, name, value, previous);
		},
	}));
}

// Reflection has already consumed the decorator arguments. Running the module only needs the classes.
const decorators = {
	NB3DComponent: () => () => {},
	NB3DProperty: () => () => {},
};

async function bundle(root: string, paths: readonly string[]) {
	const entry = join(root, ".nb3d-play.ts");
	const source = paths.map((path, index) =>
		`export * as script${index} from ${JSON.stringify("./" + path)};`).join("\n");
	const result = await Bun.build({
		entrypoints: [entry],
		files: { [entry]: source },
		target: "node",
		format: "cjs",
		external: ["nb3d:script", "nb3d-renderer", "solid-js", "solid-js/store"],
		plugins: [{
			name: "nb3d-solid",
			setup(build) {
				build.onLoad({ filter: /\.tsx$/i }, async ({ path }) => ({
					contents: compileSolid(await Bun.file(path).text(), path),
					loader: "ts",
				}));
			},
		}],
		throw: false,
	});
	if (!result.success) throw new Error(result.logs.map(log => log.toString()).join("\n"));
	const code = await result.outputs[0].text();
	const projectRequire = createRequire(entry);
	return (game: GameHost) => {
		// Use a fresh CommonJS module graph on each Play, including shared dependencies.
		const module = { exports: {} as Record<string, Record<string, new () => GameScript>> };
		const gameApp = new Proxy(app, {
			get(target, key) {
				if (key === "mainViewport") return () => game.viewport;
				const value = Reflect.get(target, key);
				return typeof value === "function" ? value.bind(target) : value;
			},
		});
		const run = new Function("module", "exports", "require", "Buffer", "app", "Input", "Physics", code + "\n//# sourceURL=nb3d-game.js");
		// Project components and the native host must share one reactive graph, even with a local node_modules.
		const renderer = gameRenderer(game);
		function requireModule(name: string) {
			switch (name) {
				case "nb3d:script": return decorators;
				case "nb3d-renderer": return renderer;
				case "solid-js": return solid;
				case "solid-js/store": return store;
				default: return projectRequire(name);
			}
		}
		run(module, module.exports, requireModule, Reflect.get(globalThis, "nb3d").Buffer, gameApp, game.input, PhysicsWorld.forScene(game.root)!);
		return new Map(paths.map((path, index) => [path, module.exports["script" + index]]));
	};
}

export async function prepareScripts(projectRoot: string, root: Node, camera: Camera, resources: SceneReferences) {
	const bindings: Binding[] = [];
	function visit(node: Node) {
		for (const attachment of resources.scripts(node)) {
			const entry = projects.scriptAsset(attachment.script);
			if (!entry) throw new Error(t(text.scriptAssetMissing) + " " + attachment.script);
			const info = entry.imported;
			const definition = info?.kind === "script" && info.component;
			if (!definition) throw new Error(entry.error ?? t(text.registeredComponentMissing) + " " + entry.path);
			// Reflected script types use UIDs, even when the scene was written with res:// paths.
			attachment.script = assetReference(entry);
			bindings.push({ node, attachment, definition, path: entry.path });
		}
		for (let i = 0; i < node.childCount(); i++) visit(node.child(i)!);
	}
	visit(root);
	if (!bindings.length) return () => [];
	const load = await bundle(projectRoot, [...new Set(bindings.map(binding => binding.path))]);
	return (game: GameHost): ScriptInstance[] => {
		const modules = load(game);
		const scripts = new Map<ScriptAttachment, GameScript>();
		const instances = bindings.map(({ node, attachment, definition, path }) => {
			const Type = modules.get(path)?.[definition.exportName];
			const source = path;
			if (typeof Type !== "function") throw new Error(t(text.registeredComponentMissing) + " " + source);
			const script = new Type();
			scripts.set(attachment, script);
			return { script, attachment, source, context: {
				root: game.root, node, camera, input: game.input, renderSettings: game.viewport.getRenderSettings()!,
				openScene: game.openScene, instantiatePrefab: game.instantiatePrefab,
			} };
		});
		// Resolve forward and cyclic references before any component enters onStart.
		for (const { attachment, definition } of bindings) {
			const fields = resources.scriptFields(root, attachment, definition, target => scripts.get(target));
			Object.assign(scripts.get(attachment)!, fields);
		}
		return instances;
	};
}
