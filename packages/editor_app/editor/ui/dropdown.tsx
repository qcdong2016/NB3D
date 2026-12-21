import { t } from "../i18n";
import { text } from "../text";
import { createSignal, For, Show } from "solid-js";
import type { Element, KeyEvent } from "../runtime/nb3d-ui";
import { Popover } from "./popover";

interface Option<T extends string> {
	value: T;
	label: string;
	disabled?: boolean;
}

export function Dropdown<T extends string>(props: {
	label: string;
	value: T;
	options: readonly Option<T>[];
	onChange: (value: T) => void;
}) {
	const [open, setOpen] = createSignal(false);
	const [focused, setFocused] = createSignal<T>();
	const buttons = new Map<T, Element>();
	let trigger!: Element;

	const selectable = () => props.options.filter(option => !option.disabled);
	const dismiss = () => {
		setOpen(false);
		buttons.clear();
	};

	function show(last = false) {
		const options = selectable();
		const selected = options.find(option => option.value === props.value);
		const option = selected ?? (last ? options.at(-1) : options[0]);
		if (!option) return;
		setFocused(() => option.value);
		setOpen(true);
	}

	function navigate(event: KeyEvent, close: () => void) {
		if (event.key === "Tab") {
			close();
			return;
		}
		const options = selectable();
		if (!options.length) return;
		const current = options.findIndex(option => option.value === focused());
		let next: number;
		switch (event.key) {
		case "ArrowDown": next = (current + 1) % options.length; break;
		case "ArrowUp": next = current <= 0 ? options.length - 1 : current - 1; break;
		case "Home": next = 0; break;
		case "End": next = options.length - 1; break;
		default: return;
		}
		event.preventDefault();
		buttons.get(options[next].value)?.focus();
	}

	function focusOption(value: T) {
		setFocused(() => value);
		const button = buttons.get(value);
		const panel = button?.parentNode;
		if (!button || !panel) return;
		const row = button.getBoundingClientRect();
		const clip = panel.getBoundingClientRect();
		panel.scrollTop += Math.max(0, row.bottom - clip.bottom) + Math.min(0, row.top - clip.top);
	}

	return <>
		<button class="editor-dropdown-trigger" aria-label={props.label} aria-haspopup="listbox"
			aria-expanded={open() ? "true" : "false"} disabled={!selectable().length}
			ref={(element: Element) => { trigger = element; }} onClick={() => show()}
			onKeyDown={(event: KeyEvent) => {
				if (event.key !== "ArrowDown" && event.key !== "ArrowUp") return;
				event.preventDefault();
				show(event.key === "ArrowUp");
			}}>
			<span class="editor-dropdown-value">{props.options.find(option => option.value === props.value)?.label ?? t(text.selectAnOption)}</span>
			<span class="editor-dropdown-arrow" aria-hidden="true">{"\uF0D7"}</span>
		</button>
		<Show when={open()}>
			<Popover anchor={trigger} dismiss={dismiss} class="editor-dropdown" role="listbox" label={props.label}
				matchAnchorWidth initialFocus={() => {
					const value = focused();
					return value === undefined ? undefined : buttons.get(value);
				}} onKeyDown={navigate}>
				{close => <For each={props.options}>{option => (
					<button class={option.value === props.value ? "editor-dropdown-option on" : "editor-dropdown-option"}
						role="option" aria-selected={option.value === props.value ? "true" : "false"} disabled={option.disabled}
						ref={(node: Element) => { buttons.set(option.value, node); }}
						onFocus={() => focusOption(option.value)} onClick={() => {
							close();
							if (option.value !== props.value) props.onChange(option.value);
						}}>{option.label}</button>
				)}</For>}
			</Popover>
		</Show>
	</>;
}
