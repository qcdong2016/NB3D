import { createMenuRegistry } from "./registry";

interface EditorMenuActions {
	newPrefab: () => void;
	newScene: () => void;
	saveDocument: () => void;
	canInstantiatePrefab: () => boolean;
	instantiatePrefab: () => void;
	hasPrefabs: () => boolean;
	openPrefabDialog: () => void;
	openSceneDialog: () => void;
	hasProject: () => boolean;
	openImportDialog: () => void;
	openFolderDialog: () => void;
	refreshAssets: () => void;
	returnToProjects: () => void;
	openConsole: () => void;
	openSettings: () => void;
}

export function createEditorMenus(actions: EditorMenuActions) {
	const { VibeMenu, menuGroups } = createMenuRegistry();

	class FileMenus {
		@VibeMenu("file", "newScene", { icon: "\uF0FE", disabled: () => !actions.hasProject() })
		static newScene() { actions.newScene(); }

		@VibeMenu("file", "newPrefab", { icon: "\uF0FE", disabled: () => !actions.hasProject() })
		static newPrefab() { actions.newPrefab(); }

		@VibeMenu("file", "openPrefabDialog", { icon: "\uF1B3", disabled: () => !actions.hasPrefabs() })
		static openPrefab() { actions.openPrefabDialog(); }

		@VibeMenu("file", "openSceneDialog", { icon: "\uF07C", disabled: () => !actions.hasProject() })
		static openScene() { actions.openSceneDialog(); }

		@VibeMenu("file", "save", { icon: "\uF0C7", disabled: () => !actions.hasProject() })
		static save() { actions.saveDocument(); }

		@VibeMenu("file", "instantiatePrefabDialog", { icon: "\uF0C5", disabled: () => !actions.canInstantiatePrefab() })
		static instantiatePrefab() { actions.instantiatePrefab(); }

		@VibeMenu("file", "importAssetsDialog", { icon: "\uF03E", disabled: () => !actions.hasProject() })
		static importResource() { actions.openImportDialog(); }

		@VibeMenu("file", "newAssetFolderDialog", { icon: "\uF07B", disabled: () => !actions.hasProject() })
		static newFolder() { actions.openFolderDialog(); }

		@VibeMenu("file", "refreshAssetDatabase", { icon: "\uF021", disabled: () => !actions.hasProject() })
		static refresh() { actions.refreshAssets(); }

		@VibeMenu("file", "projectList", { icon: "\uF060" })
		static projects() { actions.returnToProjects(); }
	}

	class WindowMenus {
		@VibeMenu("window", "console", { icon: "\uF120" })
		static console() { actions.openConsole(); }

		@VibeMenu("window", "editorSettings", { icon: "\uF013" })
		static settings() { actions.openSettings(); }
	}

	return menuGroups();
}
