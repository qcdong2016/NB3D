# Vibe

Vibe 是独立的 C++ 场景引擎和原生 SolidJS 编辑器。源码统一放在 `packages/`。每个包用 `native/` 存放 C++，用 `editor/` 存放编辑器脚本，并通过自己的 `CMakeLists.txt` 将原生代码加入 `engine.node`。

- `packages/core/` 提供核心场景、渲染、Node-API 绑定和编辑器框架。绑定生成与发行工具分别位于仓库根目录的 `codegen/` 和 `scripts/`。
- `packages/terrain/` 提供地形渲染、笔刷和属性面板。`TerrainLayer` 和 `TerrainData` 是 C++ 的 `Resource` 子类，原生层负责读写资源、管理采样及植被实例，编辑器负责资源索引、引用解析与交互。
- `packages/import_slang/` 提供 Slang 编译器绑定、着色器导入和内置着色器。
- `packages/audio/` 提供音频播放、导入和预览。
- `packages/import_obj/` 提供 OBJ 解码与导入。
- `packages/import_gltf/` 使用 TinyGLTF 导入 glTF 2.0 网格、节点、骨骼与动画。
- `packages/editor_app/` 组装编辑器入口、导入器和组件扩展。

## 构建

准备 CMake 3.25+、支持 C++20 的编译器、Bun 1.4.3+ 和 vcpkg。在本目录执行 `bun install`，并设置 `VCPKG_ROOT` 指向本机 vcpkg 目录。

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

点击项目列表中的齿轮，或在工作区选择 **窗口 → 编辑器设置**，即可在抽屉内切换简体中文和 English。界面即时切换，语言偏好记录在用户目录的 `.vibe/language` 中。各包在自己的 `editor/text.ts` 定义 `{ cn, en }` 文案，界面使用 `t(text.key)` 取当前语言。带占位符的文案可传入参数，例如 `t(text.terrainPatchCount, { count: 4 })`。

## 打包分发

发布时使用 Bun 1.4.3 或更新版本。运行 `bun install --frozen-lockfile` 后，从项目根目录执行对应命令。

| 目标 | 命令 | ZIP 输出目录 |
| --- | --- | --- |
| macOS Apple Silicon | `bun run release:mac:arm64` | `build-release-mac-arm64/packages/` |
| macOS Intel | `bun run release:mac:x64` | `build-release-mac-x64/packages/` |
| Windows x64 | `bun run release:windows:x64` | `build-release-windows-x64/packages/` |

macOS 两个目标都可以在 Apple Silicon Mac 上构建，最低系统版本为 macOS 26。Windows 版在 Windows 的 x64 Visual Studio 开发者终端中构建。构建机需设置 `VCPKG_ROOT`，Ninja 应在 PATH 中。发布脚本优先使用 `CMAKE` 指定的路径，其次在 PATH 和已有构建缓存中查找 CMake。命令末尾可追加 CMake 配置选项。

ZIP 内含 `vite build` 生成的 `vibe-editor.js`、目标架构的 `engine.node` 及运行所需的资源。将 ZIP 完整解压到有写入权限的目录，使用与包架构匹配的 Bun 1.4.3 或更新版本运行 `bun ./vibe-editor.js`。复制或移动程序时请保留整个解压目录。

编辑器支持 `--project <目录或 vibe.project.json>` 和 `--frames <帧数>`。运行 `bun ./vibe-editor.js --frames 3` 可验证编辑器能否启动、渲染并退出。分发给其他 Mac 用户时，可以按发布渠道要求为原生模块做 Developer ID 签名和公证。

Slang 编译器封装位于 `packages/import_slang/native/`，编译进 `engine.node`。脚本通过自动绑定的 `EditorSlang` 使用引擎的 `Buffer` 传递数据。启动时，编辑器脚本通过同一接口编译内置 shader，再通过 `Shader.setCompiledShaders()` 将目标代码和绑定信息交给渲染层。分发包附带内置 shader 源码和 Slang 动态库，Windows 包也附带生成 DXIL 所需的动态库。

## 原生模块

