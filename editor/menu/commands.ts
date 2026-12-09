import {
	editor, hasDocument, hasPrefabs, hasProject, openFolderDialog, openImportDialog, openPrefabDialog,
	openSceneDialog, returnToProjects,
} from "../index";
import { refreshAssets } from "../project";
import { VibeMenu } from "./registry";

class FileMenus {
	@VibeMenu("File/新建 Prefab", { icon: "\uF0FE" })
	static newPrefab() { editor.newPrefab(); }

	@VibeMenu("File/打开 Prefab…", { icon: "\uF1B3", disabled: () => !hasPrefabs() })
	static openPrefab() { openPrefabDialog(); }

	@VibeMenu("File/预览场景…", { icon: "\uF07C" })
	static openScene() { openSceneDialog(); }

	@VibeMenu("File/关闭", { icon: "\uF00D", disabled: () => !hasDocument() })
	static closeDocument() { editor.closeDocument(); }

	@VibeMenu("File/导入贴图…", { icon: "\uF03E", disabled: () => !hasProject() })
	static importTexture() { openImportDialog(); }

	@VibeMenu("File/新建资源文件夹…", { icon: "\uF07B", disabled: () => !hasProject() })
	static newFolder() { openFolderDialog(); }

	@VibeMenu("File/刷新资源库", { icon: "\uF021", disabled: () => !hasProject() })
	static refresh() { refreshAssets(); }

	@VibeMenu("File/项目列表", { icon: "\uF060" })
	static projects() { returnToProjects(); }
}
