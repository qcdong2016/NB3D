// @pass Layered
#include "fog.slangh"
struct ObjectLight {
    float4 pos;
    float4 color;
    float4 dir;
    float4 cone;
    uint4 mask;
};

struct DrawData {
#if !defined(MESH_FRAGMENT)
    column_major float4x4 mvp, world;
#endif
    float4 baseColor, eyeTime, tint;
    float alphaRef, opacity, coverage, pickId;
    uint offset, mask, flags, phase;
    float4 parameters[4];
    float4 hasTexture;
    property eye : float3 { get { return eyeTime.xyz; } }
    property time : float { get { return eyeTime.w; } }
};

struct SunLight {
    float4 direction, color;
};

struct ViewData {
    column_major float4x4 shadowProjection[16];
    float4 shadowBias[16];
    float4 splits, viewDepth, atlas, shadowDistance;
    FogUniforms fog;
    float4 ambient;
    SunLight sun[4];
    uint4 sunMasks;
    float4 zenith, horizon, ground;
    float4 screen, grid, slices, panorama;
    float4 viewX, viewY, viewZ;
};

[[vk::binding(1, 3)]]
ConstantBuffer<ViewData> gView : register(b1, space3);
[[vk::binding(AO_SLOT, 2)]]
Sampler2D occlusionMap : register(AO_TEXTURE, space2) : register(AO_SAMPLER, space2);
[[vk::binding(ENV_SLOT, 2)]]
Sampler2D radianceMap : register(ENV_TEXTURE, space2) : register(ENV_SAMPLER, space2);

#if defined(SKINNED)
struct PalCB {
    float4 m[512];
};
#endif

// SDL binds uniform slot 0 in set/space 1 for vertices and 3 for fragments.
// Keep both bindings explicit so Slang does not have to infer Vulkan slots from D3D registers.
#if defined(MESH_FRAGMENT)
[[vk::binding(0, 3)]]
ConstantBuffer<DrawData> gFrame : register(b0, space3);
#else
[[vk::binding(0, 1)]]
ConstantBuffer<DrawData> gFrame : register(b0, space1);
#endif

#if defined(SKINNED)
[[vk::binding(1, 1)]]
ConstantBuffer<PalCB> gPal : register(b1, space1);
#endif

// Slang splits Sampler2D into matching texture and sampler registers for HLSL.
// Without vk::binding the combined sampler lands in set 0, but SDL expects set 2.
[[vk::binding(0, 2)]]
Sampler2D gTex : register(t0, space2) : register(s0, space2);

#if !defined(PROJECT_SURFACE)
#define SHADOW_SLOT 5
#define SHADOW_TEXTURE t5
#define SHADOW_SAMPLER s5
struct LayerCB {
    float4 tintScale[4];
};
[[vk::binding(2, 3)]]
ConstantBuffer<LayerCB> layers : register(b2, space3);
[[vk::binding(1, 2)]]
Sampler2D layer0 : register(t1, space2) : register(s1, space2);
[[vk::binding(2, 2)]]
Sampler2D layer1 : register(t2, space2) : register(s2, space2);
[[vk::binding(3, 2)]]
Sampler2D layer2 : register(t3, space2) : register(s3, space2);
[[vk::binding(4, 2)]]
Sampler2D layer3 : register(t4, space2) : register(s4, space2);
#endif

#if defined(MESH_FRAGMENT)
[[vk::binding(LIGHT_SLOT, 2)]]
StructuredBuffer<ObjectLight> localLights : register(LIGHT_REGISTER, space2);
[[vk::binding(GRID_SLOT, 2)]]
StructuredBuffer<uint> clusterGrid : register(GRID_REGISTER, space2);
#elif defined(INSTANCED)
struct InstanceData {
    float4 x, y, z, metadata;
};
[[vk::binding(0, 0)]]
StructuredBuffer<InstanceData> gInstances : register(INSTANCE_BUFFER, space0);
#endif