`engine.node` 提供 `start(title, width, height, frameLimit?)`、`step(prepareScene?, handleEscape?, canClose?)` 和 `stop()`。`start` 返回原生 UI 接口。窗口请求关闭时，`canClose` 可返回 `false` 以保持窗口打开。

用 `app.mainViewport()` 获取主视口，通过 `viewport.sceneRoot()` 访问场景根节点，再用 `viewport.setCamera(camera)` 指定相机。主视口可见时，`prepareScene(width, height)` 接收渲染目标的像素尺寸。`new Viewport()` 创建独立场景，`viewport.createView()` 创建共享该场景的视口，可单独设置相机。`viewport.shareScene(source)` 将现有视口切换到另一个视口的场景，保留自己的相机。

`engine.observeScene(root, listener, target?)` 订阅节点的增删、移动、可见性、名称、组件及图层变化。传入 `target` 节点 ID 后，变换和组件属性事件只针对该节点；调用 `engine.observeScene()` 解除订阅。事件在原生调用结束后分发，因此监听器可以安全地再次访问或修改场景。

用 `element.setViewport(viewport)` 在 UI 元素内显示视口，或用 `app.setWindowViewport(viewport)` 将视口铺满窗口。无参调用可解除绑定。多个元素绑定同一视口时共用一张纹理，按面积最大的可见元素确定尺寸。视口默认在可见时逐帧更新。静态预览可调用 `viewport.setUpdateOnDemand(true)`，在内容或相机变更后调用 `viewport.requestUpdate()`，尺寸变化会自动触发重绘。

编辑器按功能分目录：

- `packages/core/editor/assets/` 管理资源索引、导入、预览和文件浏览。
- `packages/core/editor/inspector/` 管理节点及资源的属性检查与编辑。
- `packages/core/editor/scene/` 管理场景和 Prefab 文档、层级树、视口和 Gizmos。
- `packages/core/editor/project/` 管理项目状态、项目存储和项目选择界面。
- `packages/core/editor/workspace/` 组装工作区面板、停靠布局和对话框。
- `packages/core/editor/runtime/` 管理原生模块启动与渲染桥接。通用控件与菜单分别位于 `packages/core/editor/ui/` 和 `packages/core/editor/menu/`。

`Popover` 接收触发控件作为锚点，在浮层中渲染内容，并可指定初始焦点。它处理窗口边缘定位、外部点击、Escape 和关闭后的焦点返回。`Dropdown` 在此基础上提供单选列表，从 `value` 读取值并通过 `onChange` 通知修改。

编辑器内的拖放使用 `packages/core/editor/ui/drag.ts`。来源通过 `DragData.set(format, value)` 提供类型化数据，并用 `startDrag` 声明允许的动作、预览内容和指针热点。目标用 `registerDropTarget` 注册支持的数据格式，决定接收条件和投放动作。拖动阈值、指针捕获、预览和取消由公共层处理。窗口停靠、分隔条、视口、色板和音频进度条使用同一套指针手势接口。

## 使用

打开项目时，编辑器优先载入项目的启动场景。没有设置启动场景时，编辑器会打开一个未保存的新场景。每个新场景都有一个根节点和一个朝向原点的相机子节点。新建 Prefab 只创建根节点。

通过 **文件 → 新建场景** 或 **新建 Prefab** 创建文档，也可以右键资源文件夹创建。首次使用 **文件 → 保存** 时，在 `Assets/` 下选择保存位置并填写文件名。编辑器会自动补全场景的 `.scene` 或 Prefab 的 `.prefab` 后缀。在文件浏览器里双击对应文件即可打开。关闭或切换文档、返回项目列表或退出前，编辑器会提示处理未保存的更改。

编辑场景时，使用 **文件 → 实例化 Prefab** 将已保存的 Prefab 加到选中节点下。实例是可独立编辑并随场景保存的副本。

右键节点树可添加节点和组件。可以直接打开示例项目的 `Assets/Terrain/Clearing.scene`，选中「地形」节点体验笔刷。添加 `Terrain` 时会在 `Assets` 下创建一份平坦的 `TerrainData`。也可以从资源面板新建 `.terraindata` 并拖到地形组件的数据槽。默认网格为 64 × 64，绘制前可在资源检查器调整尺寸（每边须为区块大小 16 的倍数）和网格间距。

