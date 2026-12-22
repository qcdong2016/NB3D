export interface PointerEvent {
	readonly target: Element;
	readonly pointerId: number;
	readonly button: number;
	readonly ctrlKey: boolean;
	readonly shiftKey: boolean;
	readonly altKey: boolean;
	readonly metaKey: boolean;
	readonly clientX: number;
	readonly clientY: number;
	preventDefault(): void;
	stopPropagation(): void;
}

export interface KeyEvent {
	readonly key: string;
	preventDefault(): void;
}

export interface Element {
	readonly tagName: string;
	readonly parentNode: Element | null;
	readonly nextSibling: Element | null;
	id: string;
	className: string;
	value: string;
	scrollTop: number;
	readonly clientHeight: number;
	readonly scrollHeight: number;
	textContent: string;
	readonly style: {
		setProperty(name: string, value: string): void;
	};
	focus(): void;
	setViewport(viewport?: Viewport): void;
	appendChild(child: Element): Element;
	removeChild(child: Element): Element;
	getBoundingClientRect(): {
		x: number; y: number; width: number; height: number;
		left: number; top: number; right: number; bottom: number;
	};
	setPointerCapture(pointerId: number): void;
	releasePointerCapture(pointerId: number): void;
	addEventListener(type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", listener: (event: PointerEvent) => void): void;
	addEventListener(type: string, listener: () => void): void;
	removeEventListener(type: "pointerdown" | "pointermove" | "pointerup" | "pointercancel", listener: (event: PointerEvent) => void): void;
	removeEventListener(type: string, listener: () => void): void;
	scrollTo(options: { left?: number; top?: number }): void;
}

declare global {
	var __nb3dUI: {
		readonly document: {
			body: Element;
			getElementById(id: string): Element | null;
			elementFromPoint(x: number, y: number): Element | null;
		};
		loadFont(family: string, path: string): boolean;
		setStyleSheet(source: string): void;
		createSolidRenderer<T>(factory: (options: import("solid-js/universal").RendererOptions<Element>) => T): T;
	};
}

declare module "solid-js" {
	namespace JSX {
		interface CSSProperties {
			"background-gradient"?: string;
			"background-graph"?: string;
		}
		interface IntrinsicElements {
			"ui-canvas": IntrinsicElements["div"];
		}
	}
}