#if defined(MOTION_VECTOR)
#if defined(SKINNED)
[[vk::binding(2, 1)]]
ConstantBuffer<PalCB> previousPalette : register(b2, space1);
#else
struct Previous { column_major float4x4 mvp; };
[[vk::binding(1, 1)]]
ConstantBuffer<Previous> previous : register(b1, space1);
#endif
#endif

struct VsIn {
    float3 pos : TEXCOORD0;
#if defined(INSTANCED)
    uint instance : SV_InstanceID;
#endif
    float3 nrm : TEXCOORD1;
    float2 uv : TEXCOORD2;
#if defined(SKINNED)
    float4 w : TEXCOORD3;
    uint4 bones : TEXCOORD4;
#else
    float3 col : TEXCOORD3;
#endif
};

struct VsOut {
    float4 clip : SV_Position;
    float2 uv : TEXCOORD0;
    float3 nrm : TEXCOORD1;
    float3 col : TEXCOORD2;
    float alphaRef : TEXCOORD3;
    float3 wpos : TEXCOORD5;
#if defined(INSTANCED)
    nointerpolation float2 metadata : TEXCOORD6;
#endif
    float opacity : TEXCOORD4;
    float4 oldClip : TEXCOORD7;
};

#if defined(PROJECT_SURFACE)
#include "nb3d-surface.slangh"
#endif

// The cofactor matrix gives the inverse-transpose direction for nonuniform and mirrored scales.
float3 normalTransform(float3 x, float3 y, float3 z, float3 n) {
    float3 c = cross(y, z);
    float3 t = n.x * c + n.y * cross(z, x) + n.z * cross(x, y);
    return dot(t, t) > 1e-22 ? t * (dot(x, c) < 0 ? -1 : 1) : n;
}

#if !defined(MESH_FRAGMENT)
[shader("vertex")]
VsOut vertexMain(VsIn vi) {
    VsOut o;
    o.oldClip = 0;
#if defined(PROJECT_VERTEX)
    deform(vi, surfaceParams());
#endif
#if defined(SKINNED)
    float3 x = 0;
    float3 y = 0;
    float3 z = 0;
    float3 translation = 0;
    // Expand fixed loops in Slang before FXC compiles the Shader Model 5.1 variant.
    [ForceUnroll]
    for (int k = 0; k < 4; k++) {
        uint offset = vi.bones[k] * 4;
        float weight = vi.w[k];
#if defined(MOTION_VECTOR)
        o.oldClip += weight * (vi.pos.x * previousPalette.m[offset] + vi.pos.y * previousPalette.m[offset + 1]
            + vi.pos.z * previousPalette.m[offset + 2] + previousPalette.m[offset + 3]);
#endif
        x += weight * gPal.m[offset].xyz;
        y += weight * gPal.m[offset + 1].xyz;
        z += weight * gPal.m[offset + 2].xyz;
        translation += weight * gPal.m[offset + 3].xyz;
    }
    float3 p = vi.pos.x * x + vi.pos.y * y + vi.pos.z * z + translation;
    float3 cx = cross(y, z);
    float det = dot(x, cx);
    // The cofactor transform gives the inverse-transpose direction without dividing by a small determinant.
    float3 n = (vi.nrm.x * cx + vi.nrm.y * cross(z, x) + vi.nrm.z * cross(x, y)) * (det < 0.0 ? -1.0 : 1.0);
    if (dot(n, n) < 1e-20)
        n = vi.nrm;
    o.clip = mul(gFrame.mvp, float4(p, 1));
    o.nrm = n;
    o.col = gFrame.tint.rgb;
    o.wpos = p;
#else
    float4 p = float4(vi.pos, 1);
#if defined(MOTION_VECTOR)
    o.oldClip = mul(previous.mvp, p);
#endif
#if defined(INSTANCED)
    InstanceData instance = gInstances[gFrame.offset + vi.instance];
    o.metadata = instance.metadata.xy;
    o.wpos = float3(dot(instance.x, p), dot(instance.y, p), dot(instance.z, p));
    o.clip = mul(gFrame.mvp, float4(o.wpos, 1));
    float3x3 basis = transpose(float3x3(instance.x.xyz, instance.y.xyz, instance.z.xyz));
#else
    o.wpos = mul(gFrame.world, p).xyz;
    o.clip = mul(gFrame.mvp, p);
    float3x3 basis = transpose((float3x3)gFrame.world);
#endif
    o.nrm = normalTransform(basis[0], basis[1], basis[2], vi.nrm);
    o.col = vi.col;
#endif
    o.uv = vi.uv;
    o.alphaRef = gFrame.alphaRef;
    o.opacity = gFrame.opacity * gFrame.baseColor.a;
    return o;
}
#else

