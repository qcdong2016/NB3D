# Project mesh shaders

The editor recursively shares [assets/Internal](../../assets/Internal) with every project. Add files or folders here to expose them under the same relative path in `res://Internal/`.

Every project sees [shared materials](../../assets/Internal/Materials) under `Internal/Materials` and [shared shaders](../../assets/Internal/Shaders) under `Internal/Shaders`. New materials use the Standard template. Unlit ignores lights and MeshPreview supplies the editor's model preview. Drag shared materials onto mesh material slots or assign Standard and Unlit shaders to a project material. Copy a shared file into `Assets` for an editable version with its own GUID. Files under `Internal/Shaders/Engine` contain renderer entry points for dedicated passes.

The editor compiles [UI shaders](../../assets/ui/vibe_ui.slang) before device creation. It then imports shared assets into `~/.vibe/Shared/Library/Imported`, even without an open project. Projects use the same imported resources. The editor assigns Standard to imported meshes with empty material slots. glTF materials keep their own colors and textures and share the Standard shader.

Create a `.slang` file under the project's `Assets` directory. Put `// @surface` on its own line. After import, drag the file into the Shader field of a material. Clear that field to use standard lighting. The inspector generates controls from the declarations in the file.

This example adds wind and a detail texture. For an animated transparent surface, see [Stream.slang](../../assets/examples/Assets/Forest/Stream.slang) and [Stream.material](../../assets/examples/Assets/Forest/Stream.material).

```slang
// @surface
// @vertex
// @texture detailMap
// @param strength 0.02

void deform(inout VsIn v, SurfaceParams p) {
    v.pos.x += sin(gFrame.time + v.pos.y) * v.pos.y * p.strength;
}

float4 surface(VsOut i, float3 shade, SurfaceParams p) {
    float4 c = gTex.Sample(i.uv);
    return float4(c.rgb * gFrame.baseColor.rgb * shade * detailMap.Sample(i.uv).rgb, c.a);
}
```

- `surface` returns RGB and relative alpha. The renderer applies the material's mask cutoff and opacity. Select Blend on the material for translucency.
- `shade` includes lighting and vertex color or skin tint. Use it for lit surfaces or omit it for unlit effects.
- `i.uv`, `i.wpos`, and `i.nrm` provide the first UV set, world position, and world normal. Normalize the normal before use. `gFrame.time` is elapsed time in seconds and `gFrame.eye` is the camera position.
- `// @param name default` adds a float to `SurfaceParams` (up to 16). `// @texture name` adds a fragment sampler (up to four in addition to the base texture `gTex`). Unassigned textures sample white. Give each declaration a unique Slang identifier.
- Omit both `// @vertex` and `deform` for fragment-only effects. Deformation runs in local space before skinning or instancing. Keep the mesh bounds large enough for the deformation.

The importer compiles vertex and fragment stages for static, instanced, and skinned meshes using the [mesh template](../../assets/Internal/Shaders/Engine/mesh.slang). Static and instanced meshes each share a vertex stage between two fragment variants. Only the variant used during an LOD transition defines `LOD_FADE_CROSSFADE`. The template applies complementary screen-space dithering before shading. Surface shaders can use this macro for additional transition-specific code. The importer owns resource registers and entry points. New passes, compute dispatches, and additional GPU resource layouts require renderer support. Files without the surface marker use the standalone Slang import path.

Material format v4 stores a shader asset reference or `null`, plus optional named overrides in `parameters`. For external v3 materials, change `version` to 4 and replace `"shader": "standard-lit"` with `"shader": null`. Switching the shader in the inspector clears previous overrides.
