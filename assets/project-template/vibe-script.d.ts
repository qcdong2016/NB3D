declare module "vibe:script" {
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

	export function VibeComponent(options?: { id?: string; label?: string }):
		(value: Function, context: ClassDecoratorContext) => void;

	export function VibeProperty<Type extends Constructor>(type: Type, options?: PropertyOptions):
		<This, Value extends FieldValue<NoInfer<Type>>>(value: undefined, context: ClassFieldDecoratorContext<This, Value>) => void;
}
