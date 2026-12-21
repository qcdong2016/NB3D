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

export interface MenuEntry {
	id?: string;
	label: JSX.Element;
	icon?: string;
	shortcut?: string;
	disabled?: boolean;
	separatorBefore?: boolean;
	run?: () => void;
	children?: readonly MenuEntry[];
}

export function MenuList(props: {
	id?: string;
	ariaLabel?: string;
	items: readonly MenuEntry[];
	left: number;
	top: number;
	width?: number;
	maxHeight?: number;
	class?: string;
	select?: () => void;
}) {
	const [submenu, setSubmenu] = createSignal<{ item: MenuEntry; left: number; top: number }>();
	const width = () => props.width ?? 256;
	const bounds = () => globalThis.__vibeUI.document.getElementById("editor-overlays")?.getBoundingClientRect();
	const menuHeight = () => props.items.length * 32 +
		props.items.filter(item => item.separatorBefore).length * 10 + 12;
	const maxHeight = () => {
		const available = Math.max(0, (bounds()?.height ?? props.maxHeight ?? 420) - 8);
		return Math.min(props.maxHeight ?? available, available);
	};
	const top = () => {
		const height = bounds()?.height ?? maxHeight();
		const visibleHeight = Math.min(menuHeight(), maxHeight());
		return Math.max(0, Math.min(props.top, height - visibleHeight - 4));
	};
	function hover(item: MenuEntry, element: Element) {
		if (item.disabled || !item.children?.length) {
			setSubmenu(undefined);
			return;
		}
		const rects = bounds();
		const rect = element.getBoundingClientRect();
		if (!rects) return;
		const separators = item.children.filter(child => child.separatorBefore).length;
		const height = Math.min(maxHeight(), item.children.length * 32 + separators * 10 + 12);
		const right = rect.right - rects.left;
		setSubmenu({
			item,
			left: right + width() + 4 <= rects.width ? right + 4 : Math.max(0, rect.left - rects.left - width() - 4),
			top: Math.max(0, Math.min(rect.top - rects.top, rects.height - height - 4)),
		});
	}
	return <>
		<div id={props.id} aria-label={props.ariaLabel} class={`menu-popup ${props.class ?? ""}`} role="menu" style={{ left: props.left + "px", top: top() + "px",
			"max-height": maxHeight() + "px" }}>
			<For each={props.items}>{item => <>
				<Show when={item.separatorBefore}><div class="menu-separator" role="separator" /></Show>
				<button id={item.id} class="menu-item" role="menuitem" disabled={item.disabled}
					aria-haspopup={item.children?.length ? "menu" : undefined}
					aria-expanded={item.children?.length ? submenu()?.item === item ? "true" : "false" : undefined}
					onMouseEnter={event => hover(item, event.currentTarget as unknown as Element)}
					onClick={event => {
						if (item.children?.length) hover(item, event.currentTarget as unknown as Element);
						else { props.select?.(); item.run?.(); }
					}}>
					<Show when={item.icon}><span class="menu-item-icon" aria-hidden="true">{item.icon}</span></Show>
					<span class="menu-item-label">{item.label}</span>
					<Show when={item.shortcut}><span class="menu-shortcut">{item.shortcut}</span></Show>
					<Show when={item.children?.length}><span class="menu-submenu-arrow" aria-hidden="true">{"\uF105"}</span></Show>
				</button>
			</>}</For>
		</div>
		<Show when={submenu()} keyed>{popup => (
			<MenuList items={popup.item.children ?? []} left={popup.left} top={popup.top} width={width()}
				maxHeight={props.maxHeight} class={props.class} select={props.select} />
		)}</Show>
	</>;
}

export function MenuBar(props: { menus: readonly MenuGroup[]; disabled?: boolean }) {
	const [open, setOpen] = createSignal<{ menu: MenuGroup; left: number; top: number; trigger: Element }>();
	const close = () => {
		const trigger = open()?.trigger;
		setOpen(undefined);
		trigger?.focus();
	};
	function show(menu: MenuGroup, trigger: Element) {
		const anchor = trigger.getBoundingClientRect();
		const host = globalThis.__vibeUI.document.getElementById("editor-overlays")?.getBoundingClientRect();
		setOpen({ menu, trigger, left: anchor.x - (host?.x ?? 0), top: Math.max(4, anchor.bottom - (host?.y ?? 0)) });
	}
	const entries = (items: readonly MenuGroup["items"][number][]): MenuEntry[] => items.map(item => ({
		id: item.id,
		label: t(item.label),
		icon: item.icon,
		shortcut: item.shortcut,
		separatorBefore: item.separatorBefore,
		disabled: item.disabled?.(),
		run: item.run,
		children: item.children ? entries(item.children) : undefined,
	}));
	return (
		<div id="editor-menu-bar" class="menu-bar" role="menubar">
			<For each={props.menus}>{menu => (
				<button id={menu.id} disabled={props.disabled} class={open()?.menu === menu ? "menu-trigger menu-trigger-open" : "menu-trigger"}
					aria-haspopup="menu" aria-expanded={open()?.menu === menu ? "true" : "false"}
					onMouseEnter={event => {
						if (open()) show(menu, event.currentTarget as unknown as Element);
					}}
					onClick={event => {
						if (open()?.menu === menu) close();
						else show(menu, event.currentTarget as unknown as Element);
					}}>{t(menu.label)}</button>
			)}</For>
			<Show when={open()} keyed>{popup => (
				<MenuOverlay dismiss={close} initialFocus={popup.menu.items[0]?.id}>
					<MenuList left={popup.left} top={popup.top} width={256} class="editor-menu-popup"
						id="editor-menu-popup" items={entries(popup.menu.items)}
						maxHeight={Math.max(0, (globalThis.__vibeUI.document.getElementById("editor-overlays")?.getBoundingClientRect().height ?? 500) - 8)}
						select={close} />
				</MenuOverlay>
			)}</Show>
		</div>
	);
}
