import { createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import { on } from "./event";
import type { Element } from "./vibe-ui";

interface MenuItem {
	id: string;
	label: string;
	icon?: string;
	run: () => void;
	disabled?: () => boolean;
}

export interface MenuGroup {
	id: string;
	label: string;
	items: readonly MenuItem[];
}

let dismissOverlay: (() => void) | undefined;

export function EditorOverlayHost() {
	return <div id="editor-overlays" class="editor-overlays" />;
}
on("onUiEscape", () => {
	if (!dismissOverlay) return false;
	dismissOverlay();
	return true;
});

// Mount after the floating windows so menus can overlap docked panels.
export function MenuOverlay(props: { dismiss: () => void; modal?: boolean; initialFocus?: string; children: JSX.Element }) {
	const dismiss = () => props.dismiss();
	const overlay = (
		<div class="menu-overlay">
			<div class={props.modal ? "menu-backdrop menu-backdrop-modal" : "menu-backdrop"}
				onPointerDown={dismiss} />
			{props.children}
		</div>
	) as unknown as Element;
	onMount(() => {
		const host = globalThis.__vibeUI.document.getElementById("editor-overlays");
		if (!host) return;
		host.appendChild(overlay);
		dismissOverlay = dismiss;
		if (props.initialFocus) globalThis.__vibeUI.document.getElementById(props.initialFocus)?.focus();
		onCleanup(() => {
			if (dismissOverlay === dismiss) dismissOverlay = undefined;
			host.removeChild(overlay);
		});
	});
	return null;
}

export function MenuBar(props: { menus: readonly MenuGroup[] }) {
	const [open, setOpen] = createSignal<{ menu: MenuGroup; left: number; top: number; trigger: Element }>();
	const close = () => {
		const trigger = open()?.trigger;
		setOpen(undefined);
		trigger?.focus();
	};
	return (
		<div id="editor-menu-bar" class="menu-bar" role="menubar">
			<For each={props.menus}>{menu => (
				<button id={menu.id} class={open()?.menu === menu ? "menu-trigger menu-trigger-open" : "menu-trigger"}
					aria-haspopup="menu" aria-expanded={open()?.menu === menu ? "true" : "false"}
					onClick={event => {
						const trigger = event.currentTarget as unknown as Element;
						const anchor = trigger.getBoundingClientRect();
						const host = globalThis.__vibeUI.document.getElementById("editor-overlays")?.getBoundingClientRect();
						setOpen({ menu, trigger, left: anchor.x - (host?.x ?? 0), top: anchor.bottom - (host?.y ?? 0) });
					}}>{menu.label}</button>
			)}</For>
			<Show when={open()} keyed>{popup => (
				<MenuOverlay dismiss={close} initialFocus={popup.menu.items[0]?.id}>
					<div id="editor-menu-popup" class="menu-popup" role="menu"
						style={{ left: popup.left + "px", top: popup.top + "px" }}>
						<For each={popup.menu.items}>{item => (
							<button id={item.id} class="menu-item" role="menuitem" disabled={item.disabled?.()} onClick={() => {
								close();
								item.run();
							}}>
								<Show when={item.icon}><span class="menu-item-icon" aria-hidden="true">{item.icon}</span></Show>
								<span>{item.label}</span>
							</button>
						)}</For>
					</div>
				</MenuOverlay>
			)}</Show>
		</div>
	);
}
