import { batch, createSignal } from "solid-js";
import type { AssetReference } from "../assets/reference";
import { t } from "../i18n";
import { projects } from "../project/store";
import { prepareScripts, type ScriptInstance } from "../scripts/runtime";
import { nativeComponentReference, sameScriptType, type ScriptReference } from "../scripts/references";
import type { ScriptAttachment } from "../scripts/schema";
import { text } from "../text";
import { activateDockTab, focusDockContent } from "../ui/docking";
import { cancelPointerDrag } from "../ui/drag";
import { logEditor, setConsoleOpen } from "../workspace/console-log";
import { dirty, editDocument, editor, findCamera } from "./editor-scene";

type Playback = { session: PlaySession; state: "starting" | "playing" | "paused" };
const [playback, setPlayback] = createSignal<Playback>();
export { playback };

function errorDetails(error: unknown) {
	return error instanceof Error ? error.stack ?? error.message : String(error);
}

export function reportPlayError(error: unknown, source = t(text.play)) {
	const message = error instanceof Error && error.cause !== undefined
		? error.message + " · " + errorDetails(error.cause) : errorDetails(error);
	logEditor("error", source, message);
	setConsoleOpen(true);
	activateDockTab("editor-console");
}

class PlaySession {
	readonly viewport = new Viewport();
	readonly input = this.viewport.getInput()!;
	readonly views;
	private readonly setViews;
	nextScene?: AssetReference;
	private uiError?: Error;
	private readonly scene = this.viewport.sceneRoot()!;
	private readonly active = new Map<ScriptAttachment, ScriptInstance>();
	readonly scriptFor = (attachment: ScriptAttachment) => this.active.get(attachment)?.script;
	private readonly pausedAudio: { source: AudioSource; resumeClip: boolean }[] = [];
	private lastUpdate = 0;
	private fixedAccumulator = 0;
	private readonly fixedDeltaTime = 1 / 60;

	constructor(readonly root: Node, readonly camera: Camera) {
		[this.views, this.setViews] = createSignal<ScriptInstance[]>([]);
		this.scene.addChild(root);
		this.viewport.setCamera(camera);
		this.input.setEnabled(false);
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
		const current = playback();
		if (current?.session !== this || current.state !== "playing" || this.nextScene || this.uiError) return;
		try { handler(); }
		catch (error) { this.failUI(error); }
	}

	failUI(error: unknown) {
		this.uiError = error instanceof Error ? error : new Error(String(error));
	}

