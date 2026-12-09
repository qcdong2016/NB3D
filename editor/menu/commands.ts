import { createMenuRegistry } from "./registry";

interface EditorMenuActions {
	newPrefab: () => void;
	newScene: () => void;
	saveDocument: () => void;
	canSaveDocument: () => boolean;
	canInstantiatePrefab: () => boolean;
	instantiatePrefab: () => void;
	hasPrefabs: () => boolean;
	openPrefabDialog: () => void;
	openSceneDialog: () => void;
	hasDocument: () => boolean;
	closeDocument: () => void;
	hasProject: () => boolean;
	openImportDialog: () => void;
	openFolderDialog: () => void;
	refreshAssets: () => void;
	returnToProjects: () => void;
}

export function createEditorMenus(actions: EditorMenuActions) {
	const { VibeMenu, menuGroups } = createMenuRegistry();

	class FileMenus {
		@VibeMenu("File/新建场景", { icon: "\uF0FE", disabled: () => !actions.hasProject() })
		static newScene() { actions.newScene(); }

		@VibeMenu("File/新建 Prefab", { icon: "\uF0FE", disabled: () => !actions.hasProject() })
		static newPrefab() { actions.newPrefab(); }

		@VibeMenu("File/打开 Prefab…", { icon: "\uF1B3", disabled: () => !actions.hasPrefabs() })
		static openPrefab() { actions.openPrefabDialog(); }

		@VibeMenu("File/打开场景…", { icon: "\uF07C", disabled: () => !actions.hasProject() })
		static openScene() { actions.openSceneDialog(); }

		@VibeMenu("File/保存", { icon: "\uF0C7", disabled: () => !actions.canSaveDocument() })
		static save() { actions.saveDocument(); }

		@VibeMenu("File/实例化 Prefab…", { icon: "\uF0C5", disabled: () => !actions.canInstantiatePrefab() })
		static instantiatePrefab() { actions.instantiatePrefab(); }

		@VibeMenu("File/关闭", { icon: "\uF00D", disabled: () => !actions.hasDocument() })
		static closeDocument() { actions.closeDocument(); }

		@VibeMenu("File/导入资源…", { icon: "\uF03E", disabled: () => !actions.hasProject() })
		static importResource() { actions.openImportDialog(); }

		@VibeMenu("File/新建资源文件夹…", { icon: "\uF07B", disabled: () => !actions.hasProject() })
		static newFolder() { actions.openFolderDialog(); }

		@VibeMenu("File/刷新资源库", { icon: "\uF021", disabled: () => !actions.hasProject() })
		static refresh() { actions.refreshAssets(); }

		@VibeMenu("File/项目列表", { icon: "\uF060" })
		static projects() { actions.returnToProjects(); }
	}

	return menuGroups();
}