- 在「创建相邻地形」页，点击带加号的空位创建等大的相邻地形，当前选择和视角保持不变。点击已有地形可切换选中项，查看它四周的空位。新地形使用独立的 TerrainData，沿用网格、图层和草木原型，自动连接兼容的相邻地块。开启「填充相邻高度」可选择延伸边缘或镜像，关闭时只对齐接缝，内部保持平坦。
- 在组件检查器的「雕刻」页，通过下拉框选择抬高、降低、平滑或设定高度，调整半径和强度，在视口按住左键拖动。Shift 可临时降低，Ctrl 拖动旋转视角，滚轮缩放。
- 新建 `.terrainlayer`，设置贴图、颜色和平铺尺寸。在涂层工具中拖到四个槽位之一，点击编号选择笔刷。第一层是默认底色，替换图层会保留该槽位的权重。
- 在「种草」或「种树」页中，将 `.prefab` 或模型的 Prefab 子资源拖入添加区，选择编号，设置最小间距和随机缩放范围。按住 Shift 或勾选页内的擦除选项移除当前原型的实例。植被使用预制体中的静态网格及其材质，不运行脚本、动画或碰撞组件。
- 保存场景或预制体时一并保存绘制结果。多个地形引用同一份数据时共享编辑结果。需要拼接不同地块时，请使用独立的数据资源、相同的图层和网格间距，对齐边缘后在「浏览」页连接。

## 项目与资源

在 Dashboard 点击 **新建**，选择父目录并输入项目名称。编辑器会在父目录下创建同名项目文件夹。通过 **导入项目** 选择已有项目目录，也可在命令行通过 `--project` 打开。项目列表中的 **打开目录** 会打开系统文件管理器，**移除** 会把项目从最近列表取消登记，磁盘上的工程文件会保留。

- `Assets/` 保存源资源和对应的 `.meta`。两个文件一起移动、重命名或提交到版本库，GUID 会保持稳定。
- 每个资源引用保存为一个字符串。`"uid://<GUID>"` 按 `.meta` 里的 GUID 查找，`"res://Assets/目录/文件"` 按固定项目路径查找。编辑器新建引用时默认使用 UID。引用必须包含对应的协议前缀。
- **File → 导入资源** 支持 PNG、BMP、OBJ、GLTF、GLB、Slang、WAV、OGG 和 TypeScript。导入会复制源文件到 `Assets/` 下的目标文件夹。资源详情显示贴图预览、模型统计、音频时长、脚本组件标签或资源 GUID。
- Slang importer 为使用 `[shader("...")]` 标记的入口生成 Metal 和 SPIR-V，并把目标代码与反射写入 `Library/Imported/` 下的 `.vshader`。同目录和 `Assets/` 根目录下的模块可用于 `import` 和 `#include`。导入器会在项目 shader 源文件、头文件或编译器版本变化时更新缓存。资源详情会显示入口数或编译诊断。
- 编辑器在资源树中把 `Internal/Models/` 作为与 `Assets/` 平级的只读资源目录。模型直接引用编辑器自带文件，导入结果写入当前项目的 `Library/Imported/`。
- 在场景或 Prefab 的节点树中右键选择 **添加模型**，可使用已导入的 OBJ。导入器按 OBJ 的 `usemtl` 分组建立子网格，槽位按首次出现的顺序排列。材质属性在编辑器里绑定。
- 在文件浏览器中右键点击 `Assets/` 下的目录，选择 **新建材质**。单击 `.material` 可在检查器中修改基础颜色、贴图、透明模式和双面设置。把材质拖到渲染组件的对应材质槽即可分配。编辑共享材质会立即更新当前文档中使用它的渲染器。
- 选择 `.material` 或 glTF 模型中的材质子资源，预览面板会在球体上显示材质。拖动可旋转球体，滚轮可缩放，双击可重置。修改材质后，预览会保留当前角度和缩放。
- **File → 刷新资源库** 扫描外部改动并重新加载打开的文档所引用的资源。源内容或 importer 版本变化时会重新导入，未变化的资源复用缓存。视口上的缺失资源按钮可以逐个定位受影响的节点，检查器会列出相应的资源引用。
- **Window → 控制台** 按级别显示引擎日志和脚本构建诊断，支持复制和清空。脚本构建失败时会自动打开控制台。

