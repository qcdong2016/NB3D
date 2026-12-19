import { registerAssetImporter, registerProjectImportInput } from "../../core/editor/assets/importers";
import { registerResourcePreview } from "../../core/editor/assets/previews";
import { audioPreview } from "../../audio/editor/preview";
import { audioImporter } from "../../audio/editor/importer";
import { gltfImporter } from "../../import_gltf/editor/importer";
import { objImporter } from "../../import_obj/editor/importer";
import { slangImporter } from "../../import_slang/editor/importer";
import { isShaderSource } from "../../import_slang/editor/slang";
import "../../core/editor/inspector/lod-inspector";
import "../../core/editor/inspector/particle-inspector";
import "../../terrain/editor/scene";
import "../../terrain/editor/terrain-section";

registerAssetImporter(["wav", "ogg"], audioImporter);
registerResourcePreview("audio", audioPreview);
registerAssetImporter(["gltf", "glb"], gltfImporter);
registerAssetImporter(["obj"], objImporter);
registerAssetImporter(["slang"], slangImporter);
registerProjectImportInput(isShaderSource);

export * from "../../core/editor/main";

export { configureSlang } from "../../import_slang/editor/slang";
