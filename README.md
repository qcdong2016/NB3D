<h1 align="center">NB3D</h1>

<p align="center">
  <a href="https://github.com/qcdong2016/NB3D/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/qcdong2016/NB3D?style=flat-square&amp;color=e3a008"></a>
  <a href="https://github.com/qcdong2016/NB3D/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/qcdong2016/NB3D?style=flat-square"></a>
  <a href="https://github.com/qcdong2016/NB3D/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/qcdong2016/NB3D/main?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/qcdong2016/NB3D?style=flat-square"></a>
</p>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

**NB3D (Not Bad 3D) is a 3D game engine developed with AI assistance, with a focus on an easy-to-use editor.** Build scenes, paint terrain, and tune components in one window. Press ▶ to play.

## Screenshots

<p align="center">
  <img src="https://github.com/user-attachments/assets/6d936d11-b26a-46a5-8ae8-59df56a8258c" alt="Editor" width="100%">
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/d040dce2-1b1b-4dd8-9793-9f2daf528b1c" alt="Example browser" width="49%"> <img src="https://github.com/user-attachments/assets/cde9e30c-fc00-4f42-a63e-804a0527e040" alt="Materials" width="49%">
</p>

<p align="center">
  <img src="https://github.com/user-attachments/assets/669ecde5-e52b-47fd-bfef-975f2dc4a0da" alt="Lighting" width="49%"> <img src="https://github.com/user-attachments/assets/c6c854b9-4a80-4d0c-833a-bd23862a554c" alt="Spruce Forest" width="49%">
</p>

## Features

- **Component-based development** — Combine built-in components and custom scripts on scene nodes. For example, `Transform` controls position, rotation, and scale, while `BoxCollider` defines the collision bounds.
- **Tune a running game** — Dock the Scene, Game, Inspector, and Console panels where you want them. Pause to adjust objects, then stop to return to the original scene.
- **Shape terrain with brushes** — Raise, lower, smooth, or set the height of the ground. Blend surface layers, paint grass and tree prefabs, and click an empty space at the edge to add a neighboring tile.
- **Write gameplay in TypeScript** — Attach scripts to scene nodes and expose fields with `@NB3DProperty`. Adjust values like jump strength in the Inspector without editing code.
- **Build game UI with SolidJS** — Use TSX and reactive state for a score display, a menu, or an entire puzzle game. The editor and games share the same native UI system.
- **Reuse assets across scenes** — Import OBJ and glTF models, preview meshes, materials, and audio, and save nodes as reusable prefabs.

## Technology

| Module | Stack | Role |
| --- | --- | --- |
| [Engine](packages/core/native/) | C++20, Node-API | Scenes, components, resources, and native bindings for TypeScript |
| [Editor](packages/core/editor/) | TypeScript, SolidJS, Bun, Vite | Editor panels, interaction, and script execution |
| [Native UI](packages/core/native/ui/) | Yoga, FreeType, SDL3 GPU | Layout, text, and UI rendering |
| [Graphics and shaders](packages/import_slang/) | SDL3 GPU, Slang | Rendering and shader compilation |
| [Physics](packages/physics/) | Jolt Physics | Rigid bodies, collision detection, and character movement |
| [Audio](packages/audio/) | SDL3_mixer | Playback and asset previews |
| [Build](CMakePresets.json) | CMake, vcpkg | Native builds and dependency management |

## Run the examples

On macOS, install Xcode, CMake 3.25+, Bun 1.4.3+, and vcpkg. Set `VCPKG_ROOT` to your vcpkg installation directory, then run these commands from the repository root.

```sh
bun install
cmake --preset xcode
cmake --build --preset xcode
bun run editor --project assets/examples
```

Click **Play**, choose an example on the left, and click **开始** (Start).

[Example source](assets/examples/Assets/) · [Report an issue](https://github.com/qcdong2016/NB3D/issues) · [MIT license](LICENSE)