## TypeScript 脚本组件

新建项目会复制 `package.json`、`tsconfig.json`、`vite.config.mjs`、`solid.mjs`、`vibe-script.d.ts` 和引擎本次构建生成的 `bind.d.ts`。脚本可以直接使用声明中的引擎全局类型。编辑器自带 SolidJS 运行时和 TSX 编译器。需要代码补全或手动构建脚本时，在项目目录运行一次 `bun install`。

```ts
// Health.ts
import { VibeComponent, VibeProperty } from "vibe:script";

@VibeComponent({ label: "生命值" })
export class Health {
	@VibeProperty(Number, { label: "生命值", min: 0, max: 100 })
	value = 100;
}
```

每个脚本文件最多登记一个 `@VibeComponent`。需要引用其他脚本组件时，通过类导入并传给 `VibeProperty`：

```ts
// PlayerMovement.ts
import { VibeComponent, VibeProperty } from "vibe:script";
import { Health } from "./Health";

@VibeComponent({ label: "角色移动" })
export class PlayerMovement {
	@VibeProperty(Number, { label: "速度", description: "每秒移动距离", min: 0, step: 0.1 })
	speed = 5;

	@VibeProperty(Node, { label: "跟随目标" })
	target: Node | null = null;

	@VibeProperty(Camera, { label: "观察相机" })
	camera: Camera | null = null;

	@VibeProperty(Health, { label: "生命值组件" })
	health: Health | null = null;
}
```

`VibeProperty` 的第一个参数是构造器。检查器支持 `Number`、`Boolean`、`String`、引擎向量和颜色、`Node`、原生组件，以及由 `@VibeComponent` 登记的脚本类。第二个参数可配置 `label`、`description`、`readOnly`、`min`、`max` 和 `step`。数值范围和步长用于数值及向量编辑控件。

刷新资源时，编辑器通过 `bun check --noCheck` 检查语法，再扫描源码中的装饰器生成反射描述符。语法或装饰器声明有误时，控制台显示文件、行号和列号，检查器继续使用上次成功的索引。反射不会执行脚本模块。反射支持直接声明的类、命名导入和别名、命名空间导入及直接类继承。装饰器配置支持静态对象和字面量常量。数字、字符串和布尔字面量可作为检查器默认值，计算表达式和对象初始化留给脚本执行时处理。

把层级树里的节点拖到引用字段，检查器会匹配所声明的类型。也可以从检查器拖动具体组件的手柄。有多个匹配项时可在字段中选择。引用限于当前文档，实例化 Prefab 时会映射到该实例的节点和组件。

脚本反射索引保存在 `Library/Scripts/components.json`，源码和相关配置未变时可以在重开项目后复用。每个脚本资源最多登记一个组件，场景通过脚本资源 UID 定位它。项目的 `bun run build` 仍可用于完整类型检查和生成脚本产物。

## 示例集

新建项目时选择 **示例项目**，编辑器会把完整示例项目复制到所选目录。也可以在仓库根目录运行 `bun run editor --project assets/examples`，点击 **试玩** 打开示例选择页。从左侧列表选择示例，在右侧查看介绍和操作方式，点击 **开始** 进入场景。点击左上角的 **返回示例集** 回到选择页。

- **光轨** 演示 3D 场景上的 SolidJS 控制栏。六盏灯分别变速运动或改变亮度。切换静止、0.5×、1× 和 2× 可以改变整体节奏。展开「灯光」并选中灯，可以在检查器里临时调整转速、振幅和周期。要保存参数，停止试玩后打开 `Assets/MovingLights/LightStage.scene` 编辑。
- **星阵** 演示纯 SolidJS 的四关解谜游戏。点击一个方格会翻转该格和上下左右的邻格，点亮全部九格即可进入下一关。
- **地形 · 林间小径** 展示地形图层与草木预制体。点击右上角的 **全景**、**林间** 或 **俯视** 切换视角。

