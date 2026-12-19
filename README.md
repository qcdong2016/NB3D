<h1 align="center">Vibe</h1>

<p align="center">
  <a href="https://github.com/qcdong2016/Vibe/stargazers"><img alt="GitHub stars" src="https://img.shields.io/github/stars/qcdong2016/Vibe?style=flat-square&amp;color=e3a008"></a>
  <a href="https://github.com/qcdong2016/Vibe/issues"><img alt="Open issues" src="https://img.shields.io/github/issues/qcdong2016/Vibe?style=flat-square"></a>
  <a href="https://github.com/qcdong2016/Vibe/commits/main/"><img alt="Last commit" src="https://img.shields.io/github/last-commit/qcdong2016/Vibe/main?style=flat-square"></a>
  <a href="LICENSE"><img alt="MIT License" src="https://img.shields.io/github/license/qcdong2016/Vibe?style=flat-square"></a>
</p>

<p align="center"><strong>English</strong> · <a href="README.zh-CN.md">简体中文</a></p>

**Vibe is a 3D game engine developed with AI assistance, with a focus on an easy-to-use editor.** Build scenes, paint terrain, and tune components in one window. Press ▶ to play.

## Screenshots

[![Block Jump running alongside the Scene view, with Transform and BoxCollider settings for the selected platform](docs/screenshots/block-jump.jpg)](docs/screenshots/block-jump.jpg)

**Block Jump** · See the level layout and the player’s view side by side. Pause the game to move a platform or adjust its collider.

| Terrain editing · Woodland Trail | Project manager |
| :---: | :---: |
| [![Terrain brushes and vegetation prefabs for a woodland trail](docs/screenshots/terrain.jpg)](docs/screenshots/terrain.jpg) | [![Project search, recent projects, and details for the selected project](docs/screenshots/projects.jpg)](docs/screenshots/projects.jpg) |
| Sculpt hills, paint a trail, and plant grass and trees along the path. | Search recent projects, mark favorites, or import an existing project. |

## Features

- **Component-based development** — Combine built-in components and custom scripts on scene nodes. On the platform shown above, `Transform` controls position, rotation, and scale, while `BoxCollider` defines the collision bounds.
- **Tune a running game** — Dock the Scene, Game, Inspector, and Console panels where you want them. Pause to adjust objects, then stop to return to the original scene.
- **Shape terrain with brushes** — Raise, lower, smooth, or set the height of the ground. Blend surface layers, paint grass and tree prefabs, and click an empty space at the edge to add a neighboring tile.
- **Write gameplay in TypeScript** — Attach scripts to scene nodes and expose fields with `@VibeProperty`. Adjust values like jump strength in the Inspector without editing code.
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

Click **Play**, choose an example on the left, and click **开始** (Start). To try the terrain brushes, open [Clearing.scene](assets/examples/Assets/Terrain/Clearing.scene) and select the **地形** (Terrain) node.

Explore [Spruce Forest](assets/examples/Assets/Forest/Forest.scene) as a robot among 44,357 trees. Use WASD to run, Shift to sprint, Space to jump, right-drag or Q/E to turn, and B to return. FPS appears in the upper right. Run forward about 30 metres from spawn to reach the stream. Terrain weights blend meadow, moss, soil and scree. In Play mode the water flows along the channel and [grass and rocks](assets/examples/HighlandModels.blend) load in tiles around the robot. Edit the three tree shapes in [Blender](assets/examples/ForestModels.blend). Each prefab uses one `LODGroup` with shared material slots. Assign the closest mesh to `mesh` and up to seven more to `lowerMeshes`. Each entry in `screenHeights` is the minimum fraction of screen height for its level. Below the last threshold the object is culled. Drag the strip above the colored levels to preview, or drag a boundary to change the threshold. Set `fadeMode` to `LODFadeMode.CrossFade` for a smooth transition or `LODFadeMode.None` for an immediate switch. Timed transitions default to 0.25 seconds. Use `LODGroup.setCrossFadeAnimationDuration(seconds)` to set a positive duration globally. Disable `animateCrossFade` to use the final fraction of each band defined by `fadeWidths`.

[Example source](assets/examples/Assets/) · [Report an issue](https://github.com/qcdong2016/Vibe/issues) · [MIT license](LICENSE)