#if defined(LOD_FADE_CROSSFADE)
#include "lod-fade.slangh"
#endif

[[vk::binding(SHADOW_SLOT, 2)]]
Sampler2D shadowMap : register(SHADOW_TEXTURE, space2) : register(SHADOW_SAMPLER, space2);

float visibility(int slot, float3 position, float3 N, float3 L, float scale) {
    float4 bias = gView.shadowBias[slot];
#if defined(THIN_FOLIAGE)
    if (dot(N, L) < 0) N = -N;
#endif
    float slope = sqrt(saturate(1.0 - dot(N, L) * dot(N, L)));
    float3 p = position + (N * (bias.y * slope) + L * bias.x) * scale;
    float4 clip = mul(gView.shadowProjection[slot], float4(p, 1));
    if (clip.w <= 0.0) return 1.0;
    float3 ndc = clip.xyz / clip.w;
    if (any(abs(ndc.xy) > 1.0) || ndc.z < 0.0 || ndc.z > 1.0) return 1.0;
    int grid = int(gView.atlas.x);
    float stepUV = gView.atlas.y;
    float2 origin = float2(slot % grid, slot / grid) / float(grid);
    float2 uv = origin + (ndc.xy * float2(0.5, -0.5) + 0.5) / float(grid);
    float2 lo = origin + 0.5 * stepUV;
    float2 hi = origin + 1.0 / float(grid) - 0.5 * stepUV;
    float blocked = 0;
    if (bias.w == 0) {
        blocked = ndc.z > shadowMap.SampleLevel(clamp(uv, lo, hi), 0).r ? 1.0 : 0.0;
    } else {
        // Fractional weights keep the 3x3 PCF kernel continuous between texels.
        float2 f = frac(uv / stepUV) - 0.5;
        float2 base = uv - f * stepUV;
        for (int y = -1; y <= 1; ++y) {
            for (int x = -1; x <= 1; ++x) {
                float2 tap = clamp(base + float2(x, y) * stepUV, lo, hi);
                float2 w = saturate(1.5 - abs(float2(x, y) - f));
                blocked += ndc.z > shadowMap.SampleLevel(tap, 0).r ? w.x * w.y : 0.0;
            }
        }
        blocked *= 0.25;
    }
    return 1.0 - bias.z * blocked;
}

float sunVisibility(int slot, float3 p, float3 N, float3 L) {
    int count = int(gView.atlas.z);
    if ((gFrame.flags & 1u) == 0 || slot < 0 || count == 0) return 1.0;
    float z = dot(gView.viewDepth, float4(p, 1));
    if (z >= gView.shadowDistance.y) return 1.0;
    int index = z < gView.splits.x ? 0 : z < gView.splits.y ? 1 : z < gView.splits.z ? 2 : 3;
    float v = visibility(slot + index, p, N, L, 1.0);
    float start = index == 0 ? gView.shadowDistance.x : gView.splits[max(0, index - 1)];
    float end = gView.splits[index];
    float fade = saturate(1.0 - (end - z) / max((end - start) * gView.atlas.w, 0.00001));
    if (fade > 0) {
        float next = 1.0;
        if (index + 1 < count) next = visibility(slot + index + 1, p, N, L, 1.0);
        v = lerp(v, next, fade);
    }
    return v;
}