## 用 SolidJS 开发游戏 UI

右键 `Assets/` 下的文件夹，选择 **新建 → 新建 SolidJS UI**。编辑器会创建一个带计数按钮的 `.tsx` 脚本。右键场景节点，选择 **添加组件**，挂载刚创建的脚本。将场景保存为启动场景后点击 **试玩** 查看界面。

```tsx
import { createSignal } from "solid-js";
import { VibeComponent, type GameScript, type ScriptContext } from "vibe:script";

@VibeComponent()
export class GameMenu implements GameScript {
	render({ openScene }: ScriptContext) {
		const [count, setCount] = createSignal(0);
		return <div style={{ padding: "16px", gap: "8px" }}>
			<button onClick={() => setCount(n => n + 1)}>{"点击次数 " + count()}</button>
			<button onClick={() => openScene("res://Assets/Level.scene")}>进入关卡</button>
		</div>;
	}
}
```

项目可以从 `solid-js` 和 `solid-js/store` 导入响应式 API。TSX 使用 Solid Universal 渲染到游戏视口的原生 UI 层，布局和样式沿用编辑器支持的 Flex 和 USS 属性。使用 `style` 设置样式，浏览器 DOM 和 `solid-js/web` 不适用于这个渲染器。示例中的 `Level.scene` 可替换为项目里的场景路径或 `uid://` 引用。

脚本的 `render` 在 `onStart` 完成后挂载一次。节点离开场景、切换场景或停止试玩时，Solid 自动卸载组件并执行 `onCleanup`。暂停期间游戏脚本的更新和 UI 事件处理暂停。调用 `openScene` 会在当前帧结束后切换试玩场景，保留启动配置和编辑状态。

## 试玩

1. 在自己的项目中，保存默认场景或新建一个 `.scene` 文件。试玩按层级深度优先顺序使用第一个相机。
2. 在资源目录中新建 TypeScript 脚本，右键节点选择 **添加组件** 挂载脚本。在检查器里修改 `@VibeProperty` 字段，保存时字段值和引用会随场景写入。
3. 点击标题栏的 **试玩** 并选择启动场景。之后可通过 **文件 → 设置启动场景** 更换。项目将场景的资源引用保存在 `vibe.project.json` 的 `startupScene` 字段。
4. 试玩自动切到 **游戏** 标签页。切回 **场景** 可以用编辑器相机观察和操作正在运行的物件。拖动标签到停靠区侧面的箭头，可以并排查看两台相机的画面。未试玩时，游戏视口显示当前文档的相机预览，脚本不会启动。
5. 点击 **暂停** 冻结脚本更新，再次点击可继续。暂停时仍可编辑运行中的节点并查看两个视口的变化。点击 **停止** 或按 Escape 返回原来的编辑视图。菜单或拖动操作开启时，Escape 先取消当前操作。

每次试玩都创建独立的场景和脚本实例。正在编辑启动场景时，试玩包含尚未保存的修改。正在编辑其他文档时，试玩读取磁盘上的启动场景。节点树跟随运行中的场景和层级变化。停止后丢弃试玩期间的修改，恢复原文档、选择、树的展开状态和编辑器相机。

示例集新增 **方块跳跃寻星**：WASD 或方向键移动，Space 跳跃，碰到金色星币即可加分；掉落会回到起点，收齐星币后可重玩。关卡用圆角 Blender 方块拼成草地、泥土和石材平台，方块角色的手臂和腿会随行走与跳跃摆动。

### 图层与相机

节点在检查器中选择一个 **图层**。点击旁边的 **…** 可编辑项目图层名称，名称保存在 `vibe.project.json` 的 `layers` 中。场景和 Prefab 按编号保存图层，父子节点可分别设置。

