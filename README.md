# Vibe

Vibe 是独立的 C++ 场景引擎和原生 SolidJS 编辑器。引擎代码位于 `engine/`，Node-API 绑定位于 `engine/script/`，编辑器逻辑和 USS 样式位于 `editor/`。

## 构建

准备 CMake 3.25+、支持 C++20 的编译器、Bun 1.3.10+ 和 vcpkg。在本目录执行 `bun install`，并设置 `VCPKG_ROOT` 指向本机 vcpkg 目录。

使用 Xcode 生成工程并构建 Debug 编辑器。

```sh
cmake --preset xcode
cmake --build --preset xcode
open build-xcode/Vibe.xcodeproj
```

打开工程后，选择 `engine` scheme 并构建。原生模块会输出到 `build-xcode/bin/engine.node`。

在项目根目录启动编辑器。Bun 执行编辑器的 TypeScript 入口，通过 `require()` 加载 Xcode 编译的原生模块。菜单命令的 `@VibeMenu` 由 Bun 原生执行。Vite 在启动时按需转换 Solid TSX 和 USS，无需提前打包。

```sh
bun run editor
```

也可以在 VS Code 中选择 **editor** 启动。用 `bun run editor --project /path/to/project` 指定项目。

运行 `bun run typecheck` 会生成编辑器的 Node-API 绑定声明并按 `tsconfig.json` 检查类型。该命令可在 CMake 配置前运行，也可用于补齐 IDE 中的引擎 API 类型。

## 原生模块

`engine.node` 提供 `start(title, width, height, frameLimit?)`、`step(prepareScene?, handleEscape?, canClose?)` 和 `stop()`。`start` 返回原生 UI 接口。窗口请求关闭时，`canClose` 可返回 `false` 以保持窗口打开。用 `app.setSceneCamera(camera)` 设置相机，再通过 `app.setSceneFullscreen(true)` 将场景绘制到整个窗口，或通过 `app.setSceneViewport(elementId)` 将场景绘制到 UI 元素。场景路径相对于调用进程的工作目录。

通用编辑器控件和样式位于 `editor/ui/`。项目、资源及场景编辑逻辑位于 `editor/`。

`Popover` 接收触发控件作为锚点，在浮层中渲染内容，并可指定初始焦点。它处理窗口边缘定位、外部点击、Escape 和关闭后的焦点返回。`Dropdown` 在此基础上提供单选列表，从 `value` 读取值并通过 `onChange` 通知修改。

## 使用

打开项目后，通过 **File → 新建场景** 或 **新建 Prefab** 开始编辑。首次使用 **File → 保存** 时，在目录树里选择 `Assets/` 下的保存位置，填写文件名，如 `新组件.prefab`，然后点击保存或按回车。在文件浏览器里双击 `.prefab` 即可打开。关闭或切换文档、返回项目列表或退出前，编辑器会提示处理未保存的更改。

编辑场景时，使用 **File → 实例化 Prefab** 将已保存的 Prefab 加到选中节点下。实例是可独立编辑并随场景保存的副本。通过 **File → 打开场景 → 预览示例** 可查看自带的多灯光场景。

右键节点树可添加节点和组件。添加 `Terrain` 会生成带材质层和草地配置的默认地形。场景支持拖动旋转与滚轮缩放，使用地形笔刷时可按住 Ctrl 拖动以旋转视角。

## 项目与资源

从 **File → 新建项目** 创建项目。输入项目名称和一个空目录或新的项目目录。通过 **File → 打开项目** 选择项目目录或 `vibe.project.json`，也可在命令行通过 `--project` 打开。**Project → 项目设置** 可以修改项目名称。

- `Assets/` 保存源资源和对应的 `.meta`。两个文件一起移动、重命名或提交到版本库，GUID 会保持稳定。
- **File → 导入资源** 支持 PNG、BMP 和 OBJ。导入会复制源文件到 `Assets/` 下的目标文件夹。文件浏览器显示贴图预览或模型的顶点、三角形数量，以及资源 GUID。
- 编辑器在资源树中把 `Internal/Models/` 作为与 `Assets/` 平级的只读资源目录。模型直接引用编辑器自带文件，导入结果写入当前项目的 `Library/Imported/`。
- 在场景或 Prefab 的节点树中右键选择 **添加模型**，可使用已导入的 OBJ。导入器按 OBJ 的 `usemtl` 分组建立子网格，槽位按首次出现的顺序排列。材质属性在编辑器里绑定。
- 在文件浏览器中右键点击 `Assets/` 下的目录，选择 **新建材质**。单击 `.material` 可在检查器中修改基础颜色、贴图、透明模式和双面设置。把材质拖到渲染组件的对应材质槽即可分配。编辑共享材质会立即更新当前文档中使用它的渲染器。
- **File → 刷新资源库** 扫描外部改动并重新加载打开的文档所引用的资源。源内容或 importer 版本变化时会重新导入，未变化的资源复用缓存。视口上的缺失资源按钮可以逐个定位受影响的节点，检查器会列出相应的资源引用。
- `Library/Imported/` 保存可重建的导入结果。新项目的 `.gitignore` 已排除整个 `Library/`。

## 网格与材质格式

- 网格包含顶点、索引、包围盒和子网格索引范围。OBJ 缓存格式 `VIBMESH2` 依次记录顶点数、子网格数、各子网格的起始索引和索引数量，以及顶点数据。导入器会自动重建旧缓存。
- `version: 2` 的 `.prefab` 在每个静态或骨骼网格渲染组件中分别保存 `mesh` 和 `materials`。两者分别引用网格和材质 GUID，`materials[n]` 对应第 `n` 个子网格，空槽使用默认材质。同一个网格可以被多个渲染器以不同的材质槽配置复用。旧文档中的节点级材质会迁移到该节点各渲染器的子网格槽。
- `version: 2` 的 `.material` 使用 `shader: "standard-lit"`，通过 `baseColor` 和 `baseColorTexture` 保存颜色和贴图 GUID，并保存 `alphaMode`、`alphaCutoff` 和 `doubleSided`。旧版材质可以直接打开，编辑后按新格式保存。
