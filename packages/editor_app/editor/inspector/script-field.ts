import { createMemo, createSignal, onCleanup } from "solid-js";

// A script can share a vector between several fields and mutate it in place.
// Forward writes to the native setters so aliases and object identity survive.
const vectors = new WeakMap<object, { users: number; track: () => void; release: () => void }>();

function observeVector(value: unknown) {
	const keys = value instanceof Vector2 ? "xy" : value instanceof Vector3 ? "xyz" :
		value instanceof Vector4 ? "xyzw" : value instanceof Color ? "rgba" : undefined;
	if (!keys || !value || typeof value !== "object" || !Object.isExtensible(value)) return;
	let watch = vectors.get(value);
	if (!watch) {
		const [track, notify] = createSignal<void>(undefined, { equals: false });
		const restore: (() => void)[] = [];
		for (const key of keys) {
			const native = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(value), key);
			if (Object.hasOwn(value, key) || !native?.get || !native.set) continue;
			const set = (next: number) => {
				native.set!.call(value, next);
				notify();
			};
			Object.defineProperty(value, key, { configurable: true, get: native.get, set });
			restore.push(() => {
				const current = Object.getOwnPropertyDescriptor(value, key);
				if (current?.configurable && current.set === set) Reflect.deleteProperty(value, key);
			});
		}
		watch = { users: 0, track, release: () => restore.forEach(reset => reset()) };
		vectors.set(value, watch);
	}
	watch.users++;
	onCleanup(() => {
		if (--watch.users === 0) {
			watch.release();
			vectors.delete(value);
		}
	});
	return watch.track;
}

// Only the selected script's reflected fields are observed. Keep the actual
// instance as 'this' for private fields and restore the descriptor on deselect.
export function observeField(instance: object, key: string) {
	const descriptor = Object.getOwnPropertyDescriptor(instance, key);
	if (descriptor ? !descriptor.configurable || !descriptor.writable : key in instance || !Object.isExtensible(instance))
		return () => Reflect.get(instance, key);
	let current = descriptor?.value;
	let assigned = false;
	const [read, publish] = createSignal<unknown>(current);
	const get = () => current;
	Object.defineProperty(instance, key, {
		configurable: true, enumerable: descriptor?.enumerable ?? true, get,
		set(value) {
			assigned = true;
			current = value;
			publish(() => value);
		},
	});
	onCleanup(() => {
		const active = Object.getOwnPropertyDescriptor(instance, key);
		if (!active?.configurable || active.get !== get) return;
		if (!descriptor && !assigned) Reflect.deleteProperty(instance, key);
		else Object.defineProperty(instance, key, { writable: true, ...descriptor, value: current });
	});
	const vector = createMemo(() => observeVector(read()));
	return () => {
		vector()?.();
		return read();
	};
}