游戏相机的 **剔除遮罩** 与场景工具栏的 **场景可见图层** 分别控制各自可见的层。选中表示可见。第 31 层保留给网格、选中轮廓和变换手柄，普通相机默认显示第 0 至 30 层。图层筛选不影响节点树、游戏脚本或 SolidJS 界面。

```ts
node.layer = 8;
camera.cullingMask &= ~(1 << 8); // 隐藏第 8 层
camera.cullingMask |= 1 << 8;    // 显示第 8 层
```

在 **光轨** 示例中，第 8 层的灯位标记默认只在场景视口显示。选中相机，在剔除遮罩里勾选第 8 层可以让标记出现在游戏里。取消勾选第 9 层可以隐藏游戏中的星环雕塑，场景视口仍可编辑它。

### 脚本运行

编辑器用 Bun 在内存中构建场景挂载的脚本及其依赖。脚本类使用无参构造器，所有组件的字段和引用都在首次调用 `onStart` 前绑定。生命周期回调均为可选的同步方法。`onUpdate` 的时间增量以秒为单位，排除暂停时间。节点离开场景或试玩结束时，已启动的组件会收到一次 `onExit`。

```ts
import { VibeComponent, VibeProperty, type GameScript, type ScriptContext } from "vibe:script";

@VibeComponent()
export class SpawnMarker implements GameScript {
	@VibeProperty(Number, { label: "存活秒数", min: 0 })
	lifetime = 2;

	private marker = new Node();

	onStart({ node, camera }: ScriptContext) {
		this.marker.setName("Marker");
		node.addChild(this.marker);
		const center = camera.getNode()!.worldMatrix().transformPoint(new Vector3(0, 0, 4));
		const { x, y, z } = center;
		const lines = this.marker.createComponent(DebugRenderer)!;
		lines.setPersistent(true);
		lines.addBox(new Vector3(x - 0.5, y - 0.5, z - 0.5),
			new Vector3(x + 0.5, y + 0.5, z + 0.5), new Color(1, 0.8, 0.2, 1));
	}

	onUpdate(deltaTime: number) {
		if (!this.marker.parent()) return;
		this.lifetime -= deltaTime;
		if (this.lifetime <= 0) this.marker.removeFromParent();
	}

	onExit() {
		this.marker.removeFromParent();
	}
}
```

`ScriptContext` 提供挂载节点 `node`、当前场景根节点 `root`、游戏相机 `camera` 和场景切换方法 `openScene`。游戏脚本中的 `app.mainViewport()` 返回试玩视口。脚本构建或回调出错时，可在控制台查看诊断。

`onFixedUpdate` 以 60Hz 在物理模拟前调用，适合读取跳跃按键并驱动 `CharacterController`。控制器节点上添加此组件后，可用 `move(displacement)` 提交本个固定步的水平位移，`isGrounded` 查询落地状态，`jump(speed)` 起跳，`velocity` 读取或设置速度。输入提供 Unity 风格的 `getAxis("Horizontal" | "Vertical")`、`getButton("Jump" | "Submit" | "Cancel" | "Fire1")` 及 `getButtonDown/Up`；默认方向键与 WASD 对应水平/垂直轴，Space 跳跃，Enter 确认，Escape 取消，鼠标左键为 Fire1。也可用 `isKeyPressed` / `isKeyReleased` 和 `isMouseButtonDown/Pressed/Released` 查询原始输入，`mouseDelta()` 返回本帧相对位移；窗口失焦时游戏输入会停用。

```ts
import { VibeComponent, VibeProperty, type GameScript } from "vibe:script";

@VibeComponent({ label: "玩家移动" })
export class PlayerMovement implements GameScript {
	@VibeProperty(CharacterController, { label: "角色控制器" })
	controller: CharacterController | null = null;

	@VibeProperty(Number, { label: "移动速度", min: 0, step: 0.1 })
	speed = 6;

	@VibeProperty(Number, { label: "跳跃速度", min: 0, step: 0.1 })
	jumpSpeed = 6;

	onFixedUpdate(fixedDeltaTime: number) {
		const x = Input.getAxis("Horizontal");
		const z = Input.getAxis("Vertical");
		const length = Math.hypot(x, z) || 1;
		this.controller?.move(new Vector3(x / length * this.speed * fixedDeltaTime, 0, z / length * this.speed * fixedDeltaTime));
		if (Input.getButtonDown("Jump")) this.controller?.jump(this.jumpSpeed);
	}

	onTriggerEnter(other: Node) {
		console.log("触发器进入：", other.name());
	}
}
```

