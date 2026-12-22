declare module "nb3d:script" {
	export interface ScriptContext {
		readonly node: Node;
		readonly input: InputContext;
		readonly root: Node;
		readonly renderSettings: RenderSettings;
		readonly camera: Camera;
		/** Attach a fresh prefab to the given parent (the scene root by default), including its scripts. */
		instantiatePrefab(reference: `uid://${string}` | `res://${string}`, parent?: Node): Promise<Node>;
		/** Switch game scenes after this frame. The project's startup scene is unchanged. */
		openScene(reference: `uid://${string}` | `res://${string}`): void;
	}

	export interface GameScript {
		onStart?(context: ScriptContext): void;
		/** Mount a SolidJS component over the game viewport for the lifetime of this script. */
		render?(context: ScriptContext): import("solid-js").JSX.Element;
		/** Elapsed seconds since the last update, excluding time spent paused. */
		onUpdate?(deltaTime: number, context: ScriptContext): void;
		/** Called at a fixed 60 Hz before each physics simulation step. */
		onFixedUpdate?(fixedDeltaTime: number, context: ScriptContext): void;
		onCollisionEnter?(other: Node, context: ScriptContext): void;
		onCollisionExit?(other: Node, context: ScriptContext): void;
		onTriggerEnter?(other: Node, context: ScriptContext): void;
		onTriggerExit?(other: Node, context: ScriptContext): void;
		onExit?(context: ScriptContext): void;
	}

	interface PropertyOptions {
		label?: string;
		description?: string;
		readOnly?: boolean;
		min?: number;
		max?: number;
		step?: number;
	}

	type Constructor = abstract new (...args: never[]) => object;
	type FieldValue<Type extends Constructor> =
		Type extends NumberConstructor ? number :
		Type extends BooleanConstructor ? boolean :
		Type extends StringConstructor ? string :
		Type extends typeof Vector2 | typeof Vector3 | typeof Vector4 | typeof Color ? InstanceType<Type> :
		InstanceType<Type> | null;

	export function NB3DComponent(options?: { label?: string }):
		(value: Function, context: ClassDecoratorContext) => void;

	export function NB3DProperty<Type extends Constructor>(type: Type, options?: PropertyOptions):
		<This, Value extends FieldValue<NoInfer<Type>>>(value: undefined, context: ClassFieldDecoratorContext<This, Value>) => void;
}
