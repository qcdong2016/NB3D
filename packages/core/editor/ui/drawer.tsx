import { clearInterval, setInterval } from "node:timers";
import { createEffect, createSignal, on, onCleanup, Show, type JSX } from "solid-js";
import { t } from "../i18n";
import { text } from "../text";
import { MenuOverlay } from "../menu";

interface DrawerProps {
	id: string;
	open: boolean;
	title: string;
	onClose: () => void;
	onClosed?: () => void;
	side?: "left" | "right";
	width?: number;
	children: JSX.Element;
}

const duration = 220;

export function Drawer(props: DrawerProps) {
	const [progress, setProgress] = createSignal(0);
	const width = () => props.width ?? 360;
	const closeButton = () => props.id + "-close";
	const backdrop = () => "#000000" + Math.round(150 * progress()).toString(16).padStart(2, "0");

	createEffect(on(() => props.open, (open, wasOpen) => {
		const target = open ? 1 : 0;
		const start = progress();
		if (start === target) {
			if (wasOpen && !open) props.onClosed?.();
			return;
		}

		const started = performance.now();
		const time = duration * Math.abs(target - start);
		const timer = setInterval(() => {
			const elapsed = Math.min((performance.now() - started) / time, 1);
			const eased = target ? 1 - (1 - elapsed) ** 3 : elapsed ** 2;
			setProgress(start + (target - start) * eased);
			if (elapsed === 1) {
				clearInterval(timer);
				if (!target) props.onClosed?.();
			}
		}, 16);
		onCleanup(() => clearInterval(timer));
	}));

	return <Show when={props.open || progress() > 0}>
		<MenuOverlay dismiss={() => { if (props.open) props.onClose(); }}
			backdropStyle={{ "background-color": backdrop() }} initialFocus={closeButton()}>
			<div id={props.id} class="editor-drawer" role="dialog" aria-modal="true" aria-label={props.title}
				style={{ width: width() + "px", [props.side ?? "left"]: ((progress() - 1) * width()) + "px" }}>
				<div class="editor-drawer-header">
					<span class="editor-drawer-title">{props.title}</span>
					<button id={closeButton()} class="editor-drawer-close" disabled={!props.open}
						aria-label={t(text.close)} title={t(text.close)} onClick={props.onClose}>{"\uF00D"}</button>
				</div>
				<div class="editor-drawer-body">{props.children}</div>
			</div>
		</MenuOverlay>
	</Show>;
}
