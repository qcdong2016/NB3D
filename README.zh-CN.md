<h1 align="center">Vibe</h1>

<p align="center">
  <a href="https://github.com/qcdong2016/Vibe/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/qcdong2016/Vibe?style=flat-square&amp;color=e3a008"></a>
  <a href="https://github.com/qcdong2016/Vibe/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/qcdong2016/Vibe?style=flat-square"></a>
  <a href="https://github.com/qcdong2016/Vibe/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/qcdong2016/Vibe/main?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/qcdong2016/Vibe?style=flat-square"></a>
</p>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

**Vibe 是一款由 AI 辅助开发的 3D 游戏引擎，主打简单好用的编辑器。** 在同一个窗口里搭建场景、绘制地形、调整组件，按下 ▶ 就能试玩。

## 编辑器截图

[![方块跳跃寻星示例，场景视图和游戏视图并排显示，检查器显示所选平台的 Transform 和 BoxCollider](docs/screenshots/block-jump.jpg)](docs/screenshots/block-jump.jpg)

**方块跳跃寻星** · 左边看关卡布局，右边看玩家视角。暂停试玩后，可以选中平台，调整位置和碰撞范围。

| 地形编辑 · 林间小径 | 项目管理 |
| :---: | :---: |
| [![绘制林间小径的地形笔刷和草木预制体](docs/screenshots/terrain.jpg)](docs/screenshots/terrain.jpg) | [![项目列表、搜索框和所选项目的详情](docs/screenshots/projects.jpg)](docs/screenshots/projects.jpg) |
| 雕刻起伏，画出小径，沿路种下草木。 | 搜索、收藏和打开项目，也可以直接导入已有项目。 |

## 特色

- **组件式开发** — 在场景节点上组合内置组件和自定义脚本。以图中的平台为例，`Transform` 控制位置、旋转和缩放，`BoxCollider` 定义碰撞范围。
- **边玩边调** — 自由停靠场景、游戏、检查器和控制台面板。暂停时仍能调整运行中的物体，停止后回到原来的编辑场景。
- **用笔刷搭建地形** — 抬高、降低、平滑或设定高度，混合地表图层，用预制体种草、种树。点击边缘的空位就能扩展相邻地块。
- **用 TypeScript 写玩法** — 把脚本挂到场景节点上，用 `@VibeProperty` 将参数暴露给检查器，调节跳跃力度等数值时无需改代码。
- **用 SolidJS 写游戏界面** — 用 TSX 和响应式状态制作计分板、菜单或完整的解谜游戏。编辑器和游戏 UI 共用一套原生界面系统。
- **复用场景资源** — 导入 OBJ 和 glTF 模型，预览网格、材质和音频。将节点保存为预制体，在多个场景中复用。

## 技术选型

| 模块 | 技术 | 用途 |
| --- | --- | --- |
| [引擎核心](packages/core/native/) | C++20、Node-API | 场景、组件和资源管理，向 TypeScript 暴露原生接口 |
| [编辑器](packages/core/editor/) | TypeScript、SolidJS、Bun、Vite | 编辑器面板、交互和脚本运行 |
| [原生界面](packages/core/native/ui/) | Yoga、FreeType、SDL3 GPU | 布局、文字和界面绘制 |
| [图形与着色器](packages/import_slang/) | SDL3 GPU、Slang | 渲染与着色器编译 |
| [物理](packages/physics/) | Jolt Physics | 刚体、碰撞检测和角色移动 |
| [音频](packages/audio/) | SDL3_mixer | 声音播放与资源预览 |
| [构建](CMakePresets.json) | CMake、vcpkg | 原生模块构建与依赖管理 |

## 运行示例

在 macOS 上安装 Xcode、CMake 3.25+、Bun 1.4.3+ 和 vcpkg，将 `VCPKG_ROOT` 指向 vcpkg 安装目录。在仓库根目录运行以下命令。

```sh
bun install
cmake --preset xcode
cmake --build --preset xcode
bun run editor --project assets/examples
```

点击 **试玩**，在左侧选择示例，再点击 **开始**。想试试地形笔刷，可以打开 [Clearing.scene](assets/examples/Assets/Terrain/Clearing.scene)，选中「地形」节点。

在[云杉林海](assets/examples/Assets/Forest/Forest.scene)中操控机器人穿行于 44,357 棵树之间。用 WASD 跑动、Shift 冲刺、空格跳跃，按住右键拖动或用 Q/E 转向，按 B 返回。右上角显示 FPS。从出生点向前跑约 30 米即可到达溪边。草地、苔地、泥土和碎石按地形权重混合。试玩时溪水沿河道流动，[草丛与岩石](assets/examples/HighlandModels.blend)按角色位置分块加载。打开[树木源文件](assets/examples/ForestModels.blend)可编辑三种树形。每个预制体的 `LODGroup` 共用一组材质槽，近景网格使用 `mesh`，其余最多七档使用 `lowerMeshes`。`screenHeights` 按降序记录各档的屏幕高度占比下限，低于最后一档时剔除。拖动彩色档位上方的刻度条可预览，拖动分界线可调整阈值。将 `fadeMode` 设为 `LODFadeMode.CrossFade` 可开启交叉淡化，`LODFadeMode.None` 表示直接切换。按时间淡化默认持续 0.25 秒，可通过 `LODGroup.setCrossFadeAnimationDuration(seconds)` 全局设置，参数必须为正数。关闭 `animateCrossFade` 后，`fadeWidths` 指定各档末尾用于过渡的区间比例。

[示例源码](assets/examples/Assets/) · [反馈问题](https://github.com/qcdong2016/Vibe/issues) · [MIT 许可证](LICENSE)
