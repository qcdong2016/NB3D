import { createSignal, For, Show, type JSX } from "solid-js";

export function DetailSection(props: { title: string; children: JSX.Element }) {
	const [open, setOpen] = createSignal(true);
	return (
		<div class="property-section editor-detail-section">
			<button class="editor-detail-heading" aria-expanded={open() ? "true" : "false"} onClick={() => setOpen(!open())}>
				<span class="editor-detail-arrow" aria-hidden="true">{open() ? "\uF0D7" : "\uF0DA"}</span>
				<span>{props.title}</span>
			</button>
			<Show when={open()} fallback={<div />}><div class="editor-detail-fields">{props.children}</div></Show>
		</div>
	);
}

export function PropertyRow(props: { label: string; children: JSX.Element }) {
	return <div class="editor-detail-row"><span class="editor-detail-label">{props.label}</span>
		<div class="editor-detail-value">{props.children}</div></div>;
}

export function BooleanField(props: { label: string; checked: boolean; onChange: (checked: boolean) => void }) {
	return <PropertyRow label={props.label}>
		<button class={props.checked ? "editor-checkbox editor-checkbox-checked" : "editor-checkbox"}
			role="checkbox" aria-label={props.label} aria-checked={props.checked ? "true" : "false"}
			onClick={() => props.onChange(!props.checked)}>
			<span aria-hidden="true">{props.checked ? "\uF00C" : ""}</span>
		</button>
	</PropertyRow>;
}

export function NumberInput(props: { label: string; read: () => number; write: (value: number) => boolean }) {
	const display = () => String(Number(props.read().toPrecision(7)));
	const [invalid, setInvalid] = createSignal(false);
	const commit = (input: { value: string }) => {
		const text = input.value.trim();
		if (text === display()) return;
		const value = Math.fround(Number(text));
		const accepted = text !== "" && Number.isFinite(value) && props.write(value);
		setInvalid(!accepted);
		if (accepted) input.value = display();
	};
	return <input class={invalid() ? "editor-detail-input editor-invalid" : "editor-detail-input"}
		aria-label={props.label} value={display()} onInput={() => setInvalid(false)}
		onChange={event => commit(event.currentTarget)} onBlur={event => commit(event.currentTarget)} />;
}

export const axes = ["x", "y", "z"] as const;
export type Axis = typeof axes[number];

export function VectorProperty(props: { label: string; read: () => Vector3; write: (value: Vector3) => boolean }) {
	return <PropertyRow label={props.label}>
		<For each={axes}>{axis => (
			<div class="editor-vector-axis">
				<span class={`editor-axis-label editor-axis-${axis}`}>{axis.toUpperCase()}</span>
				<NumberInput label={props.label + " " + axis.toUpperCase()} read={() => props.read()[axis]} write={number => {
					const current = props.read();
					const vector = new Vector3(current.x, current.y, current.z);
					vector[axis] = number;
					return props.write(vector);
				}} />
			</div>
		)}</For>
	</PropertyRow>;
}