碰撞节点上的脚本可实现 `onCollisionEnter/Exit(other, context)` 和 `onTriggerEnter/Exit(other, context)` 接收另一节点。`PhysicsWorld.setLayerCollision(a, b, enabled)` 设置 0–15 层之间的物理碰撞矩阵；它与相机的渲染剔除层相互独立。

## glTF 模型与骨骼动画

1. 在 **File → 导入资源** 选择 `.gltf` 或 `.glb`。外部缓冲和贴图文件须位于模型目录或其子目录。导入会复制这些文件并保留相对路径，资源刷新会纳入依赖文件的变更。
2. 展开模型文件，可查看同名 Prefab、网格、动画片段、材质和贴图。每个被使用的 glTF `skin` 对应一个骨骼子资源，共用同一个 `skin` 的网格共用这份骨骼。静态模型不生成骨骼。
3. 在场景或 Prefab 的节点树中右键选择 **添加模型**。导入器使用 glTF 的默认场景，未指定时使用首个场景。模型保留节点层级、网格与子网格。基础颜色、基础颜色贴图和透明模式使用引擎现有材质，未指定材质的槽使用默认材质。
4. 选中模型根节点，在 **Animation Player** 中查看动画片段引用。骨骼平移、旋转和缩放支持 `STEP`、`LINEAR` 和 `CUBICSPLINE`。场景与 Prefab 保存网格、材质、骨骼和动画片段的子资源 UUID，以及实例内的关节和动画目标节点引用。

拖入模型文件和拖入它的 Prefab 子资源都会实例化同一个 Prefab。每个实例都有独立的节点层级和动画目标。拖到场景视口会在落点放置模型。拖到节点树的节点中间会创建子节点，拖到节点上沿或下沿可在同一层级插入。拖入网格子资源会创建一个静态网格节点，使用绑定姿势的顶点。网格、材质和贴图子资源也可拖入检查器的对应资源槽，同一模型的动画片段可拖入其 Animation Player 的片段选择框。

模型的 `.meta` 在 `subassets` 下记录每项子资源的 UUID 和类型。Prefab 使用固定标识 `@source/prefab`，随源文件改名。其他子资源按名称记录，例如 `subassets.Body`。同名项会加序号，无名项使用源资源标识。保留源文件对应的 `.meta`，即可在重导入和重建缓存时复用这些 UUID。资源索引建立时，编辑器使用这些 UUID 生成只读 Prefab，无需在 `Assets/` 下另存文件。

导入器写入 core 的通用 `.vmodel`，其中保存节点层级、网格、材质、贴图、骨骼和动画曲线。每份骨骼有独立的数据段，`ModelAsset.loadSkeleton(artifact, index)` 通过 `ResourceCache` 加载 C++ 的 `Skeleton` 资源。它按蒙皮索引顺序保存关节名称、源节点、父关节、静止姿势和逆绑定矩阵。`SkinnedMeshRenderer` 共享骨骼资源，每个实例单独绑定场景中的关节节点。场景加载和动画播放只读取内部产物。每个蒙皮支持最多 128 个关节。顶点使用最强的四个关节权重并重新归一化。当前导入范围为三角网格与节点变换动画，金属度、粗糙度、法线贴图、形态目标动画和压缩网格留待后续支持。

## 音频

在资源详情中可以播放、暂停音频，点击或拖动进度条跳转。在节点上添加 `AudioSource`，把 WAV 或 Ogg Vorbis 资源拖到「音频片段」槽。检查器可以设置音源音量和循环。场景与 Prefab 保存音源设置和音频资源的 GUID。

