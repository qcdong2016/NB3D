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

## 打包分发

发布时使用 Bun 1.4.3 或更新版本。运行 `bun install --frozen-lockfile` 后，从项目根目录执行对应命令。

| 目标 | 命令 | ZIP 输出目录 |
| --- | --- | --- |
| macOS Apple Silicon | `bun run release:mac:arm64` | `build-release-mac-arm64/packages/` |
| macOS Intel | `bun run release:mac:x64` | `build-release-mac-x64/packages/` |
| Windows x64 | `bun run release:windows:x64` | `build-release-windows-x64/packages/` |

macOS 两个目标都可以在 Apple Silicon Mac 上构建，最低系统版本为 macOS 26。Windows 版在 Windows 的 x64 Visual Studio 开发者终端中构建。构建机需设置 `VCPKG_ROOT`，CMake 和 Ninja 应在 PATH 中，也可用 `CMAKE` 指定 CMake 可执行文件。命令末尾可追加 CMake 配置选项。离线交叉打包时，可用 `-DVIBE_BUN_TARGET_EXECUTABLE=/path/to/bun` 指向目标架构的同版本 Bun。

将 ZIP 完整解压到目标电脑上有写入权限的目录。macOS 在解压目录中运行 `./vibe-editor`，Windows 运行 `vibe-editor.exe`。目标电脑无需安装 Bun、Node.js 或构建工具。复制或移动程序时请保留整个解压目录。

执行程序支持 `--project <目录或 vibe.project.json>` 和 `--frames <帧数>`。例如在 macOS 上运行 `./vibe-editor --frames 3` 可以验证编辑器能否启动并渲染后退出。分发给其他 Mac 用户时，可以按发布渠道的要求为产物做 Developer ID 签名和公证。

Slang 编译器封装放在 `engine/editor_support`。`editor_support` 静态库目前链接进 `engine.node`，脚本通过自动绑定的 `EditorSlang` 使用引擎的 `Buffer` 传递数据。启动时，编辑器脚本通过同一接口编译内置 shader，再通过 `Shader.setCompiledShaders()` 将目标代码和绑定信息交给渲染层。分发包附带内置 shader 源码和 Slang 动态库，Windows 包也附带生成 DXIL 所需的动态库。

## 原生模块

`engine.node` 提供 `start(title, width, height, frameLimit?)`、`step(prepareScene?, handleEscape?, canClose?)` 和 `stop()`。`start` 返回原生 UI 接口。窗口请求关闭时，`canClose` 可返回 `false` 以保持窗口打开。用 `app.setSceneCamera(camera)` 设置相机，再通过 `app.setSceneFullscreen(true)` 将场景绘制到整个窗口，或通过 `app.setSceneViewport(elementId)` 将场景绘制到 UI 元素。

编辑器按功能分目录：

- `editor/assets/` 管理资源索引、导入、预览和文件浏览。
- `editor/inspector/` 管理节点及资源的属性检查与编辑。
- `editor/scene/` 管理场景和 Prefab 文档、层级树、视口、Gizmos 和地形工具。
- `editor/project/` 管理项目状态、项目存储和项目选择界面。
- `editor/workspace/` 组装工作区面板、停靠布局和对话框。
- `editor/runtime/` 管理原生模块启动、渲染桥接和内置着色器。通用控件与菜单分别位于 `editor/ui/` 和 `editor/menu/`。

`Popover` 接收触发控件作为锚点，在浮层中渲染内容，并可指定初始焦点。它处理窗口边缘定位、外部点击、Escape 和关闭后的焦点返回。`Dropdown` 在此基础上提供单选列表，从 `value` 读取值并通过 `onChange` 通知修改。

## 使用

打开项目后，通过 **File → 新建场景** 或 **新建 Prefab** 开始编辑。首次使用 **File → 保存** 时，在目录树里选择 `Assets/` 下的保存位置，填写文件名，如 `新组件.prefab`，然后点击保存或按回车。在文件浏览器里双击 `.prefab` 即可打开。关闭或切换文档、返回项目列表或退出前，编辑器会提示处理未保存的更改。

编辑场景时，使用 **File → 实例化 Prefab** 将已保存的 Prefab 加到选中节点下。实例是可独立编辑并随场景保存的副本。

右键节点树可添加节点和组件。添加 `Terrain` 会生成带材质层和草地配置的默认地形。场景支持拖动旋转与滚轮缩放，使用地形笔刷时可按住 Ctrl 拖动以旋转视角。

## 项目与资源

在 Dashboard 点击 **新建**，选择父目录并输入项目名称。编辑器会在父目录下创建同名项目文件夹。通过 **导入项目** 选择已有项目目录，也可在命令行通过 `--project` 打开。项目列表中的 **打开目录** 会打开系统文件管理器，**移除** 会把项目从最近列表取消登记，磁盘上的工程文件会保留。

