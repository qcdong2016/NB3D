import { Show } from "solid-js";
import { basename } from "./assets/files";
import { selectedAssetEntry } from "./project";

export function AssetDetails() {
	return (
		<Show when={selectedAssetEntry()} keyed fallback={<span class="editor-hint">选择资源查看详情</span>}>{entry => (
			<div class="asset-details" id="asset-details">
				<Show when={entry.imported?.kind === "texture" && entry.artifact ? entry.imported : undefined}>{imported => {
					const scale = Math.min(84 / imported().width, 60 / imported().height);
					return <img class="asset-preview" src={entry.artifact!} alt=""
						style={{ width: (imported().width * scale) + "px", height: (imported().height * scale) + "px" }} />;
				}}</Show>
				<div class="asset-fields">
						<span>{basename(entry.path)}</span>
					<span>{entry.importer}</span>
					<Show when={entry.imported}>{result => {
						const info = result();
						if (info.kind === "shader") return <span>{info.entries} 个 shader 入口</span>;
						return <span>{info.kind === "mesh"
							? `${info.triangles} 个三角形 · ${info.vertices} 个顶点 · ${info.subMeshes} 个子网格`
							: `${info.width} × ${info.height} · ${info.format}`}</span>;
					}}</Show>
					<Show when={entry.guid}><span id="asset-guid">{entry.guid}</span></Show>
					<Show when={entry.error}><span class="editor-error">{entry.error}</span></Show>
				</div>
			</div>
		)}</Show>
	);
}