SDL3_mixer 负责 2D 播放。脚本用 `AudioSource.play()` 播放绑定的片段，循环音源可作为背景音乐。用 `AudioSource.playOneShot(clip)` 播放可叠加的短音效，用 `AudioSource.stop()` 停止该音源。用 `AudioClip.load(path, true)` 预解码短音效，或用 `AudioClip.load(path, false)` 在播放时解码。音量范围为 0–1，可用 `AudioMixer.setMasterVolume(volume)` 调整整体输出。
- `Library/Imported/` 保存可重建的导入结果。新项目的 `.gitignore` 已排除整个 `Library/`。

## 场景与 Prefab 格式

文档类型由文件后缀决定，场景使用 `.scene`，Prefab 使用 `.prefab`。两者共用 JSON 格式，顶层只有版本号 `version`（当前为 8）、根节点 UID `root` 和平铺的 `objects`。节点用 `parent` 指向父节点，根节点省略该字段。原生组件和脚本组件用 `node` 指向所属节点。保存时按节点 UID 排序，每个节点的组件紧跟在所属节点后。记录可以前向引用。兄弟节点由 `order` 决定顺序，默认值为 0，相同顺序值按 UID 排序。同一节点上的组件依照它们在数组中出现的顺序加载。

```json
{
  "version": 8,
  "root": "nid://000000000001",
  "objects": [
    {
      "type": "Node",
      "id": "nid://000000000001",
      "name": "Player",
      "position": [0, 1, 0]
    },
    {
      "type": "Node",
      "id": "nid://000000000002",
      "parent": "nid://000000000001",
      "name": "View",
      "rotation": [15, 0, 0]
    },
    {
      "type": "Camera",
      "node": "nid://000000000002"
    },
    {
      "type": "Script",
      "node": "nid://000000000001",
      "script": "res://Assets/PlayerMovement.ts",
      "values": {
        "target": { "node": "nid://000000000002" },
        "camera": { "node": "nid://000000000002", "component": "Camera" }
      }
    }
  ]
}
```

节点 UID 使用 `nid://` 和 12 位小写十六进制字符，在文档内唯一。编辑器生成随机 UID，改名和调整层级时保留。实例化 Prefab 会给实例中的节点分配新的 UID，并保留实例内部的引用关系。

- 节点的 `position`、`rotation`、`scale` 均按 XYZ 排列。旋转使用角度，矩阵按 Y、X、Z 旋转顺序组合。默认平移和旋转为零，默认缩放为 `[1, 1, 1]`。只有变换确实带剪切时才写入 `shear`，按 XY、XZ、YZ 排列。
- 原生组件通过反射保存 `properties`。资源引用写入资源 UID，节点和组件引用沿用下文的节点定位格式，引用数组保留槽位顺序。普通值只记录与构造默认值不同的属性。地形组件在 `state.data` 中引用 TerrainData，在 `state.neighbors` 中记录邻接节点。高度、混合权重、图层引用和植被原型及实例保存在 TerrainData 中。
- 脚本字段的 `{ "node": "nid://000000000002" }` 指向节点，增加 `"component": "Camera"` 后指向该节点的原生组件。脚本组件引用使用 `{ "node": "nid://000000000002", "script": "uid://…" }`。重复挂载的同一脚本可用从零开始的 `occurrence` 指定，省略时为第一个。编辑器保存的脚本资源引用一般使用稳定的 `uid://…`。

## 网格与材质格式

- 网格包含顶点、索引、包围盒和子网格索引范围。OBJ 缓存格式 `VIBMESH2` 依次记录顶点数、子网格数、各子网格的起始索引和索引数量，以及顶点数据。导入器会自动重建旧缓存。
- `StaticMeshRenderer` 和 `SkinnedMeshRenderer` 的 `materials` 按子网格顺序保存材质引用。导入的 glTF Prefab 会为各个渲染组件绑定模型原有的网格和材质。单独拖入 Mesh 子资源时，材质槽为空，渲染时使用默认材质。
- `version: 3` 的 `.material` 使用 `shader: "standard-lit"`，通过 `baseColor` 和 `baseColorTexture` 保存颜色和贴图引用，并保存 `alphaMode`、`alphaCutoff` 和 `doubleSided`。
