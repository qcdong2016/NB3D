export interface BuildContext {
	readonly buildDir: string;
	readonly binDir: string;
	readonly dxcDir: string;
}

export type Phase = "before" | "after";
type Action = (context: BuildContext) => void | Promise<void>;
const commands: Record<Phase, Action[]> = { before: [], after: [] };

export function addCustomCommand(phase: Phase, action: Action): void {
	commands[phase].push(action);
}

export async function runCustomCommands(phase: Phase, context: BuildContext): Promise<void> {
	for (const action of commands[phase]) await action(context);
}