int cubeFace(float3 d) {
    float3 a = abs(d);
    if (a.x >= max(a.y, a.z)) return d.x > 0 ? 0 : 1;
    if (a.y >= a.z) return d.y > 0 ? 2 : 3;
    return d.z > 0 ? 4 : 5;
}

#if !defined(PBR_SURFACE)
struct Lighting {
    float3 n, indirect;
};

float3 directLighting(Lighting m, float3 l) {
    return float3(saturate(dot(m.n, l)));
}
#endif

float3 evaluateLights(VsOut i, Lighting lighting) {
    float3 N = normalize(i.nrm);
    float ao = 1;
    if (gView.screen.z > 0 && (gFrame.flags & 2u) != 0)
        ao = occlusionMap.SampleLevel(i.clip.xy * gView.screen.xy, 0).r;
    float3 acc = 0;
    [ForceUnroll]
    for (int j = 0; j < 4; ++j) {
        float4 dir = gView.sun[j].direction;
        if ((gView.sunMasks[j] & gFrame.mask) == 0) continue;
#if !defined(THIN_FOLIAGE)
        if (dot(lighting.n, -dir.xyz) <= 0) continue;
#endif
        float shadow = sunVisibility(int(dir.w), i.wpos, N, -dir.xyz);
        acc += gView.sun[j].color.xyz * directLighting(lighting, -dir.xyz) * shadow;
    }
    uint start = 0, end = 0;
    if (gView.grid.x > 0) {
        uint2 tile = uint2(i.clip.xy * gView.grid.w);
        float z = max(gView.slices.z, dot(gView.viewZ, float4(i.wpos, 1)));
        uint slice = uint(clamp(log2(z) * gView.slices.x + gView.slices.y, 0.0, gView.grid.z - 1));
        uint cell = (slice * uint(gView.grid.y) + tile.y) * uint(gView.grid.x) + tile.x;
        start = clusterGrid[cell];
        end = clusterGrid[cell + 1];
    }
    for (uint li = start; li < end; ++li) {
        ObjectLight light = localLights[clusterGrid[li]];
        if ((light.mask.x & gFrame.mask) == 0) continue;
        float typ = light.color.w;
        if (typ < 0.5)
            continue;
        float3 toL = light.pos.xyz - i.wpos;
        float dist = length(toL);
        float range = max(light.pos.w, 0.0001);
        float nd = dist / range;
        float att = pow(max(1.0 - nd * nd * nd * nd, 0.0), 2.0);
        if (light.cone.w > 0)
            att /= max(dist * dist, light.cone.z * light.cone.z);
        float3 ldir = toL / max(dist, 0.0001);
        float spot = 1.0;
        if (typ > 1.5) {
            float cd = dot(light.dir.xyz, -ldir);
            float ci = light.cone.x;
            float co = light.cone.y;
            spot = saturate((cd - co) / max(ci - co, 0.0001));
            spot *= spot;
        }
        if ((gFrame.flags & 1u) != 0 && light.dir.w >= 0 && att * spot > 0) {
            int slot = int(light.dir.w);
            if (typ < 1.5) slot += cubeFace(-toL);
            float depth = dot(gView.viewDepth, float4(i.wpos, 1));
            float fade = saturate(10.0 * (1.0 - depth / gView.shadowDistance.y));
            att *= lerp(1.0, visibility(slot, i.wpos, N, ldir, dist), fade);
        }
        acc += light.color.xyz * att * spot * directLighting(lighting, ldir);
    }
    return lighting.indirect * ao + acc * lerp(1.0, ao, saturate(gView.screen.w));
}