- `Assets/` 保存源资源和对应的 `.meta`。两个文件一起移动、重命名或提交到版本库，GUID 会保持稳定。
- **File → 导入资源** 支持 PNG、BMP、OBJ、Slang、WAV、OGG 和 TypeScript。导入会复制源文件到 `Assets/` 下的目标文件夹。资源详情显示贴图预览、模型统计、音频时长、脚本组件数量或资源 GUID。
- Slang importer 为使用 `[shader("...")]` 标记的入口生成 Metal 和 SPIR-V，并把目标代码与反射写入 `Library/Imported/` 下的 `.vshader`。同目录和 `Assets/` 根目录下的模块可用于 `import` 和 `#include`。导入器会在项目 shader 源文件、头文件或编译器版本变化时更新缓存。资源详情会显示入口数或编译诊断。
- 编辑器在资源树中把 `Internal/Models/` 作为与 `Assets/` 平级的只读资源目录。模型直接引用编辑器自带文件，导入结果写入当前项目的 `Library/Imported/`。
- 在场景或 Prefab 的节点树中右键选择 **添加模型**，可使用已导入的 OBJ。导入器按 OBJ 的 `usemtl` 分组建立子网格，槽位按首次出现的顺序排列。材质属性在编辑器里绑定。
- 在文件浏览器中右键点击 `Assets/` 下的目录，选择 **新建材质**。单击 `.material` 可在检查器中修改基础颜色、贴图、透明模式和双面设置。把材质拖到渲染组件的对应材质槽即可分配。编辑共享材质会立即更新当前文档中使用它的渲染器。
- **File → 刷新资源库** 扫描外部改动并重新加载打开的文档所引用的资源。源内容或 importer 版本变化时会重新导入，未变化的资源复用缓存。视口上的缺失资源按钮可以逐个定位受影响的节点，检查器会列出相应的资源引用。

## TypeScript 脚本组件

在文件浏览器中右键单击 `Assets/` 或其子目录，选择 **新建 → 新建脚本**，输入有效的 TypeScript 类名。编辑器会生成同名的 `.ts` 文件与组件类，并自动导入。新建项目时，编辑器从 [项目模板](assets/project-template) 复制 `tsconfig.json` 和 `vibe-script.d.ts`。已有项目可以按需把这两份文件加入自己的配置。

```ts
import { VibeComponent, VibeProperty } from "vibe:script";

@VibeComponent({ id: "player-movement", label: "角色移动" })
class PlayerMovement {
	@VibeProperty(5, { label: "速度" })
	speed = 5;

	@VibeProperty(true, { label: "允许移动" })
	enabled = true;

	distanceTravelled = 0;
}
```

刷新资源库后，在节点树右键选择 **添加组件 → 角色移动 · 脚本**。检查器只显示使用 `@VibeProperty` 登记的公开实例字段。首版支持有限数字、布尔值和字符串，检查器的默认值取自装饰器参数。场景和 Prefab 保存脚本资源 GUID、组件 ID 及编辑过的属性值。组件 ID 默认使用类名，指定显式 ID 后可独立修改类名和显示名称。

导入时，编辑器按项目的 `tsconfig.json` 解析模块，在 Bun 的隔离执行上下文中求值脚本顶层代码，并将注册信息写入导入缓存。注册阶段支持 `vibe:script` 和项目 `Assets/` 内的模块，使用独立的全局对象并限制执行时间。检查器读取缓存中的元数据，组件构造和游戏生命周期由游戏运行阶段负责。

## 音频

在资源详情中可以播放、暂停音频，点击或拖动进度条跳转。在节点上添加 `AudioSource`，把 WAV 或 Ogg Vorbis 资源拖到「音频片段」槽。检查器可以设置音源音量、循环和主音量，也可以试听和停止。场景与 Prefab 保存音源设置和音频资源的 GUID，主音量在当前应用会话中生效。

SDL3_mixer 负责 2D 播放。脚本用 `AudioSource.play()` 播放绑定的片段，循环音源可作为背景音乐。用 `AudioSource.playOneShot(clip)` 播放可叠加的短音效，用 `AudioSource.stop()` 停止该音源。用 `AudioClip.load(path, true)` 预解码短音效，或用 `AudioClip.load(path, false)` 在播放时解码。音量范围为 0–1，可用 `AudioMixer.setMasterVolume(volume)` 调整整体输出。
- `Library/Imported/` 保存可重建的导入结果。新项目的 `.gitignore` 已排除整个 `Library/`。

## 网格与材质格式

- 网格包含顶点、索引、包围盒和子网格索引范围。OBJ 缓存格式 `VIBMESH2` 依次记录顶点数、子网格数、各子网格的起始索引和索引数量，以及顶点数据。导入器会自动重建旧缓存。
- `version: 2` 的 `.prefab` 在每个静态或骨骼网格渲染组件中分别保存 `mesh` 和 `materials`。两者分别引用网格和材质 GUID，`materials[n]` 对应第 `n` 个子网格，空槽使用默认材质。同一个网格可以被多个渲染器以不同的材质槽配置复用。旧文档中的节点级材质会迁移到该节点各渲染器的子网格槽。
- `version: 2` 的 `.material` 使用 `shader: "standard-lit"`，通过 `baseColor` 和 `baseColorTexture` 保存颜色和贴图 GUID，并保存 `alphaMode`、`alphaCutoff` 和 `doubleSided`。旧版材质可以直接打开，编辑后按新格式保存。
