import { t } from "../i18n";
import { text } from "../text";
import type { JSX } from "solid-js";
import type { AssetEntry } from "./database";
import type { ImportInfo } from "./importers";
import type { IndexedModelSubasset } from "../../../core/editor/assets/model-info";
import { PreviewLayout } from "./preview-layout";

export function defaultPreview(entry: AssetEntry) {
	return <PreviewLayout entry={entry} />;
}

function scriptPreview(entry: AssetEntry) {
	const info = entry.imported;
	if (info?.kind !== "script") return defaultPreview(entry);
	return <PreviewLayout entry={entry} type={t(text.scriptResource)}><span>{info.component?.label ?? t(text.scriptResource)}</span></PreviewLayout>;
}

type ResourceKind = ImportInfo["kind"] | IndexedModelSubasset["kind"];
type ResourcePreview = (entry: AssetEntry, subasset?: IndexedModelSubasset) => JSX.Element;

const previews = new Map<ResourceKind, ResourcePreview>([
	["script", scriptPreview],
]);

export function registerResourcePreview(kind: ResourceKind, preview: ResourcePreview) {
	previews.set(kind, preview);
}

export function resourcePreview(entry: AssetEntry, subasset?: IndexedModelSubasset) {
	const kind = subasset?.kind ?? (entry.material ? "material" : entry.imported?.kind);
	return (kind ? previews.get(kind) ?? defaultPreview : defaultPreview)(entry, subasset);
}
