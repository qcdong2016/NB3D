// @pass Layered
#include "fog.slangh"
struct ObjectLight {
    float4 pos;
    float4 color;
    float4 dir;
    float4 cone;
};

struct FrameCB {
    column_major float4x4 mvp;
    column_major float4x4 nrm;
    float alphaRef;
    float pad0;
    float pad1;
    float pad2;
    float4 ambient;
    float4 lightDir;
    float4 lightColor;
    float4 baseColor;
    column_major float4x4 world;
    ObjectLight lights[4];
    FogUniforms fog;
    column_major float4x4 shadowProjection[16];
    float4 shadowBias[16];
    float4 splits;
    float4 viewDepth;
    float4 atlas;
    float4 shadowDistance;
    float4 extraLights[6];
#if defined(PROJECT_SURFACE)
    // Match MeshDraw::pushFrame on Metal as well as HLSL and SPIR-V.
    float4 eyeTime;
    property eye : float3 { get { return eyeTime.xyz; } }
    property time : float { get { return eyeTime.w; } }
    float4 parameters[4];
    float4 zenith, horizon, ground;
    float4 hasTexture;
#endif
};

#if defined(SKINNED)
struct PalCB {
    float4 m[512];
};
#endif

// SDL binds uniform slot 0 in set/space 1 for vertices and 3 for fragments.
// Keep both bindings explicit so Slang does not have to infer Vulkan slots from D3D registers.
#if defined(MESH_FRAGMENT)
[[vk::binding(0, 3)]]
ConstantBuffer<FrameCB> gFrame : register(b0, space3);
#else
[[vk::binding(0, 1)]]
ConstantBuffer<FrameCB> gFrame : register(b0, space1);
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
[[vk::binding(1, 3)]]
ConstantBuffer<LayerCB> layers : register(b1, space3);
[[vk::binding(1, 2)]]
Sampler2D layer0 : register(t1, space2) : register(s1, space2);
[[vk::binding(2, 2)]]
Sampler2D layer1 : register(t2, space2) : register(s2, space2);
[[vk::binding(3, 2)]]
Sampler2D layer2 : register(t3, space2) : register(s3, space2);
[[vk::binding(4, 2)]]
Sampler2D layer3 : register(t4, space2) : register(s4, space2);
#endif

#if defined(INSTANCED)
struct InstanceData {
    column_major float4x4 world;
    column_major float4x4 nrm;
    ObjectLight lights[4];
};
// SDL places fragment storage buffers after all sampled textures.
#if defined(MESH_FRAGMENT)
[[vk::binding(INSTANCE_SLOT, 2)]]
StructuredBuffer<InstanceData> gInstances : register(INSTANCE_REGISTER, space2);
#else
[[vk::binding(0, 0)]]
StructuredBuffer<InstanceData> gInstances : register(INSTANCE_BUFFER, space0);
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
    nointerpolation uint instance : TEXCOORD6;
#endif
    float opacity : TEXCOORD4;
};

#if defined(PROJECT_SURFACE)
#include "nb3d-surface.slangh"
#endif

[shader("vertex")]
VsOut vertexMain(VsIn vi) {
    VsOut o;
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
    o.clip = mul(gFrame.mvp, float4(p, 1.0));
    o.uv = vi.uv;
    o.nrm = mul(gFrame.nrm, float4(n, 0.0)).xyz;
    o.opacity = gFrame.baseColor.a;
    o.col = float3(gFrame.pad0, gFrame.pad1, gFrame.pad2);
    o.alphaRef = gFrame.alphaRef;
    o.wpos = mul(gFrame.world, float4(p, 1.0)).xyz;
#else
#if defined(INSTANCED)
    o.instance = asuint(gFrame.pad1) + vi.instance;
    float4 worldPos = mul(gInstances[o.instance].world, float4(vi.pos, 1.0));
    o.clip = mul(gFrame.mvp, worldPos);
    o.nrm = mul(gInstances[o.instance].nrm, float4(vi.nrm, 0.0)).xyz;
    o.wpos = worldPos.xyz;
#else
    o.clip = mul(gFrame.mvp, float4(vi.pos, 1.0));
    o.nrm = mul(gFrame.nrm, float4(vi.nrm, 0.0)).xyz;
    o.wpos = mul(gFrame.world, float4(vi.pos, 1.0)).xyz;
#endif
    o.uv = vi.uv;
    o.col = vi.col;
    o.alphaRef = gFrame.alphaRef;
    o.opacity = gFrame.pad0;
#endif
    return o;
}

#if defined(LOD_FADE_CROSSFADE)
#include "lod-fade.slangh"
#endif

[[vk::binding(SHADOW_SLOT, 2)]]
Sampler2D shadowMap : register(SHADOW_TEXTURE, space2) : register(SHADOW_SAMPLER, space2);

