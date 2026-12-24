import { registerAssetImporter, registerProjectImportInput } from "./assets/importers";
import { registerResourcePreview } from "./assets/previews";
import { audioPreview } from "../../audio/editor/preview";
import { audioImporter } from "../../audio/editor/importer";
import { gltfImporter } from "../../import_gltf/editor/importer";
import { objImporter } from "../../import_obj/editor/importer";
import { slangImporter } from "../../import_slang/editor/importer";
import { isShaderSource } from "../../import_slang/editor/slang";
import { textureImporter } from "../../core/editor/assets/texture-importer";
import "../../core/editor/assets/resource-previews";
import "../../core/editor/scene/components";
import "../../core/editor/scene/component-gizmos";
import "../../core/editor/inspector/lod-inspector";
import "../../core/editor/inspector/material-inspector";
import "../../core/editor/inspector/texture-inspector";
import "../../particles/editor/gizmos";
import "../../particles/editor/scene";
import "../../particles/editor/particle-inspector";
import "../../physics/editor/gizmos";
import "../../terrain/editor/scene";
import "../../terrain/editor/terrain-section";

registerAssetImporter(["png", "bmp", "tga", "jpg", "jpeg", "hdr"], textureImporter);
registerAssetImporter(["wav", "ogg"], audioImporter);
registerResourcePreview("audio", audioPreview);
registerAssetImporter(["gltf", "glb"], gltfImporter);
registerAssetImporter(["obj"], objImporter);
registerAssetImporter(["slang"], slangImporter);
registerProjectImportInput(isShaderSource);

export * from "./main";

export { configureSlang } from "../../import_slang/editor/slang";
