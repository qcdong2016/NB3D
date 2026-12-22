// @pass Water
#include "fog.slangh"
struct FrameCB {
    column_major float4x4 mvp;
    column_major float4x4 world;
    float time;
    float pad0;
    float pad1;
    float pad2;
};

[[vk::binding(0, 1)]]
ConstantBuffer<FrameCB> gFrame : register(b0, space1);

// Each SDL texture slot maps to one Vulkan combined sampler in set 2
// and a matching pair of HLSL texture and sampler registers in space2.
[[vk::binding(0, 2)]]
Sampler2D tex0 : register(t0, space2) : register(s0, space2);
[[vk::binding(1, 2)]]
Sampler2D tex1 : register(t1, space2) : register(s1, space2);

struct VsIn {
    float3 pos : TEXCOORD0;
    float2 uv0 : TEXCOORD1;
    float2 uv1 : TEXCOORD2;
};

struct VsOut {
    float4 clip : SV_Position;
    float3 worldPosition : TEXCOORD2;
    float2 uv0 : TEXCOORD0;
    float2 uv1 : TEXCOORD1;
};

[shader("vertex")]
VsOut vertexMain(VsIn vi) {
    VsOut o;
    float phase = gFrame.time * 1.047198;
    float y = vi.pos.y + sin(vi.pos.x * 0.785398 + phase) * 0.05 - 0.1;
    float4 local = float4(vi.pos.x, y, vi.pos.z, 1.0);
    o.clip = mul(gFrame.mvp, local);
    o.worldPosition = mul(gFrame.world, local).xyz;
    o.uv0 = vi.uv0;
    o.uv1 = vi.uv1 + float2(0.0, gFrame.time * 0.083333);
    return o;
}

#if defined(LOD_FADE_CROSSFADE)
#include "lod-fade.slangh"
#endif
struct WaterCB { FogUniforms fog; float4 fade; };
[[vk::binding(0, 3)]]
ConstantBuffer<WaterCB> water : register(b0, space3);

[shader("fragment")]
float4 fragmentMain(VsOut i) : SV_Target0 {
#if defined(LOD_FADE_CROSSFADE)
    applyLodFade(i.clip.xy, water.fade.x);
#endif
    if (water.fade.y > 0) return float4(water.fade.y, 0, 0, 1);
    float4 a = tex0.Sample(i.uv0);
    float4 b = tex1.Sample(i.uv1);
    return float4(applyFog(water.fog, i.worldPosition, a.rgb * b.rgb * 1.2), 1.0);
}