	readonly instantiatePrefab = async (reference: AssetReference, parent = this.root): Promise<Node> => {
		const project = projects.info();
		const attached = () => playback()?.session === this && this.root.contains(parent);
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
		AudioMixer.update(this.camera);
		this.mount(instances);
		this.input.setEnabled(true);
		this.lastUpdate = performance.now();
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

	private readonly profiling = Profiler.isAvailable();

	update() {
		if (this.uiError) throw this.uiError;
		const now = performance.now();
		const deltaTime = Math.min((now - this.lastUpdate) / 1000, 0.25);
		this.lastUpdate = now;
		const physics = PhysicsWorld.forScene(this.scene);
		this.fixedAccumulator = Math.min(this.fixedAccumulator + deltaTime, this.fixedDeltaTime * 5);
		if (this.profiling) Profiler.setScriptsActive(true);
		try {
			while (this.fixedAccumulator >= this.fixedDeltaTime) {
				this.viewport.beginFixedStep();
				try {
					for (const instance of this.active.values()) {
						if (this.root.contains(instance.context.node)) this.invoke(instance, "onFixedUpdate", this.fixedDeltaTime);
					}
					NavMeshAgent.step(this.root, this.fixedDeltaTime);
					physics?.stepFixed();
					this.dispatchPhysicsEvents(physics?.drainEvents() ?? []);
				} finally {
					this.viewport.endFixedStep();
				}
				this.fixedAccumulator -= this.fixedDeltaTime;
			}
			for (const instance of this.active.values()) {
				if (this.root.contains(instance.context.node)) this.invoke(instance, "onUpdate", deltaTime);
			}
		} finally {
			if (this.profiling) Profiler.setScriptsActive(false);
		}
		this.viewport.updateRenderComponents(deltaTime);
		AudioMixer.update(this.camera);
		this.checkScene();
	}

	private dispatchPhysicsEvents(events: number[]) {
		if (!events.length) return;
		const nodes = new Map<number, Node>();
		const visit = (node: Node) => {
			nodes.set(node.id(), node);
			for (let index = 0; index < node.childCount(); index++) {
				const child = node.child(index);
				if (child) visit(child);
			}
		};
		visit(this.root);
		for (let i = 0; i + 2 < events.length; i += 3) {
			const type = events[i];
			const a = nodes.get(events[i + 1]);
			const b = nodes.get(events[i + 2]);
			if (!a || !b) continue;
			const callback = type === 0 ? "onCollisionEnter" : type === 1 ? "onCollisionExit"
				: type === 2 ? "onTriggerEnter" : "onTriggerExit";
			this.notifyPhysicsNode(a, b, callback);
			this.notifyPhysicsNode(b, a, callback);
		}
	}

	private notifyPhysicsNode(node: Node, other: Node, callback: "onCollisionEnter" | "onCollisionExit" | "onTriggerEnter" | "onTriggerExit") {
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
		catch (error) { reportPlayError(error, instance.source + ".onExit"); }
	}

	private pauseAudio(node: Node) {
		for (let i = 0; i < node.componentCount(); i++) {
			if (node.componentType(i) !== "AudioSource") continue;
			const source = node.component(i) as AudioSource;
			if (!source.isPlaying()) continue;
			const resumeClip = !source.isPaused() && source.pause();
			source.setOneShotsPaused(true);
			this.pausedAudio.push({ source, resumeClip });
		}
		for (let i = 0; i < node.childCount(); i++) this.pauseAudio(node.child(i)!);
	}

	pause() {
		this.input.setEnabled(false);
		this.pauseAudio(this.scene);
	}

	resume() {
		this.input.setEnabled(true);
		for (const { source, resumeClip } of this.pausedAudio) {
			if (resumeClip) source.resume();
			source.setOneShotsPaused(false);
		}
		this.pausedAudio.length = 0;
		this.lastUpdate = performance.now();
	}

	stop(transition = false) {
		AudioMixer.endScene(this.scene, transition);
		this.input.setEnabled(false);
		for (const instance of [...this.active.values()].reverse()) this.exit(instance);
		this.viewport.setCamera();
		for (let i = this.scene.childCount() - 1; i >= 0; i--) this.scene.child(i)?.removeFromParent();
		PhysicsWorld.releaseScene(this.scene);
	}
}

export async function startPlay(reference: AssetReference, previous?: PlaySession) {
	const project = projects.info();
	if (!project || playback()?.session !== previous) return;
	cancelPointerDrag();
	let session: PlaySession | undefined;
	try {
		const current = editDocument();
		const edited = current.kind === "scene" && dirty() ? current : undefined;
		const { root, path, resources, issues } = projects.playScene(reference, edited);
		if (issues.length) throw new Error(issues.map(issue => issue.message).join("\n"));
		const view = findCamera(root);
		if (!view) throw new Error(t(text.gameCameraMissing) + " " + path);
		session = new PlaySession(root, view.camera);
		session.viewport.setRenderSettings(resources.environment?.settings);
		const game = session;
		batch(() => {
			setPlayback({ session: game, state: "starting" });
			editor.showRuntime(game.viewport, { kind: "scene", root, path, resources });
			if (!previous) activateDockTab("editor-game");
		});
		if (!previous) focusDockContent("editor-game");
		previous?.stop(true);
		const instantiate = await prepareScripts(project.root, root, view.camera, resources);
		// Stop or window close can cancel an in-flight build before any project code executes.
		if (playback()?.session !== session) return;
		game.start(instantiate(game));
		setPlayback({ session: game, state: "playing" });
	} catch (error) {
		if (session && playback()?.session !== session) return;
		stopPlay();
		reportPlayError(error);
	}
}

export function togglePause() {
	const current = playback();
	if (!current || current.state === "starting") return;
	const { session, state } = current;
	if (state === "playing") session.pause();
	else {
		session.resume();
		focusDockContent("editor-game");
	}
	setPlayback({ session, state: state === "playing" ? "paused" : "playing" });
}

let lastPreview = performance.now();

export function updatePlay() {
	const current = playback();
	const now = performance.now();
	if (!current) editor.editView?.updateRenderComponents(Math.min(0.25, (now - lastPreview) / 1000));
	lastPreview = now;
	if (current?.state !== "playing") return;
	try {
		const session = current.session;
		session.update();
		if (session.nextScene) void startPlay(session.nextScene, session);
	} catch (error) {
		stopPlay();
		reportPlayError(error);
	}
}

export function stopPlay() {
	const current = playback();
	if (!current) return false;
	cancelPointerDrag();
	batch(() => {
		editor.restoreDocument();
		setPlayback(undefined);
		activateDockTab("editor-scene");
	});
	focusDockContent("editor-scene");
	current.session.stop();
	return true;
}
