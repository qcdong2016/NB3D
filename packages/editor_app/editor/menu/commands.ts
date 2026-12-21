import { text as profiler } from "../profiler/text";
import { text as navigation } from "../../../navigation/editor/text";
import { text } from "../text";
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
	openStartupSceneDialog: () => void;
	hasProject: () => boolean;
	openImportDialog: () => void;
	openFolderDialog: () => void;
	refreshAssets: () => void;
	returnToProjects: () => void;
	openProfiler: () => void;
	openConsole: () => void;
	openBake: () => void;
	openSettings: () => void;
}

export function createEditorMenus(actions: EditorMenuActions) {
	const { NB3DMenu, menuGroups } = createMenuRegistry();

	class FileMenus {
		@NB3DMenu("file", text.newScene, { icon: "\uF0FE", disabled: () => !actions.hasProject() })
		static newScene() { actions.newScene(); }

		@NB3DMenu("file", text.newPrefab, { icon: "\uF0FE", disabled: () => !actions.hasProject() })
		static newPrefab() { actions.newPrefab(); }

		@NB3DMenu("file", text.openPrefabDialog, { icon: "\uF1B3", disabled: () => !actions.hasPrefabs() })
		static openPrefab() { actions.openPrefabDialog(); }

		@NB3DMenu("file", text.openSceneDialog, { icon: "\uF07C", disabled: () => !actions.hasProject() })
		static openScene() { actions.openSceneDialog(); }

		@NB3DMenu("file", text.setStartupScene, { icon: "\uF04B", disabled: () => !actions.hasProject() })
		static startupScene() { actions.openStartupSceneDialog(); }

		@NB3DMenu("file", text.save, { icon: "\uF0C7", disabled: () => !actions.hasProject() })
		static save() { actions.saveDocument(); }

		@NB3DMenu("file", text.instantiatePrefabDialog, { icon: "\uF0C5", disabled: () => !actions.canInstantiatePrefab() })
		static instantiatePrefab() { actions.instantiatePrefab(); }

		@NB3DMenu("file", text.importAssetsDialog, { icon: "\uF03E", disabled: () => !actions.hasProject() })
		static importResource() { actions.openImportDialog(); }

		@NB3DMenu("file", text.newAssetFolderDialog, { icon: "\uF07B", disabled: () => !actions.hasProject() })
		static newFolder() { actions.openFolderDialog(); }

		@NB3DMenu("file", text.refreshAssetDatabase, { icon: "\uF021", disabled: () => !actions.hasProject() })
		static refresh() { actions.refreshAssets(); }

		@NB3DMenu("file", text.projectList, { icon: "\uF060" })
		static projects() { actions.returnToProjects(); }
	}

	class WindowMenus {
		@NB3DMenu("window", profiler.title, { icon: "\uF201", disabled: () => !Profiler.isAvailable() })
		static profilerWindow() { actions.openProfiler(); }

		@NB3DMenu("window", navigation.navigationBake, { icon: "\uF279", disabled: () => !actions.hasProject() })
		static navigation() { actions.openBake(); }

		@NB3DMenu("window", text.console, { icon: "\uF120" })
		static console() { actions.openConsole(); }

		@NB3DMenu("window", text.editorSettings, { icon: "\uF013" })
		static settings() { actions.openSettings(); }
	}

	return menuGroups();
}
