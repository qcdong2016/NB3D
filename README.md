# Vibe

Vibe 是独立的 C++ 场景引擎和原生 SolidJS 编辑器。引擎代码位于 `engine/`，QuickJS 绑定位于 `script/`，编辑器逻辑和 USS 样式位于 `editor/`。

## 构建

准备 CMake 3.25+、支持 C++20 的编译器、Bun 和 vcpkg。在本目录执行 `bun install`，并设置 `VCPKG_ROOT` 指向本机 vcpkg 目录。

使用 Xcode 生成工程并构建 Debug 编辑器。

```sh
cmake --preset xcode
cmake --build --preset xcode
open build-xcode/Vibe.xcodeproj
```

打开工程后，选择 `vibe-editor` scheme 即可运行。也可以直接执行 `./build-xcode/bin/vibe-editor`。

使用 Ninja 构建 Release 编辑器。

```sh
cmake --preset ninja
cmake --build --preset ninja
./build-ninja/bin/vibe-editor
```

原生构建会生成反射代码、打包编辑器脚本并复制运行资源。启动时请保留程序旁的 `editor/` 和 `assets/`。可用 `--project /path/to/project` 指定文件浏览器的根目录与场景资源的相对路径基准。

运行 `bun run typecheck` 会生成编辑器的 QuickJS 绑定声明并按 `tsconfig.json` 检查类型。该命令可在 CMake 配置前运行，也可用于补齐 IDE 中的引擎 API 类型。

## 使用

编辑器以空场景启动。通过 **File → 打开场景** 可以打开 `scene/multi-light.scene.json`。右键节点树可添加节点和组件。添加 `Terrain` 会生成带材质层和草地配置的默认地形。场景支持拖动旋转与滚轮缩放，使用地形笔刷时可按住 Ctrl 拖动以旋转视角。

## 项目与资源

从 **File → 新建项目** 创建项目。输入项目名称和一个空目录或新的项目目录。通过 **File → 打开项目** 选择项目目录或 `vibe.project.json`，也可在命令行通过 `--project` 打开。**Project → 项目设置** 可以修改项目名称。

- `Assets/` 保存源资源和对应的 `.meta`。两个文件一起移动、重命名或提交到版本库，GUID 会保持稳定。
- **Project → 导入贴图** 支持 PNG 和 BMP。导入会复制源文件，并在文件浏览器显示缩略图、尺寸、像素格式和 GUID。目标文件夹默认是 `Assets`。
- **Project → 刷新资源库** 扫描外部改动。源内容或 importer 版本变化时会重新导入，未变化的资源复用缓存。
- `Library/Imported/` 保存可重建的导入结果。新项目的 `.gitignore` 已排除整个 `Library/`。
