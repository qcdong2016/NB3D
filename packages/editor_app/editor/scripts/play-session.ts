import { createSignal } from "solid-js";
import type { AssetReference } from "../assets/reference";
import { t } from "../i18n";
import { projects } from "../project/store";
import { text } from "../text";
import { prepareScripts, type ScriptInstance } from "./runtime";
import { nativeComponentReference, sameScriptType, type ScriptReference } from "./references";
import type { ScriptAttachment } from "./schema";

type Contact = Parameters<typeof import("*.node").default.bindGame>[1]["contact"];

interface SessionHost {
	open(reference: AssetReference, session: PlaySession): void;
	fail(error: unknown, session: PlaySession): void;
	report(error: unknown, source: string): void;
}

export class PlaySession {
	readonly game = new Game();
	private readonly revision = createSignal(0);
	private instances: ScriptInstance[] = [];
	get state() {
		this.revision[0]();
		switch (this.game.getState()) {
			case GameState.Running: return "playing";
			case GameState.Paused: return "paused";
			case GameState.Starting: return "starting";
		}
	}

	readonly viewport: Viewport;
	readonly input: InputContext;
	readonly views;
	private readonly setViews;
	nextScene?: AssetReference;
	private uiError?: Error;
	private readonly scene: Node;
	private readonly active = new Map<ScriptAttachment, ScriptInstance>();
	readonly scriptFor = (attachment: ScriptAttachment) => this.active.get(attachment)?.script;

	constructor(readonly root: Node, readonly camera: Camera, private readonly host: SessionHost) {
		[this.views, this.setViews] = createSignal<ScriptInstance[]>([]);
		this.game.prepare(root, camera);
		try {
			this.viewport = this.game.createViewport()!;
			this.input = this.game.getInput()!;
			this.scene = this.viewport.sceneRoot()!;
			const engine: typeof import("*.node").default = Reflect.get(globalThis, "nb3d");
			engine.bindGame(this.game, {
				start: () => {
					const instances = this.instances;
					this.instances = [];
					try { this.mount(instances); }
					catch (error) { this.unmount(); throw error; }
				},
				stop: () => this.unmount(),
				fixedUpdate: dt => this.updateScripts("onFixedUpdate", dt),
				update: dt => this.updateScripts("onUpdate", dt),
				contact: this.contact,
				stateChanged: () => this.revision[1](value => value + 1),
				frameEnded: () => {
					this.checkScene();
					if (this.nextScene) this.host.open(this.nextScene, this);
				},
				error: error => this.host.fail(error, this),
			});
		} catch (error) {
			this.game.stop();
			throw error;
		}
	}

	referenceFor(value: unknown): ScriptReference | undefined {
		if (value instanceof Node) return { node: value };
		if (value instanceof Component) {
			const owner = value.getNode();
			return owner && nativeComponentReference(owner, value.nodeIndex());
		}
		if (!value) return;
		for (const { script, attachment, context } of this.active.values()) {
			if (script !== value) continue;
			const node = context.node;
			let occurrence = 0;
			for (const entry of this.active.values()) {
				if (entry.attachment === attachment) return { node, script: attachment, occurrence };
				if (entry.context.node.id() === node.id() && sameScriptType(entry.attachment, attachment)) occurrence++;
			}
		}
	}

	// Defer navigation until the frame ends so an event cannot unmount its own scene mid-dispatch.
	readonly openScene = (reference: AssetReference) => {
		this.nextScene = reference;
	};

	dispatchEvent(handler: () => void) {
		if (this.game.getState() !== GameState.Running || this.nextScene || this.uiError) return;
		try { handler(); }
		catch (error) { this.failUI(error); }
	}

	failUI(error: unknown) {
		this.uiError = error instanceof Error ? error : new Error(String(error));
	}

	readonly instantiatePrefab = async (reference: AssetReference, parent = this.root): Promise<Node> => {
		const project = projects.info();
		const attached = () => this.state !== undefined && this.root.contains(parent);
		if (!project || !attached()) throw new Error(t(text.invalidNodeHierarchy));
		const prefab = projects.readDocument(reference, "prefab");
		if (prefab.issues.length) throw new Error(prefab.issues.map(issue => issue.message).join("\n"));
		const instantiate = await prepareScripts(project.root, prefab.root, this.camera, prefab.resources);
		if (!attached()) throw new Error(t(text.invalidNodeHierarchy));
		const instances = instantiate(this);
		parent.addChild(prefab.root);
		try {
			this.mount(instances);
			return prefab.root;
		} catch (error) {
			prefab.root.removeFromParent();
			for (const instance of instances) if (this.active.has(instance.attachment)) this.exit(instance);
			throw error;
		}
	};

	start(instances: ScriptInstance[]) {
		this.instances = instances;
		this.game.start();
	}

	private mount(instances: ScriptInstance[]) {
		for (const instance of instances) {
			if (!this.root.contains(instance.context.node)) continue;
			this.active.set(instance.attachment, instance);
			this.invoke(instance, "onStart");
		}
		this.checkScene();
		this.setViews([...this.active.values()].filter(instance => instance.script.render));
	}

	private updateScripts(method: "onFixedUpdate" | "onUpdate", dt: number) {
		if (this.uiError) throw this.uiError;
		for (const instance of this.active.values()) {
			if (this.root.contains(instance.context.node)) this.invoke(instance, method, dt);
		}
	}

	private readonly contact: Contact = (method, a, b) => {
		this.notifyContact(a, b, method);
		this.notifyContact(b, a, method);
	};

	private notifyContact(node: Node, other: Node, callback: Parameters<Contact>[0]) {
		for (const instance of [...this.active.values()]) {
			if (instance.context.node.id() !== node.id() || !this.root.contains(node)) continue;
			try { instance.script[callback]?.(other, instance.context); }
			catch (error) { throw new Error(instance.source + "." + callback, { cause: error }); }
		}
	}

	private checkScene() {
		if (!this.scene.contains(this.root) || !this.root.contains(this.camera.getNode()))
			throw new Error(t(text.gameCameraMissing));
		for (const instance of this.active.values()) {
			if (!this.root.contains(instance.context.node)) this.exit(instance);
		}
	}

	private invoke(instance: ScriptInstance, method: "onStart" | "onUpdate" | "onFixedUpdate", deltaTime = 0) {
		const { script, context, source } = instance;
		try {
			if (method === "onStart") script.onStart?.(context);
			else if (method === "onFixedUpdate") script.onFixedUpdate?.(deltaTime, context);
			else script.onUpdate?.(deltaTime, context);
		} catch (error) {
			throw new Error(source + "." + method, { cause: error });
		}
	}

	private exit(instance: ScriptInstance) {
		this.active.delete(instance.attachment);
		if (instance.script.render) this.setViews(views => views.filter(view => view !== instance));
		try { instance.script.onExit?.(instance.context); }
		catch (error) { this.host.report(error, instance.source + ".onExit"); }
	}

	private unmount() {
		for (const instance of [...this.active.values()].reverse()) this.exit(instance);
	}
}
