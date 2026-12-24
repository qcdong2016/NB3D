import type { Message } from "./i18n";

export const text = {
	missingPrefab: { cn: "Prefab 源文件丢失", en: "Missing Prefab" },
	externalPrefabReference: { cn: "源 Prefab 无法引用实例外部或本地新增的对象", en: "The source prefab cannot reference external or locally added objects" },
	prefabOverrides: { cn: "查看覆盖", en: "Show Overrides" },
	revertPrefab: { cn: "恢复", en: "Revert" },
	applyPrefab: { cn: "应用到源文件", en: "Apply to Source" },
	revertPrefabChanges: { cn: "恢复全部覆盖", en: "Revert All Overrides" },
	applyPrefabChanges: { cn: "应用全部覆盖到源文件", en: "Apply All Overrides to Source" },
	prefabRemoved: { cn: "已移除", en: "Removed" },
	removeComponent: { cn: "移除组件", en: "Remove Component" },
	noOverrides: { cn: "没有覆盖", en: "No overrides" },
	prefabCycle: { cn: "Prefab 引用循环或嵌套过深", en: "Circular or excessively deep prefab reference" },
	unpackPrefab: { cn: "解除 Prefab 关联", en: "Unpack Prefab" },
	unpackAll: { cn: "完全解除 Prefab 关联", en: "Unpack Prefab Completely" },
	editorUsage: {
		cn: "用法: [--profiler] [--frames 帧数] [--project 项目目录]",
		en: "Usage: [--profiler] [--frames count] [--project directory]",
	},
	openEditorAssetsFailed: {
		cn: "无法打开编辑器资源目录",
		en: "Could not open the editor asset directory",
	},
	registerUiShadersFailed: {
		cn: "无法提交编译后的UI 着色器",
		en: "Could not register the compiled UI shaders",
	},
	resolveProjectPathFailed: {
		cn: "无法解析项目路径",
		en: "Could not resolve the project path",
	},
	layer: { cn: "图层", en: "Layer" },
	unnamedLayer: { cn: "图层 {{index}}", en: "Layer {{index}}" },
	editLayers: { cn: "编辑图层名称", en: "Edit layer names" },
	editorLayer: { cn: "编辑器辅助图形", en: "Editor helpers" },
	sceneLayers: { cn: "场景可见图层", en: "Visible scene layers" },
	cullingMask: { cn: "剔除遮罩", en: "Culling Mask" },
	allLayers: { cn: "全部", en: "Everything" },
	noLayers: { cn: "无", en: "Nothing" },
	visibleLayers: { cn: "已选 {{count}} 层", en: "{{count}} layers" },
	duplicateLayer: { cn: "图层名称不能重复", en: "Layer names must be unique" },
	game: {
		cn: "游戏",
		en: "Game",
	},
	noSceneCamera: {
		cn: "当前场景没有摄像机",
		en: "No camera in this scene",
	},
	acceptResource: {
		cn: "接收 {{type}}",
		en: "Accept {{type}}",
	},
	addChildNode: {
		cn: "添加子节点",
		en: "Add Child Node",
	},
	addComponent: {
		cn: "添加组件…",
		en: "Add Component…",
	},
	addMesh: {
		cn: "添加模型…",
		en: "Add Mesh…",
	},
	alphaBlend: {
		cn: "混合",
		en: "Alpha blend",
	},
	alphaCutoff: {
		cn: "裁剪阈值",
		en: "Alpha cutoff",
	},
	alphaMask: {
		cn: "裁剪",
		en: "Alpha mask",
	},
	ambientLight: {
		cn: "环境光",
		en: "Ambient Light",
	},
	animationData: {
		cn: "动画数据",
		en: "animation data",
	},
	animationPlayer: {
		cn: "动画播放器",
		en: "Animation Player",
	},
	apply: {
		cn: "应用",
		en: "Apply",
	},
	assetActions: {
		cn: "资源操作",
		en: "Asset actions",
	},
	assetBrowser: {
		cn: "文件浏览器",
		en: "Asset Browser",
	},
	assetCacheDirectoryUnavailable: {
		cn: "资源缓存目录不可用",
		en: "Asset cache directory unavailable",
	},
	blankProject: {
		cn: "空白项目",
		en: "Blank project",
	},
	assetFilePath: {
		cn: "资源文件路径",
		en: "Asset file path",
	},
	assetFilePathHint: {
		cn: "PNG、BMP、TGA、JPG、JPEG、OBJ、GLTF、GLB、Slang、WAV、OGG 或 TS 文件路径",
		en: "Path to a PNG, BMP, TGA, JPG, JPEG, OBJ, GLTF, GLB, Slang, WAV, OGG, or TS file",
	},
	assetImportFailed: {
		cn: "资源导入失败",
		en: "Asset import failed",
	},
	assets: {
		cn: "资源",
		en: "Assets",
	},
	assetsRootOperation: {
		cn: "无法操作 Assets 根目录",
		en: "The Assets root folder cannot be modified",
	},
	audioClip: {
		cn: "音频片段",
		en: "Audio clip",
	},
	audioSource: {
		cn: "音源",
		en: "Audio Source",
	},
	audioSourceData: {
		cn: "音频源数据",
		en: "audio source data",
	},
	baseColor: {
		cn: "基础颜色",
		en: "Base color",
	},
	baseColorTexture: {
		cn: "基础贴图",
		en: "Base color texture",
	},
	booleanFalse: {
		cn: "否",
		en: "False",
	},
	booleanTrue: {
		cn: "是",
		en: "True",
	},
	brightness: {
		cn: "亮度",
		en: "Brightness",
	},
	browseProjectFolder: {
		cn: "浏览…",
		en: "Browse…",
	},
	builtInAssetReadOnly: {
		cn: "内置资源只读。可右键复制，粘贴到 Assets 后编辑。",
		en: "Built-in assets are read-only. Copy this file and paste it into Assets to edit it.",
	},
	builtInAssetGuidConflict: {
		cn: "内置资源 GUID 冲突",
		en: "Built-in asset GUID conflict",
	},
	camera: {
		cn: "相机",
		en: "Camera",
	},
	cancel: {
		cn: "取消",
		en: "Cancel",
	},
	clearLog: {
		cn: "清空",
		en: "Clear log",
	},
	clearProjectFilters: {
		cn: "清除筛选",
		en: "Clear Filters",
	},
	clearProjectSearch: {
		cn: "清除搜索",
		en: "Clear Search",
	},
	clearResource: {
		cn: "清除 {{type}}",
		en: "Clear {{type}}",
	},
	close: {
		cn: "关闭",
		en: "Close",
	},
	closeWindow: {
		cn: "关闭窗口",
		en: "Close window",
	},
	collapse: {
		cn: "折叠",
		en: "Collapse",
	},
	color: {
		cn: "颜色",
		en: "Color",
	},
	component: {
		cn: "组件",
		en: "component",
	},
	componentLabelRequired: {
		cn: "@NB3DComponent 需要有效的标签",
		en: "@NB3DComponent requires a valid label",
	},
	invalidComponentOptions: {
		cn: "@NB3DComponent 只接受可选的 label；每个脚本只能登记一个组件",
		en: "@NB3DComponent only accepts an optional label; each script can register one component",
	},
	singleComponentPerScript: {
		cn: "一个脚本只能登记一个组件，请将其他组件拆分到独立脚本",
		en: "A script can register only one component; move each additional component to its own script",
	},
	componentProperties: {
		cn: "组件属性",
		en: "component properties",
	},
	componentRegisteredTwice: {
		cn: "一个类只能使用一次 @NB3DComponent",
		en: "A class can use @NB3DComponent only once",
	},
	cone: {
		cn: "圆锥",
		en: "Cone",
	},
	console: {
		cn: "控制台",
		en: "Console",
	},
	copy: {
		cn: "复制",
		en: "Copy",
	},
	copyAbsolutePath: {
		cn: "复制绝对路径",
		en: "Copy Absolute Path",
	},
	copyLog: {
		cn: "复制日志",
		en: "Copy log",
	},
	copySuffix: {
		cn: "- 副本",
		en: "- Copy",
	},
	couldNotAdd: {
		cn: "无法添加{{name}}",
		en: "Could not add {{name}}",
	},
	couldNotAssociateTheScriptBuildEntry: {
		cn: "无法关联脚本构建入口",
		en: "Could not associate the script build entry:",
	},
	couldNotCopyAsset: {
		cn: "无法复制资源",
		en: "Could not copy asset",
	},
	couldNotCopyPath: {
		cn: "无法复制路径",
		en: "Could not copy path",
	},
	couldNotCreateMaterial: {
		cn: "无法创建材质",
		en: "Could not create material",
	},
	couldNotCreateTheAssetsFolder: {
		cn: "无法创建 Assets 目录",
		en: "Could not create the Assets folder",
	},
	couldNotCreateTheProjectFolder: {
		cn: "无法创建项目目录",
		en: "Could not create the project folder",
	},
	couldNotOpenVSCode: {
		cn: "无法打开 VS Code，请确认已安装 Visual Studio Code。",
		en: "Could not open VS Code. Check that Visual Studio Code is installed.",
	},
	couldNotOpenTheSystemFileManager: {
		cn: "无法打开系统文件管理器",
		en: "Could not open the system file manager",
	},
	couldNotPublishTheAssetCache: {
		cn: "无法发布资源缓存",
		en: "Could not publish the asset cache",
	},
	couldNotReadAsset: {
		cn: "无法读取资源",
		en: "Could not read asset",
	},
	couldNotReadDocument: {
		cn: "无法读取文档",
		en: "Could not read document",
	},
	couldNotReadTheProjectConfiguration: {
		cn: "项目配置不可读",
		en: "Could not read the project configuration",
	},
	couldNotSaveColor: {
		cn: "无法保存颜色",
		en: "Could not save color",
	},
	couldNotSaveDocument: {
		cn: "无法保存文档",
		en: "Could not save document",
	},
	couldNotSaveMaterial: {
		cn: "无法保存材质",
		en: "Could not save material",
	},
	couldNotSaveRecentProjects: {
		cn: "无法保存项目列表",
		en: "Could not save recent projects",
	},
	couldNotSwitchProjectDirectories: {
		cn: "无法切换项目目录",
		en: "Could not switch project directories",
	},
	couldNotWriteAssetCacheMetadata: {
		cn: "无法写入资源缓存信息",
		en: "Could not write asset cache metadata",
	},
	couldNotWriteMeta: {
		cn: "无法写入 .meta",
		en: "Could not write .meta",
	},
	couldNotWriteScriptRegistrationData: {
		cn: "无法写入脚本注册信息",
		en: "Could not write script registration data",
	},
	couldNotWriteTheProjectConfiguration: {
		cn: "无法写入项目配置",
		en: "Could not write the project configuration",
	},
	couldNotWriteTheProjectGitignore: {
		cn: "无法写入项目 .gitignore",
		en: "Could not write the project .gitignore",
	},
	couldNotWriteTheScriptComponentIndex: {
		cn: "无法写入脚本组件索引",
		en: "Could not write the script component index",
	},
	createFolderFailed: {
		cn: "无法创建文件夹或已有同名文件夹",
		en: "Could not create the folder. Check whether the name is already in use.",
	},
	cube: {
		cn: "立方体",
		en: "Cube",
	},
	cut: {
		cn: "剪切",
		en: "Cut",
	},
	cylinder: {
		cn: "圆柱",
		en: "Cylinder",
	},
	dashboardEmptyHint: {
		cn: "新建项目，或导入已有的 NB3D 项目。",
		en: "Create a project or import an existing NB3D project.",
	},
	dashboardProjectCount: {
		cn: "显示 {{shown}} / {{total}} 个项目",
		en: "Showing {{shown}} of {{total}} projects",
	},
	debugRenderer: {
		cn: "调试渲染器",
		en: "Debug Renderer",
	},
	defaultMaterialName: {
		cn: "新材质",
		en: "New Material",
	},
	defaultNodeName: {
		cn: "新节点",
		en: "New Node",
	},
	defaultPrefabName: {
		cn: "新 Prefab",
		en: "New Prefab",
	},
	defaultSceneName: {
		cn: "新场景",
		en: "New Scene",
	},
	delete: {
		cn: "删除",
		en: "Delete",
	},
	deleteAssets: {
		cn: "删除资源",
		en: "Delete assets",
	},
	deleteDialog: {
		cn: "删除…",
		en: "Delete…",
	},
	deleteNode: {
		cn: "删除节点",
		en: "Delete Node",
	},
	destinationAssetOrMetaExists: {
		cn: "目标已有同名资源或 .meta",
		en: "An asset or .meta with that name already exists at the destination",
	},
	destinationAssetOrMetaFileExists: {
		cn: "目标已有同名资源或 .meta 文件",
		en: "An asset or .meta file with that name already exists at the destination",
	},
	destinationFolder: {
		cn: "目标文件夹",
		en: "Destination folder",
	},
	directionalLight: {
		cn: "方向光",
		en: "Directional Light",
	},
	discardChanges: {
		cn: "放弃更改",
		en: "Discard Changes",
	},
	document: {
		cn: "文档",
		en: "document",
	},
	documentNotFound: {
		cn: "文档不存在",
		en: "Document not found",
	},
	documentTypeDoesNotMatch: {
		cn: "文档类型不匹配",
		en: "Document type does not match",
	},
	doubleClickToLocateReference: {
		cn: "双击定位 {{target}}",
		en: "Double-click to locate {{target}}",
	},
	doubleSided: {
		cn: "双面渲染",
		en: "Double-sided",
	},
	dragComponentReference: {
		cn: "拖动以引用此组件",
		en: "Drag to reference this component",
	},
	duplicateNodeId: {
		cn: "节点 ID 重复",
		en: "Duplicate node ID",
	},
	editColor: {
		cn: "编辑{{label}}",
		en: "Edit {{label}}",
	},
	editorCamera: {
		cn: "编辑器相机",
		en: "Editor Camera",
	},
	editorSettings: {
		cn: "编辑器设置",
		en: "Editor Settings",
	},
	emptyFolder: {
		cn: "空文件夹",
		en: "Empty folder",
	},
	engineAndScriptLogs: {
		cn: "引擎和脚本日志",
		en: "Engine and script logs",
	},
	enterAProjectFolder: {
		cn: "请输入项目目录",
		en: "Enter a project folder",
	},
	enterAProjectName: {
		cn: "请输入项目名称",
		en: "Enter a project name",
	},
	enterAValidFilename: {
		cn: "请输入有效的文件名",
		en: "Enter a valid filename",
	},
	expand: {
		cn: "展开",
		en: "Expand",
	},
	expectedAMaterialFile: {
		cn: "文件扩展名应为 .material",
		en: "Expected a .material file",
	},
	expectedFileExtension: {
		cn: "文件扩展名应为",
		en: "Expected file extension:",
	},
	farClipPlane: {
		cn: "远裁剪面",
		en: "Far clip plane",
	},
	favoriteProject: {
		cn: "收藏项目",
		en: "Add to Favorites",
	},
	favoriteProjects: {
		cn: "收藏",
		en: "Favorites",
	},
	fieldOfView: {
		cn: "视野角",
		en: "Field of view",
	},
	fileMenu: {
		cn: "文件",
		en: "File",
	},
	filename: {
		cn: "文件名",
		en: "Filename",
	},
	fileOrMetaExists: {
		cn: "已有同名文件或 .meta",
		en: "A file or .meta with that name already exists:",
	},
	filterProjects: {
		cn: "搜索项目名称或路径",
		en: "Search name or path",
	},
	folderPath: {
		cn: "文件夹路径",
		en: "Folder path",
	},
	hexColor: {
		cn: "十六进制颜色",
		en: "Hex color",
	},
	hierarchy: {
		cn: "节点树",
		en: "Hierarchy",
	},
	hue: {
		cn: "色相",
		en: "Hue",
	},
	illuminance: {
		cn: "照度",
		en: "Illuminance",
	},
	importAssets: {
		cn: "导入资源",
		en: "Import Assets",
	},
	importAssetsDialog: {
		cn: "导入资源…",
		en: "Import Assets…",
	},
	importCacheDirectoryUnavailable: {
		cn: "导入缓存目录不可用:",
		en: "Import cache directory unavailable:",
	},
	importProject: {
		cn: "导入项目",
		en: "Import Project",
	},
	innerConeAngle: {
		cn: "内锥角",
		en: "Inner cone angle",
	},
	inspector: {
		cn: "检查器",
		en: "Inspector",
	},
	instantiatePrefab: {
		cn: "实例化 Prefab",
		en: "Instantiate Prefab",
	},
	instantiatePrefabDialog: {
		cn: "实例化 Prefab…",
		en: "Instantiate Prefab…",
	},
	integerOutOfRange: {
		cn: "整数超出范围",
		en: "Integer out of range",
	},
	intensity: {
		cn: "强度",
		en: "Intensity",
	},
	invalidArrayOrArrayLength: {
		cn: "数组格式或长度无效",
		en: "Invalid array or array length",
	},
	invalidComponentProperties: {
		cn: "组件属性无效",
		en: "Invalid component properties",
	},
	invalidDocumentName: {
		cn: "无效的文档名称",
		en: "Invalid document name",
	},
	invalidFolderName: {
		cn: "无效的文件夹名称",
		en: "Invalid folder name",
	},
	invalidHexColor: {
		cn: "请输入有效的十六进制颜色",
		en: "Enter a valid hex color",
	},
	invalidImportDependency: {
		cn: "导入依赖必须位于源文件目录内",
		en: "An import dependency must be inside the source directory",
	},
	invalidMaterialFormat: {
		cn: "材质格式无效",
		en: "Invalid material format",
	},
	invalidMetaVersionOrGuid: {
		cn: ".meta 的版本或 GUID 无效",
		en: "Invalid .meta version or GUID",
	},
	invalidModelArtifact: {
		cn: "模型导入产物损坏",
		en: "Invalid model artifact",
	},
	invalidNodeHierarchy: {
		cn: "节点必须组成一棵以 root 为根的树，不能循环引用或脱离根节点",
		en: "Nodes must form one tree under root, without cycles or disconnected nodes",
	},
	invalidNodeUid: {
		cn: "节点 UID 无效：{{id}}，每段应为 12 位小写十六进制字符",
		en: "Invalid node UID {{id}}. Expected 12 lowercase hex digits per segment",
	},
	invalidNumber: {
		cn: "数值无效",
		en: "Invalid number",
	},
	invalidProjectConfiguration: {
		cn: "项目配置无效或缺少 Assets 文件夹",
		en: "Invalid project configuration or missing Assets folder",
	},
	invalidProjectDevDependencies: {
		cn: "项目 package.json 的 devDependencies 无效：{{path}}",
		en: "Invalid devDependencies in the project package.json: {{path}}",
	},
	invalidProjectFolderName: {
		cn: "项目名称必须是有效的文件夹名称",
		en: "The project name must be a valid folder name",
	},
	invalidProjectPackageJson: {
		cn: "项目 package.json 无效：{{path}}",
		en: "Invalid project package.json: {{path}}",
	},
	invalidPropertyOptions: {
		cn: "NB3DProperty 的检查器配置无效",
		en: "Invalid NB3DProperty inspector options",
	},
	invalidPropertyType: {
		cn: "NB3DProperty 需要基础类型、引擎类型或已登记的脚本类构造器",
		en: "NB3DProperty requires a primitive, engine, or registered script constructor",
	},
	invalidRecord: {
		cn: "无效的{{label}}",
		en: "Invalid {{label}}",
	},
	invalidScriptClassName: {
		cn: "脚本文件名必须是有效的 TypeScript 类名，例如 PlayerMovement.ts",
		en: "The script filename must be a valid TypeScript class name, such as PlayerMovement.ts",
	},
	invalidScriptComponentIndex: {
		cn: "脚本组件索引无效",
		en: "Invalid script component index",
	},
	invalidScriptComponentPropertyValue: {
		cn: "脚本组件属性值无效",
		en: "Invalid script component property value",
	},
	invalidScriptReference: {
		cn: "脚本引用无效",
		en: "Invalid script reference",
	},
	invalidTextValue: {
		cn: "文本值无效",
		en: "Invalid text value",
	},
	language: {
		cn: "语言",
		en: "Language",
	},
	loadMaterialFailed: {
		cn: "无法加载材质",
		en: "Could not load material",
	},
	loop: {
		cn: "循环",
		en: "Loop",
	},
	material: {
		cn: "材质",
		en: "Material",
	},
	materialCannotBeEdited: {
		cn: "材质不可编辑",
		en: "Material cannot be edited",
	},
	materialChangedOnDisk: {
		cn: "材质已在磁盘上更改，请刷新资源库",
		en: "The material has changed on disk. Refresh the asset database.",
	},
	materialPreview: {
		cn: "材质球预览",
		en: "Material sphere preview",
	},
	materialPreviewControls: {
		cn: "拖动旋转 · 滚轮缩放 · 双击重置",
		en: "Drag to rotate · Scroll to zoom · Double-click to reset",
	},
	materialPreviewUnavailable: {
		cn: "无法加载材质球。",
		en: "Could not load the material sphere.",
	},
	materialSlots: {
		cn: "材质槽",
		en: "Material slots",
	},
	materialShaderMissing: {
		cn: "材质 {{material}} 无法加载着色器 {{shader}}",
		en: "Material {{material}} could not load shader {{shader}}",
	},
	materialTextureMissing: {
		cn: "材质 {{material}} 缺少贴图 {{texture}}",
		en: "Material {{material}} is missing texture {{texture}}",
	},
	maximize: {
		cn: "最大化",
		en: "Maximize",
	},
	maximizeOnPlay: {
		cn: "播放时最大化",
		en: "Maximize on Play",
	},
	mesh: {
		cn: "网格",
		en: "Mesh",
	},
	meshData: {
		cn: "网格数据",
		en: "mesh data",
	},
	meshFrame: {
		cn: "重新取景",
		en: "Frame mesh",
	},
	meshPreview: {
		cn: "模型预览",
		en: "Mesh preview",
	},
	meshPreviewControls: {
		cn: "拖动旋转 · Ctrl 拖动平移 · 滚轮缩放",
		en: "Drag to orbit · Ctrl-drag to pan · Scroll to zoom",
	},
	meshPreviewUnavailable: {
		cn: "无法加载模型预览。",
		en: "Could not load the mesh preview.",
	},
	meshStats: {
		cn: "{{triangles}} 个三角形 · {{vertices}} 个顶点 · {{submeshes}} 个子网格",
		en: "Triangles: {{triangles}} · Vertices: {{vertices}} · Submeshes: {{submeshes}}",
	},
	meshView: {
		cn: "观察角度",
		en: "View angle",
	},
	meshViewBack: {
		cn: "后视",
		en: "Back",
	},
	meshViewBottom: {
		cn: "底视",
		en: "Bottom",
	},
	meshViewFree: {
		cn: "自由视角",
		en: "Free orbit",
	},
	meshViewFront: {
		cn: "前视",
		en: "Front",
	},
	meshViewLeft: {
		cn: "左视",
		en: "Left",
	},
	meshViewPerspective: {
		cn: "斜视",
		en: "Three-quarter",
	},
	meshViewRight: {
		cn: "右视",
		en: "Right",
	},
	meshViewTop: {
		cn: "顶视",
		en: "Top",
	},
	metaIsNotARegularFile: {
		cn: ".meta 不是普通文件",
		en: ".meta is not a regular file",
	},
	minimize: {
		cn: "最小化",
		en: "Minimize",
	},
	missing: {
		cn: "缺失 ·",
		en: "Missing ·",
	},
	missingImportDependency: {
		cn: "找不到导入依赖文件",
		en: "Missing import dependency",
	},
	missingOrInvalid: {
		cn: "缺少有效的",
		en: "Missing or invalid",
	},
	missingProjectFolder: {
		cn: "找不到项目文件夹",
		en: "Project folder is missing",
	},
	modelAnimationClip: {
		cn: "动画片段",
		en: "Animation clip",
	},
	modelBaseColor: {
		cn: "基础颜色 RGBA {{rgba}}",
		en: "Base color RGBA {{rgba}}",
	},
	modelClipStats: {
		cn: "{{duration}} 秒 · {{targets}} 个动画目标",
		en: "{{duration}} s · {{targets}} animation targets",
	},
	modelMaterialName: {
		cn: "材质 {{index}}",
		en: "Material {{index}}",
	},
	modelMaterialType: {
		cn: "材质",
		en: "Material",
	},
	modelMeshName: {
		cn: "网格 {{index}}",
		en: "Mesh {{index}}",
	},
	modelNode: {
		cn: "节点 {{ index }}",
		en: "Node {{ index }}",
	},
	modelPrefabStats: {
		cn: "{{count}} 个模型节点",
		en: "{{count}} model nodes",
	},
	modelPrefabType: {
		cn: "预制体",
		en: "Prefab",
	},
	modelResource: {
		cn: "模型",
		en: "Model",
	},
	modelSkeletonName: {
		cn: "骨骼 {{index}}",
		en: "Skeleton {{index}}",
	},
	modelSkeletonStats: {
		cn: "{{count}} 个关节",
		en: "{{count}} joints",
	},
	modelSkeletonType: {
		cn: "骨骼",
		en: "Skeleton",
	},
	modelStats: {
		cn: "{{ meshes }} 个网格 · {{ triangles }} 个三角形 · {{ clips }} 段动画",
		en: "{{ meshes }} meshes · {{ triangles }} triangles · {{ clips }} animations",
	},
	modelTextureName: {
		cn: "贴图 {{index}}",
		en: "Texture {{index}}",
	},
	modelTextureType: {
		cn: "贴图",
		en: "Texture",
	},
	move: {
		cn: "移动",
		en: "Move",
	},
	nearClipPlane: {
		cn: "近裁剪面",
		en: "Near clip plane",
	},
	nestedAssetDestination: {
		cn: "无法将资源放入自身或子目录",
		en: "Cannot place an asset inside itself or one of its subfolders",
	},
	new: {
		cn: "新建",
		en: "New",
	},
	newAssetFolder: {
		cn: "新建资源文件夹",
		en: "New Asset Folder",
	},
	newAssetFolderDialog: {
		cn: "新建资源文件夹…",
		en: "New Asset Folder…",
	},
	newFolderDialog: {
		cn: "新建文件夹…",
		en: "New Folder…",
	},
	newMaterial: {
		cn: "新建材质",
		en: "New Material",
	},
	newMaterialDialog: {
		cn: "新建材质…",
		en: "New Material…",
	},
	newPrefab: {
		cn: "新建 Prefab",
		en: "New Prefab",
	},
	newPrefabDialog: {
		cn: "新建 Prefab…",
		en: "New Prefab…",
	},
	newProject: {
		cn: "新建项目",
		en: "New Project",
	},
	newScene: {
		cn: "新建场景",
		en: "New Scene",
	},
	newScript: {
		cn: "新建脚本",
		en: "New Script",
	},
	newScriptDialog: {
		cn: "新建脚本…",
		en: "New Script…",
	},
	newUIScript: {
		cn: "新建 SolidJS UI",
		en: "New SolidJS UI",
	},
	node: {
		cn: "节点",
		en: "node",
	},
	nodeName: {
		cn: "节点名称",
		en: "Node name",
	},
	nodeReferenceNotFound: {
		cn: "节点引用不存在",
		en: "Node reference not found",
	},
	noEditableProperties: {
		cn: "无可编辑属性",
		en: "No editable properties",
	},
	noFavoriteProjects: {
		cn: "暂无收藏项目",
		en: "No favorite projects",
	},
	noLogsYet: {
		cn: "暂无日志",
		en: "No logs yet",
	},
	noMatchingProjects: {
		cn: "没有匹配的项目",
		en: "No matching projects",
	},
	noProjectSelected: {
		cn: "未选择项目",
		en: "No project selected",
	},
	exampleProject: {
		cn: "示例项目",
		en: "Example project",
	},
	noProjectsYet: {
		cn: "还没有项目",
		en: "No projects yet",
	},
	noSceneFiles: {
		cn: "无场景文件",
		en: "No scene files",
	},
	numberedNode: {
		cn: "节点 {{p1}}",
		en: "Node {{p1}}",
	},
	opacity: {
		cn: "不透明度",
		en: "Opacity",
	},
	opaque: {
		cn: "不透明",
		en: "Opaque",
	},
	open: {
		cn: "打开",
		en: "Open",
	},
	openAProjectFirst: {
		cn: "请先打开项目",
		en: "Open a project first",
	},
	openPrefab: {
		cn: "打开 Prefab",
		en: "Open Prefab",
	},
	openPrefabDialog: {
		cn: "打开 Prefab…",
		en: "Open Prefab…",
	},
	openProject: {
		cn: "打开项目",
		en: "Open Project",
	},
	openScene: {
		cn: "打开场景",
		en: "Open Scene",
	},
	openSceneDialog: {
		cn: "打开场景…",
		en: "Open Scene…",
	},
	outerConeAngle: {
		cn: "外锥角",
		en: "Outer cone angle",
	},
	panView: {
		cn: "视图平移",
		en: "Pan view",
	},
	parentFolder: {
		cn: "父目录",
		en: "Parent folder",
	},
	parentFolderHint: {
		cn: "选择新项目的父目录",
		en: "Select a parent folder for the new project",
	},
	paste: {
		cn: "粘贴",
		en: "Paste",
	},
	permanentlyDeleteTheAsset: {
		cn: "永久删除资源？",
		en: "Permanently delete the asset?",
	},
	plane: {
		cn: "平面",
		en: "Plane",
	},
	pointLight: {
		cn: "点光源",
		en: "Point Light",
	},
	position: {
		cn: "位置",
		en: "Position",
	},
	preview: {
		cn: "预览",
		en: "Preview",
	},
	projectFolder: {
		cn: "项目目录",
		en: "Project folder",
	},
	projectFolderNameConflict: {
		cn: "父目录中已存在同名文件或文件夹",
		en: "A file or folder with that name already exists in the parent folder",
	},
	projectFolderOrNB3DProjectJson: {
		cn: "项目目录或 nb3d.project.json",
		en: "Project folder or nb3d.project.json",
	},
	projectList: {
		cn: "项目列表",
		en: "Project List",
	},
	projectName: {
		cn: "项目名称",
		en: "Project name",
	},
	projectTemplate: {
		cn: "项目模板",
		en: "Project template",
	},
	projectPath: {
		cn: "项目路径",
		en: "Project path",
	},
	projects: {
		cn: "项目",
		en: "Projects",
	},
	projectScriptBuildFailed: {
		cn: "项目脚本构建失败",
		en: "Project script build failed",
	},
	projectSettings: {
		cn: "项目设置",
		en: "Project Settings",
	},
	projectUnavailable: {
		cn: "不可用",
		en: "Unavailable",
	},
	propertyLabelRequired: {
		cn: "@NB3DProperty 标签不能为空",
		en: "@NB3DProperty requires a nonempty label",
	},
	propertyMustBePublic: {
		cn: "@NB3DProperty 只能用于公开的实例字段",
		en: "@NB3DProperty can only be used on public instance fields",
	},
	radius: {
		cn: "半径",
		en: "Radius",
	},
	range: {
		cn: "范围",
		en: "Range",
	},
	rectTransform: {
		cn: "矩形变换",
		en: "Rect transform",
	},
	refreshAssetDatabase: {
		cn: "刷新资源库",
		en: "Refresh Asset Database",
	},
	refreshingAssetDatabase: {
		cn: "正在刷新资源库…",
		en: "Refreshing asset database…",
	},
	registeredComponentMissing: {
		cn: "脚本中找不到已注册的组件",
		en: "Registered component not found in the script",
	},
	registrationExportRequired: {
		cn: "组件类必须由定义它的脚本导出",
		en: "A component class must be exported by the script that defines it:",
	},
	registrationExternalModule: {
		cn: "脚本注册无法加载外部模块",
		en: "Script registration cannot load external module:",
	},
	registrationModuleMissing: {
		cn: "脚本注册无法加载模块",
		en: "Script registration could not load module:",
	},
	remove: {
		cn: "移除",
		en: "Remove",
	},
	removeFromRecentProjects: {
		cn: "从项目列表移除",
		en: "Remove from recent projects",
	},
	removeUnavailableProjects: {
		cn: "清理全部不可用项目（{{count}}）",
		en: "Remove all unavailable projects ({{count}})",
	},
	removeScriptComponent: {
		cn: "移除脚本组件",
		en: "Remove script component",
	},
	resetScriptProperty: {
		cn: "清除脚本字段覆盖值",
		en: "Clear script property override",
	},
	resolveProjectFolderFailed: {
		cn: "无法解析项目目录",
		en: "Could not resolve the project folder",
	},
	restore: {
		cn: "还原",
		en: "Restore",
	},
	rotate: {
		cn: "旋转",
		en: "Rotate",
	},
	resourceAssignmentFailed: {
		cn: "属性 {{property}} 无法使用该资源",
		en: "The resource could not be assigned to {{property}}",
	},
	rotation: {
		cn: "旋转",
		en: "Rotation",
	},
	saturationAndValue: {
		cn: "饱和度与明度",
		en: "Saturation and value",
	},
	save: {
		cn: "保存",
		en: "Save",
	},
	saveChanges: {
		cn: "保存更改？",
		en: "Save changes?",
	},
	saveDestination: {
		cn: "保存目录与文件",
		en: "Save destination",
	},
	saveLanguageFailed: {
		cn: "无法保存编辑器语言设置",
		en: "Could not save the editor language preference",
	},
	saveLocation: {
		cn: "保存位置",
		en: "Save location",
	},
	savePrefab: {
		cn: "保存 Prefab",
		en: "Save Prefab",
	},
	saveScene: {
		cn: "保存场景",
		en: "Save Scene",
	},
	scale: {
		cn: "缩放",
		en: "Scale",
	},
	scene: {
		cn: "场景",
		en: "Scene",
	},
	sceneFiles: {
		cn: "场景文件",
		en: "Scene files",
	},
	scriptAssetMissing: {
		cn: "缺少脚本资源",
		en: "Script asset missing",
	},
	scriptBuild: {
		cn: "脚本构建",
		en: "Script build",
	},
	scriptBuildDirectoryUnavailable: {
		cn: "脚本构建目录不可用",
		en: "Script build directory unavailable",
	},
	scriptBuildOutputMissing: {
		cn: "缺少脚本构建产物",
		en: "Script build output missing",
	},
	scriptComponent: {
		cn: "脚本组件",
		en: "script component",
	},
	scriptComponentProperties: {
		cn: "脚本组件属性",
		en: "script component properties",
	},
	scriptComponentPropertyReference: {
		cn: "脚本字段的节点或组件引用无效",
		en: "Invalid node or component reference in the script field",
	},
	scriptExportRequired: {
		cn: "组件类必须由定义它的 Assets 脚本导出",
		en: "Components must be exported by the Assets script that defines them:",
	},
	scriptReflection: {
		cn: "脚本反射",
		en: "Script reflection",
	},
	scriptReflectionCircularBase: {
		cn: "脚本类的继承存在循环",
		en: "Script class inheritance contains a cycle",
	},
	scriptReflectionDuplicateProperty: {
		cn: "同一个属性只能声明一次 NB3DProperty。",
		en: "A field can only declare NB3DProperty once.",
	},
	scriptReflectionLiteralOptions: {
		cn: "装饰器配置需要使用可静态读取的对象和常量",
		en: "Decorator options require a statically readable object and constants",
	},
	scriptResource: {
		cn: "脚本",
		en: "Script",
	},
	selectAnExistingFolderInAssets: {
		cn: "请选择 Assets 下已有的文件夹",
		en: "Select an existing folder in Assets",
	},
	selectAnExistingParentFolder: {
		cn: "请选择已有的父目录",
		en: "Select an existing parent folder",
	},
	selectAnOption: {
		cn: "请选择",
		en: "Select an option",
	},
	selectAProjectTemplate: {
		cn: "请选择项目模板",
		en: "Select a project template",
	},
	selectAPngBmpObjSlangWavOggOrTsFile: {
		cn: "请选择 PNG、BMP、TGA、JPG、JPEG、OBJ、GLTF、GLB、Slang、WAV、OGG 或 TS 文件",
		en: "Select a PNG, BMP, TGA, JPG, JPEG, OBJ, GLTF, GLB, Slang, WAV, OGG, or TS file",
	},
	selectASceneFile: {
		cn: "选择场景文件",
		en: "Select a scene file",
	},
	selectAssetInAssets: {
		cn: "请选择 Assets 下的资源",
		en: "Select an asset in the Assets folder",
	},
	shaderEntryPoints: {
		cn: "{{count}} 个着色器入口",
		en: "Shader entry points: {{count}}",
	},
	shaderResource: {
		cn: "着色器",
		en: "Shader",
	},
	showFolder: {
		cn: "打开目录",
		en: "Show Folder",
	},
	showInFileManager: {
		cn: "在系统文件管理器中显示",
		en: "Show in File Manager",
	},
	skinnedMesh: {
		cn: "蒙皮网格渲染器",
		en: "Skinned Mesh Renderer",
	},
	skinnedMeshData: {
		cn: "骨骼网格数据",
		en: "skinned mesh data",
	},
	sortProjectName: {
		cn: "按名称",
		en: "By Name",
	},
	sortProjectPath: {
		cn: "按路径",
		en: "By Path",
	},
	sortProjects: {
		cn: "项目排序",
		en: "Sort Projects",
	},
	sortRecentProjects: {
		cn: "最近打开",
		en: "Recently Opened",
	},
	sourceVolume: {
		cn: "音源音量",
		en: "Source volume",
	},
	sphere: {
		cn: "球体",
		en: "Sphere",
	},
	spotLight: {
		cn: "聚光灯",
		en: "Spot Light",
	},
	standardMaterial: {
		cn: "标准材质",
		en: "Standard Material",
	},
	staticMeshRenderer: {
		cn: "静态网格渲染器",
		en: "Static Mesh Renderer",
	},
	staticMenuMethodsOnly: {
		cn: "@NB3DMenu 只能注册静态方法",
		en: "@NB3DMenu can only register static methods",
	},
	setStartupScene: {
		cn: "设置启动场景",
		en: "Set Startup Scene",
	},
	gameCameraMissing: {
		cn: "启动场景中找不到游戏相机。请添加相机组件。",
		en: "The startup scene needs a Camera component.",
	},
	play: {
		cn: "试玩",
		en: "Play",
	},
	pause: {
		cn: "暂停",
		en: "Pause",
	},
	resume: {
		cn: "继续",
		en: "Resume",
	},
	startingGame: {
		cn: "正在启动游戏…",
		en: "Starting game…",
	},
	stop: {
		cn: "停止",
		en: "Stop",
	},
	surface: {
		cn: "表面",
		en: "Surface",
	},
	symbolicLinkOperation: {
		cn: "无法操作符号链接",
		en: "Symbolic links cannot be modified",
	},
	teapot: {
		cn: "茶壶",
		en: "Teapot",
	},
	terrain: {
		cn: "地形",
		en: "Terrain",
	},
	terrainBrushHint: {
		cn: "左键绘制 · Shift 降低或擦除植被 · Ctrl + 拖动旋转视角 · 滚轮缩放",
		en: "Paint with left click · Shift to lower or erase vegetation · Ctrl + drag to orbit · Scroll to zoom",
	},
	texture: {
		cn: "贴图",
		en: "Texture",
	},
	textureImportFailed: {
		cn: "无法解码贴图或写入导入缓存",
		en: "Could not decode the texture or write the import cache",
	},
	theAssetNoLongerExists: {
		cn: "资源已不存在",
		en: "The asset no longer exists",
	},
	theDestinationFolderNoLongerExists: {
		cn: "目标目录已不存在",
		en: "The destination folder no longer exists",
	},
	theDocumentChangedWhileItWasBeingRead: {
		cn: "读取时文档已被修改",
		en: "The document changed while it was being read",
	},
	theDocumentHasChangedOnDisk: {
		cn: "文档已在磁盘上更改",
		en: "The document has changed on disk",
	},
	theEditorIsMissingAValidScriptProjectTemplate: {
		cn: "编辑器缺少有效的脚本项目模板",
		en: "The editor is missing a valid script project template",
	},
	theFileOrFolderNoLongerExists: {
		cn: "文件或文件夹已不存在",
		en: "The file or folder no longer exists",
	},
	theProjectIsMissingItsAssetsFolder: {
		cn: "项目缺少 Assets 目录",
		en: "The project is missing its Assets folder",
	},
	theScriptComponentIndexHasNotBeenBuilt: {
		cn: "尚未生成脚本组件索引",
		en: "The script component index has not been built",
	},
	thisAssetHasNoEditableProperties: {
		cn: "此资源没有可编辑属性",
		en: "This asset has no editable properties",
	},
	torus: {
		cn: "环面",
		en: "Torus",
	},
	transform: {
		cn: "变换",
		en: "Transform",
	},
	unfavoriteProject: {
		cn: "取消收藏",
		en: "Remove from Favorites",
	},
	universalTransform: {
		cn: "组合变换",
		en: "Universal transform",
	},
	unknownComponent: {
		cn: "未知组件",
		en: "Unknown component",
	},
	unnamedAnimationClip: {
		cn: "动画 {{ index }}",
		en: "Animation {{ index }}",
	},
	unsavedChanges: {
		cn: "未保存的更改",
		en: "Unsaved changes",
	},
	unsavedDocument: {
		cn: "{{name}} 有未保存的更改。",
		en: "{{name}} has unsaved changes.",
	},
	unsupportedDocumentVersion: {
		cn: "不支持的文档版本",
		en: "Unsupported document version",
	},
	viewport: {
		cn: "视口",
		en: "Viewport",
	},
	viewportSelectionHint: {
		cn: "左键选取或框选 · Shift 追加 · F 聚焦 · 中键环绕 · Shift + 中键平移 · Ctrl + 中键缩放 · 右键 + WASD 移动",
		en: "Click or drag to select · Shift to add · F to frame · MMB to orbit · Shift + MMB to pan · Ctrl + MMB to zoom · RMB + WASD to fly",
	},
	viewportTools: {
		cn: "视口工具栏",
		en: "Viewport tools",
	},
	viteBuildManifestMissing: {
		cn: "缺少 Vite 构建清单",
		en: "Vite build manifest missing",
	},
	watchAssetsFailed: {
		cn: "无法监控资源目录 ·",
		en: "Could not watch the asset directory ·",
	},
	windowMenu: {
		cn: "窗口",
		en: "Window",
	},
	writeProjectTemplateFailed: {
		cn: "无法写入 TypeScript 项目模板：{{path}}",
		en: "Could not write the TypeScript project template: {{path}}",
	},
	writeScriptBuildCommandsFailed: {
		cn: "无法写入脚本构建命令：{{path}}",
		en: "Could not write script build commands to: {{path}}",
	},
	writeScriptConfigFailed: {
		cn: "无法写入脚本构建配置：{{path}}",
		en: "Could not write the script build configuration: {{path}}",
	},
} satisfies Record<string, Message>;