[shader("fragment")]
float4 fragmentMain(VsOut i) : SV_Target0 {
#if defined(LOD_FADE_CROSSFADE)
#if defined(INSTANCED)
    applyLodFade(i.clip.xy, i.metadata.x);
#else
    applyLodFade(i.clip.xy, gFrame.coverage);
#endif
#endif
    const uint shadowPass = 1, pickingPass = 2, depthNormalPass = 3, motionPass = 4;
    if (gFrame.phase == motionPass) {
#if defined(PROJECT_SURFACE)
        if (i.alphaRef > 0 && surface(i, float3(1), surfaceParams()).a < i.alphaRef) discard;
#endif
        float2 oldUV = i.oldClip.xy / max(i.oldClip.w, 1e-5) * float2(0.5, -0.5) + 0.5;
        return float4(i.clip.xy * gView.screen.xy - oldUV, clamp(i.oldClip.w, 0, 65504), i.oldClip.w > 0 ? 1 : 0);
    }
    if (gFrame.phase == pickingPass || gFrame.phase == shadowPass) {
#if defined(PROJECT_SURFACE)
        if (i.alphaRef > 0 || gFrame.phase == pickingPass) {
            float alpha = surface(i, float3(1), surfaceParams()).a;
            if (alpha < i.alphaRef || (gFrame.phase == pickingPass && alpha * i.opacity <= 0.01)) discard;
        }
#endif
#if defined(INSTANCED)
        float id = i.metadata.y;
#else
        float id = gFrame.pickId;
#endif
        return float4(gFrame.phase == pickingPass ? id : i.clip.z, 0, 0, 1);
    }
#if defined(PBR_SURFACE)
    Lighting lighting = prepareLighting(i, surfaceParams());
    if (lighting.opacity < i.alphaRef) discard;
#else
    Lighting lighting;
    lighting.n = normalize(i.nrm);
    lighting.indirect = gView.ambient.rgb;
#endif
    if (gFrame.phase == depthNormalPass) {
#if defined(PROJECT_SURFACE) && !defined(PBR_SURFACE)
        if (i.alphaRef > 0 && surface(i, float3(1), surfaceParams()).a < i.alphaRef) discard;
#endif
        float3 n = lighting.n;
        float3 vn = float3(dot(gView.viewX.xyz, n), dot(gView.viewY.xyz, n), dot(gView.viewZ.xyz, n));
#if defined(PBR_SURFACE)
        return float4(vn * 0.5 + 0.5, sqrt(sqrt(lighting.alpha2)));
#else
        return float4(vn * 0.5 + 0.5, 1);
#endif
    }
    bool hasNormal = dot(i.nrm, i.nrm) > 0.0001;
    float3 shade = hasNormal ? evaluateLights(i, lighting) : float3(1);
#if defined(PBR_SURFACE)
    return float4(applyFog(gView.fog, i.wpos, min(shade, 65504.0)), lighting.opacity * i.opacity);
#else
    shade *= i.col;
#if !defined(PROJECT_SURFACE)
    float4 weights = gTex.Sample(i.uv);
    float2 p = i.wpos.xz;
    float3 ground = layer0.Sample(p * layers.tintScale[0].w).rgb * layers.tintScale[0].rgb * weights.x
                  + layer1.Sample(p * layers.tintScale[1].w).rgb * layers.tintScale[1].rgb * weights.y
                  + layer2.Sample(p * layers.tintScale[2].w).rgb * layers.tintScale[2].rgb * weights.z
                  + layer3.Sample(p * layers.tintScale[3].w).rgb * layers.tintScale[3].rgb * weights.w;
    return float4(applyFog(gView.fog, i.wpos, ground * shade), 1.0);
#else
    float4 c = surface(i, shade, surfaceParams());
    if (c.a < i.alphaRef)
        discard;
    return float4(applyFog(gView.fog, i.wpos, c.rgb), c.a * i.opacity);
#endif
#endif
}
#endif