float visibility(int slot, float3 position, float3 N, float3 L, float scale) {
    float4 bias = gFrame.shadowBias[slot];
    float slope = sqrt(saturate(1.0 - dot(N, L) * dot(N, L)));
    float3 p = position + (N * (bias.y * slope) + L * bias.x) * scale;
    float4 clip = mul(gFrame.shadowProjection[slot], float4(p, 1));
    if (clip.w <= 0.0) return 1.0;
    float3 ndc = clip.xyz / clip.w;
    if (any(abs(ndc.xy) > 1.0) || ndc.z < 0.0 || ndc.z > 1.0) return 1.0;
    int grid = int(gFrame.atlas.x);
    float stepUV = gFrame.atlas.y;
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
    int count = int(gFrame.atlas.z);
    if (gFrame.ambient.w <= 0 || slot < 0 || count == 0) return 1.0;
    float z = dot(gFrame.viewDepth, float4(p, 1));
    if (z >= gFrame.shadowDistance.y) return 1.0;
    int index = z < gFrame.splits.x ? 0 : z < gFrame.splits.y ? 1 : z < gFrame.splits.z ? 2 : 3;
    float v = visibility(slot + index, p, N, L, 1.0);
    float start = index == 0 ? gFrame.shadowDistance.x : gFrame.splits[max(0, index - 1)];
    float end = gFrame.splits[index];
    float fade = saturate(1.0 - (end - z) / max((end - start) * gFrame.atlas.w, 0.00001));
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
    float3 L = normalize(-gFrame.lightDir.xyz);
    // Keep the geometric normal for shadow bias, even on normal-mapped surfaces.
    float3 acc = lighting.indirect + gFrame.lightColor.xyz * directLighting(lighting, L)
               * sunVisibility(int(gFrame.lightDir.w), i.wpos, N, L);
    [ForceUnroll]
    for (int j = 0; j < 3; ++j) {
        float4 dir = gFrame.extraLights[j * 2];
        if (dot(lighting.n, -dir.xyz) > 0) {
            float shadow = sunVisibility(int(dir.w), i.wpos, N, -dir.xyz);
            acc += gFrame.extraLights[j * 2 + 1].xyz * directLighting(lighting, -dir.xyz) * shadow;
        }
    }
    // FXC fails to unroll the generated light loop with continue (X3511).
    [ForceUnroll]
    for (int li = 0; li < 4; li++) {
#if defined(INSTANCED)
        ObjectLight light = gInstances[i.instance].lights[li];
#else
        ObjectLight light = gFrame.lights[li];
#endif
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
        if (gFrame.ambient.w > 0 && light.dir.w >= 0 && att * spot > 0) {
            int slot = int(light.dir.w);
            if (typ < 1.5) slot += cubeFace(-toL);
            float depth = dot(gFrame.viewDepth, float4(i.wpos, 1));
            float fade = saturate(10.0 * (1.0 - depth / gFrame.shadowDistance.y));
            att *= lerp(1.0, visibility(slot, i.wpos, N, ldir, dist), fade);
        }
        acc += light.color.xyz * att * spot * directLighting(lighting, ldir);
    }
    return acc;
}

[shader("fragment")]
float4 fragmentMain(VsOut i) : SV_Target0 {
#if defined(LOD_FADE_CROSSFADE)
#if defined(INSTANCED)
    // MeshInstanceBatches stores signed coverage in the unused normal matrix element.
    // FXC rejects direct matrix indexing on a StructuredBuffer element (X3512).
    float coverage = mul(gInstances[i.instance].nrm, float4(0, 0, 0, 1)).w;
    applyLodFade(i.clip.xy, coverage);
#else
    applyLodFade(i.clip.xy, gFrame.pad2);
#endif
#endif
    // Visibility queries reuse the depth-tested R32 target and the normal vertex path.
    if (gFrame.ambient.w == -2.0) {
#if defined(PROJECT_SURFACE)
        float alpha = surface(i, float3(1), surfaceParams()).a;
        if (alpha < i.alphaRef || alpha * i.opacity <= 0.01) discard;
#endif
#if defined(INSTANCED)
        float id = gInstances[i.instance].lights[0].pos.x;
#else
        float id = gFrame.lights[0].pos.x;
#endif
        return float4(id, 0, 0, 1);
    }
    if (gFrame.ambient.w < 0) {
#if defined(PROJECT_SURFACE)
        if (i.alphaRef > 0 && surface(i, float3(1), surfaceParams()).a < i.alphaRef) discard;
#endif
        return float4(i.clip.z, 0, 0, 1);
    }
#if defined(PBR_SURFACE)
    Lighting lighting = prepareLighting(i, surfaceParams());
    if (lighting.opacity < i.alphaRef) discard;
#else
    Lighting lighting;
    lighting.n = normalize(i.nrm);
    lighting.indirect = gFrame.ambient.rgb;
#endif
    bool hasNormal = dot(i.nrm, i.nrm) > 0.0001;
    float3 shade = hasNormal ? evaluateLights(i, lighting) : float3(1);
#if defined(PBR_SURFACE)
    return float4(applyFog(gFrame.fog, i.wpos, min(shade, 65504.0)), lighting.opacity * i.opacity);
#else
    shade *= i.col;
#if !defined(PROJECT_SURFACE)
    float4 weights = gTex.Sample(i.uv);
    float2 p = i.wpos.xz;
    float3 ground = layer0.Sample(p * layers.tintScale[0].w).rgb * layers.tintScale[0].rgb * weights.x
                  + layer1.Sample(p * layers.tintScale[1].w).rgb * layers.tintScale[1].rgb * weights.y
                  + layer2.Sample(p * layers.tintScale[2].w).rgb * layers.tintScale[2].rgb * weights.z
                  + layer3.Sample(p * layers.tintScale[3].w).rgb * layers.tintScale[3].rgb * weights.w;
    return float4(applyFog(gFrame.fog, i.wpos, ground * shade), 1.0);
#else
    float4 c = surface(i, shade, surfaceParams());
    if (c.a < i.alphaRef)
        discard;
    return float4(applyFog(gFrame.fog, i.wpos, c.rgb), c.a * i.opacity);
#endif
#endif
}
