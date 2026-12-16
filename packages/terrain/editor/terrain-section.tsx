import { editor, inspected } from "../../core/editor/scene/editor-scene";
import { TerrainInspector } from "./terrain";
import { registerInspectorSection } from "../../core/editor/inspector/sections";

registerInspectorSection("Terrain", props => {
	const terrain = props.component as Terrain;
	return <TerrainInspector node={props.node} terrain={terrain}
		trackTransform={() => inspected()?.transform.track()} onEdit={props.onEdit}
		focus={() => editor.focusTerrain(props.node, terrain)}
		initialize={() => editor.initializeTerrain(props.node, terrain)} />;
});
