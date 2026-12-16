import { t } from "../i18n";
import { createSignal, For, onCleanup, onMount, Show, type JSX } from "solid-js";
import type { Element } from "../runtime/vibe-ui";
import type { MenuGroup } from "./registry";

const overlays: (() => void)[] = [];
export const hasActiveOverlay = () => overlays.length > 0;

export function OverlayHost() {
	return <div id="editor-overlays" class="editor-overlays" />;
}
export function dismissActiveOverlay() {
	const dismiss = overlays.at(-1);
	if (!dismiss) return false;
	dismiss();
	return true;
}

export function MenuOverlay(props: {
	dismiss: () => void;
	modal?: boolean;
	backdropStyle?: JSX.CSSProperties;
	initialFocus?: string;
	onOpen?: () => void;
	children: JSX.Element;
}) {
	const dismiss = () => props.dismiss();
	const overlay = (
		<div class="menu-overlay">
			<div class={props.modal ? "menu-backdrop menu-backdrop-modal" : "menu-backdrop"}
				style={props.backdropStyle} onPointerDown={dismiss} />
			{props.children}
		</div>
	) as unknown as Element;
	onMount(() => {
		const host = globalThis.__vibeUI.document.getElementById("editor-overlays");
		if (!host) return;
		host.appendChild(overlay);
		overlays.push(dismiss);
		if (props.initialFocus) globalThis.__vibeUI.document.getElementById(props.initialFocus)?.focus();
		onCleanup(() => {
			overlays.splice(overlays.indexOf(dismiss), 1);
			host.removeChild(overlay);
		});
		props.onOpen?.();
	});
	return null;
}

export function MenuBar(props: { menus: readonly MenuGroup[]; disabled?: boolean }) {
	const [open, setOpen] = createSignal<{ menu: MenuGroup; left: number; top: number; trigger: Element }>();
	const close = () => {
		const trigger = open()?.trigger;
		setOpen(undefined);
		trigger?.focus();
	};
	return (
		<div id="editor-menu-bar" class="menu-bar" role="menubar">
			<For each={props.menus}>{menu => (
				<button id={menu.id} disabled={props.disabled} class={open()?.menu === menu ? "menu-trigger menu-trigger-open" : "menu-trigger"}
					aria-haspopup="menu" aria-expanded={open()?.menu === menu ? "true" : "false"}
					onClick={event => {
						const trigger = event.currentTarget as unknown as Element;
						const anchor = trigger.getBoundingClientRect();
						const host = globalThis.__vibeUI.document.getElementById("editor-overlays")?.getBoundingClientRect();
						setOpen({ menu, trigger, left: anchor.x - (host?.x ?? 0), top: Math.max(4, anchor.bottom - (host?.y ?? 0)) });
					}}>{t(menu.label)}</button>
			)}</For>
			<Show when={open()} keyed>{popup => (
				<MenuOverlay dismiss={close} initialFocus={popup.menu.items[0]?.id}>
					<div id="editor-menu-popup" class="menu-popup editor-menu-popup" role="menu"
						style={{ left: popup.left + "px", top: popup.top + "px" }}>
						<For each={popup.menu.items}>{item => (
							<button id={item.id} class="menu-item" role="menuitem" disabled={item.disabled?.()} onClick={() => {
								close();
								item.run();
							}}>
								<span class="menu-item-icon" aria-hidden="true">{item.icon ?? ""}</span>
								<span class="menu-item-label">{t(item.label)}</span>
							</button>
						)}</For>
					</div>
				</MenuOverlay>
			)}</Show>
		</div>
	);
}
