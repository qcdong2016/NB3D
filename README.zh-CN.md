<h1 align="center">NB3D</h1>

<p align="center">
  <a href="https://github.com/qcdong2016/NB3D/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/qcdong2016/NB3D?style=flat-square&amp;color=e3a008"></a>
  <a href="https://github.com/qcdong2016/NB3D/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/qcdong2016/NB3D?style=flat-square"></a>
  <a href="https://github.com/qcdong2016/NB3D/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/qcdong2016/NB3D/main?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/qcdong2016/NB3D?style=flat-square"></a>
</p>

<p align="center"><a href="README.md">English</a> · <strong>简体中文</strong></p>

**NB3D（全称 Not Bad 3D）是一款由 AI 辅助开发的 3D 游戏引擎，主打简单好用的编辑器。** 在同一个窗口里搭建场景、绘制地形、调整组件，按下 ▶ 就能试玩。

## 编辑器截图

<p align="center">
  <img src="https://github.com/user-attachments/assets/6d936d11-b26a-46a5-8ae8-59df56a8258c" alt="编辑器" width="100%">
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/d040dce2-1b1b-4dd8-9793-9f2daf528b1c" alt="功能示例" width="49%"> <img src="https://github.com/user-attachments/assets/cde9e30c-fc00-4f42-a63e-804a0527e040" alt="材质" width="49%">
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/669ecde5-e52b-47fd-bfef-975f2dc4a0da" alt="灯光" width="49%"> <img src="https://github.com/user-attachments/assets/c6c854b9-4a80-4d0c-833a-bd23862a554c" alt="云杉林海" width="49%">
</p>

## 特色

- **组件式开发** — 在场景节点上组合内置组件和自定义脚本。以图中的平台为例，`Transform` 控制位置、旋转和缩放，`BoxCollider` 定义碰撞范围。
- **边玩边调** — 自由停靠场景、游戏、检查器和控制台面板。暂停时仍能调整运行中的物体，停止后回到原来的编辑场景。
- **用笔刷搭建地形** — 抬高、降低、平滑或设定高度，混合地表图层，用预制体种草、种树。点击边缘的空位就能扩展相邻地块。
- **用 TypeScript 写玩法** — 把脚本挂到场景节点上，用 `@NB3DProperty` 将参数暴露给检查器，调节跳跃力度等数值时无需改代码。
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

点击 **试玩**，在左侧选择示例，再点击 **开始**。

[示例源码](assets/examples/Assets/) · [反馈问题](https://github.com/qcdong2016/NB3D/issues) · [MIT 许可证](LICENSE)
