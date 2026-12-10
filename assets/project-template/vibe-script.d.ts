declare module "vibe:script" {
	export type ScriptValue = string | number | boolean;

	export function VibeComponent(options?: { id?: string; label?: string }):
		(value: Function, context: ClassDecoratorContext) => void;

	export function VibeProperty(value: ScriptValue, options?: { label?: string }):
		<This, Value extends ScriptValue>(value: undefined, context: ClassFieldDecoratorContext<This, Value>) => void;
}
