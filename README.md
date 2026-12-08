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

## 使用

编辑器以空场景启动。通过 **File → 打开场景** 可以打开 `scene/multi-light.scene.json`。右键节点树可添加节点和组件。添加 `Terrain` 会生成带材质层和草地配置的默认地形。场景支持拖动旋转与滚轮缩放，使用地形笔刷时可按住 Ctrl 拖动以旋转视角。
