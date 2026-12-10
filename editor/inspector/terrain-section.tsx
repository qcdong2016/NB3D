import { editor, transformRevision } from "../scene/editor-scene";
import { TerrainInspector } from "../scene/terrain";
import { registerInspectorSection } from "./sections";

registerInspectorSection("Terrain", props => {
	const terrain = props.component as Terrain;
	return <TerrainInspector node={props.node} terrain={terrain}
		transformRevision={transformRevision()} onEdit={props.onEdit}
		focus={() => editor.focusTerrain(props.node, terrain)}
		initialize={() => editor.initializeTerrain(props.node, terrain)} />;
});
