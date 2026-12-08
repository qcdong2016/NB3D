const order: string[] = [];
const closers = new Map<string, () => void>();

export function showWindow(id: string, close: () => void): void {
	closers.set(id, close);
	const i = order.indexOf(id);
	if (i >= 0) order.splice(i, 1);
	order.push(id);
}

export function hideWindow(id: string): void {
	closers.delete(id);
	const i = order.indexOf(id);
	if (i >= 0) order.splice(i, 1);
}

export function activateWindow(id: string): void {
	const i = order.indexOf(id);
	if (i < 0) return;
	order.splice(i, 1);
	order.push(id);
}

export function closeTop(): boolean {
	const id = order[order.length - 1];
	if (!id) return false;
	const close = closers.get(id);
	order.pop();
	closers.delete(id);
	close?.();
	return true;
}

export function closeAll(): void {
	for (const id of [...order].reverse()) {
		const close = closers.get(id);
		const i = order.indexOf(id);
		if (i >= 0) order.splice(i, 1);
		closers.delete(id);
		close?.();
	}
}
