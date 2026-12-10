import type { AssetEntry } from "./database";
import type { Element } from "../runtime/vibe-ui";

export type AssetDropFeedback = "accepted" | "rejected" | undefined;

type DropTarget = {
	accepts: (entry: AssetEntry) => boolean;
	drop: (entry: AssetEntry) => void;
	feedback: (state: AssetDropFeedback) => void;
};

const targets = new WeakMap<Element, DropTarget>();
let hovered: DropTarget | undefined;

export function clearAssetDrop() {
	hovered?.feedback(undefined);
	hovered = undefined;
}

export function registerAssetDrop(node: Element, target: DropTarget) {
	targets.set(node, target);
	return () => {
		if (hovered === target) clearAssetDrop();
		targets.delete(node);
	};
}

export function findAssetDrop(entry: AssetEntry, x: number, y: number) {
	for (let node = globalThis.__vibeUI.document.elementFromPoint(x, y); node; node = node.parentNode) {
		const target = targets.get(node);
		if (!target) continue;
		if (target !== hovered) clearAssetDrop();
		hovered = target;
		const accepted = Boolean((entry.imported || entry.material) && target.accepts(entry));
		target.feedback(accepted ? "accepted" : "rejected");
		return accepted ? () => target.drop(entry) : undefined;
	}
	clearAssetDrop();
}
