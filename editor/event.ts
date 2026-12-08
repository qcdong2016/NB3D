export interface Events {
	onScenePrepare: (width: number, height: number) => void;
	onUiEscape: () => boolean;
}

const handlers: { [K in keyof Events]?: Events[K][] } = {};

export function on<K extends keyof Events>(name: K, fn: Events[K]) {
	const listeners = (handlers[name] ??= []) as Events[K][];
	listeners.push(fn);
}

function emit<K extends keyof Events>(name: K, ...args: Parameters<Events[K]>) {
	let result: unknown;
	for (const fn of handlers[name] ?? [])
		result = (fn as (...args: Parameters<Events[K]>) => unknown)(...args);
	return result;
}

Object.assign(globalThis, { emit });
