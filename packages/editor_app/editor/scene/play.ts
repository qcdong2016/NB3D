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

type UpdatePlay = typeof import("*.node").default.updatePlay;
type Contact = Parameters<UpdatePlay>[3];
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

	constructor(readonly root: Node, readonly camera: Camera) {
		[this.views, this.setViews] = createSignal<ScriptInstance[]>([]);
		this.viewport.preparePlay(root, camera);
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
		this.viewport.startPlay();
		this.mount(instances);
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

	update(tick: UpdatePlay) {
		if (this.uiError) throw this.uiError;
		tick(this.viewport, this.fixedUpdate, this.frameUpdate, this.contact);
		this.checkScene();
	}

	private readonly fixedUpdate = (dt: number) => this.updateScripts("onFixedUpdate", dt);
	private readonly frameUpdate = (dt: number) => this.updateScripts("onUpdate", dt);

	private updateScripts(method: "onFixedUpdate" | "onUpdate", dt: number) {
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
		catch (error) { reportPlayError(error, instance.source + ".onExit"); }
	}

	stop(transition = false) {
		this.viewport.stopPlay(transition);
		try {
			for (const instance of [...this.active.values()].reverse()) this.exit(instance);
		} finally {
			this.viewport.releasePlay();
		}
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
	session.viewport.setPlayPaused(state === "playing");
	if (state === "paused") focusDockContent("editor-game");
	setPlayback({ session, state: state === "playing" ? "paused" : "playing" });
}

export function updatePlay(tick: UpdatePlay) {
	const current = playback();
	if (!current && editor.editView) tick(editor.editView);
	if (current?.state !== "playing") return;
	try {
		const session = current.session;
		session.update(tick);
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
