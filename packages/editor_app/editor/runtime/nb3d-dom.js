export function installUi(native) {
	const kebab = name => name.replace(/[A-Z]/g, char => "-" + char.toLowerCase());
	const pointerEvents = new Set(["pointerdown", "pointermove", "pointerup", "pointercancel"]);
	const bubblingEvents = new Set(["click", "dblclick", "input", "change", "wheel", "keydown", ...pointerEvents]);
	const keyNames = { Up: "ArrowUp", Down: "ArrowDown", Left: "ArrowLeft", Right: "ArrowRight", Return: "Enter", "Keypad Enter": "Enter" };

	class UIEvent {
		constructor(type, target, deltaX = 0, deltaY = 0) {
			this.type = type;
			this.target = target;
			this.deltaY = deltaY;
			this.deltaX = deltaX;
			this.deltaMode = 0;
			this.defaultPrevented = false;
			this.currentTarget = null;
			this.propagationStopped = false;
		}

		stopPropagation() { this.propagationStopped = true; }
		preventDefault() {
			if (this.type === "wheel" || pointerEvents.has(this.type) || this.type === "keydown")
				this.defaultPrevented = true;
		}
	}

	class PointerEvent extends UIEvent {
		constructor(type, target, [clientX, clientY, button, ctrl, shift, alt, meta]) {
			super(type, target);
			Object.assign(this, { pointerId: 1, pointerType: "mouse", clientX, clientY, button, ctrlKey: !!ctrl,
				shiftKey: !!shift, altKey: !!alt, metaKey: !!meta });
		}
	}

	const listeners = new WeakMap();
	const styles = new WeakMap();

	Object.defineProperties(Object.getPrototypeOf(native.root), {
		style: {
			get() {
				let style = styles.get(this);
				if (!style) {
					style = {
						setProperty: (name, value) => this._setStyleProperty(kebab(name), value),
						removeProperty: name => this._setStyleProperty(kebab(name), ""),
					};
					styles.set(this, style);
				}
				return style;
			},
		},
		addEventListener: {
			value(type, listener) {
				let events = listeners.get(this);
				if (!events) listeners.set(this, events = new Map());
				let handlers = events.get(type);
				if (!handlers) events.set(type, handlers = new Set());
				handlers.add(listener);
			},
			writable: true,
			configurable: true,
		},
		removeEventListener: {
			value(type, listener) { listeners.get(this)?.get(type)?.delete(listener); },
			writable: true,
			configurable: true,
		},
		dispatchEvent: {
			value(event) {
				const path = [this];
				if (bubblingEvents.has(event.type))
					for (let node = this.parentNode; node; node = node.parentNode) path.push(node);
				for (const node of path) {
					event.currentTarget = node;
					const handlers = listeners.get(node)?.get(event.type);
					if (handlers) for (const listener of [...handlers]) listener(event);
					if (event.propagationStopped) break;
				}
				event.currentTarget = null;
				return !event.defaultPrevented;
			},
			writable: true,
			configurable: true,
		},
	});

	const document = {
		body: native.root,
		createElement: native.createElement,
		createTextNode: native.createTextNode,
		getElementById: native.getElementById,
		elementFromPoint: native.elementFromPoint,
		querySelector: native.querySelector,
		querySelectorAll: native.querySelectorAll,
	};

	function setInlineStyle(node, value) {
		if (value != null && typeof value === "object") {
			value = Object.entries(value).filter(([, item]) => item != null)
				.map(([name, item]) => kebab(name) + ":" + item).join(";");
		}
		node.setAttribute("style", value ?? "");
	}

	const solidHost = {
		createElement: document.createElement,
		createTextNode: document.createTextNode,
		replaceText: (node, value) => { node.textContent = value; },
		isTextNode: node => node.tagName === "#text",
		setProperty(node, name, value, previous) {
			if (/^on[A-Z]/.test(name)) {
				const type = name.slice(2).toLowerCase();
				if (typeof previous === "function") node.removeEventListener(type, previous);
				if (typeof value === "function") node.addEventListener(type, value);
			} else if (name === "style") setInlineStyle(node, value);
			else {
				const attribute = name === "className" ? "class" : name;
				if (value == null || value === false) node.removeAttribute(attribute);
				else node.setAttribute(attribute, value);
			}
		},
		insertNode: (parent, node, anchor) => { parent.insertBefore(node, anchor ?? null); },
		removeNode: (parent, node) => { parent.removeChild(node); },
		getParentNode: node => node.parentNode ?? undefined,
		getFirstChild: node => node.firstChild ?? undefined,
		getNextSibling: node => node.nextSibling ?? undefined,
	};

	// Solid Router resolves the client's in-memory locations without a browser URL object.
	globalThis.__nb3dUI = Object.freeze({
		document,
		loadFont: native.loadFont,
		setStyleSheet: native.setStyleSheet,
		createSolidRenderer: factory => factory(solidHost),
	});
	globalThis.__nb3dDispatch = (target, type, value) => {
		if (pointerEvents.has(type) || (type === "click" && value))
			return !target.dispatchEvent(new PointerEvent(type, target, value.split(" ").map(Number)));
		if (type === "keydown") {
			const event = new UIEvent(type, target);
			event.key = Object.hasOwn(keyNames, value) ? keyNames[value] : value;
			return !target.dispatchEvent(event);
		}
		const [x, y] = type === "wheel" ? value.split(" ").map(Number) : [];
		return !target.dispatchEvent(new UIEvent(type, target, x, y));
	};
}
