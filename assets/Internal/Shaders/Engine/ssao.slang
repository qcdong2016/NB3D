// @pass SSAO
#include "fullscreen.slangh"

struct Frame {
    float4 lens;   // inverse focal lengths, Z scale and translation (LH, 0..1)
    float4 texel;  // depth and occlusion texel sizes
    float4 effect; // radius in metres, strength, angular bias, resolve flag
};
[[vk::binding(0, 3)]]
ConstantBuffer<Frame> frame : register(b0, space3);
[[vk::binding(0, 2)]]
Sampler2D depthMap : register(t0, space2) : register(s0, space2);
[[vk::binding(1, 2)]]
Sampler2D visibilityMap : register(t1, space2) : register(s1, space2);

float viewZ(float2 uv) {
    float d = depthMap.SampleLevel(uv, 0).r;
    return d >= 1.0 ? 0.0 : frame.lens.w / (d - frame.lens.z);
}

float3 positionAt(float2 uv) {
    float2 ray = (uv * float2(2, -2) + float2(-1, 1)) * frame.lens.xy;
    return float3(ray, 1) * viewZ(uv);
}

// Select the neighbour on the same surface at silhouettes.
float3 tangentAt(float2 uv, float2 stepUV, float3 p) {
    float3 a = positionAt(uv + stepUV) - p;
    float3 b = p - positionAt(uv - stepUV);
    return abs(a.z) < abs(b.z) ? a : b;
}

float2 estimate(float2 uv, float2 pixel) {
    float2 texel = frame.texel.xy;
    uv = (floor(uv / texel) + 0.5) * texel;
    float3 p = positionAt(uv);
    if (p.z <= 0) return float2(1, 0);
    float3 dx = tangentAt(uv, float2(texel.x, 0), p);
    float3 dy = tangentAt(uv, float2(0, texel.y), p);
    float3 n = cross(dx, dy);
    n *= rsqrt(max(dot(n, n), 1e-22));
    float radius = frame.effect.x;
    float2 extent = min(0.25, radius / (2.0 * p.z * frame.lens.y)) * float2(texel.x / texel.y, 1);
    float angle = 6.2831853 * frac(52.9829189 * frac(dot(pixel, float2(0.06711056, 0.00583715))));
    float2 dir = float2(cos(angle), sin(angle));
    float occlusion = 0;
    // Rotate a disk by the golden angle. Sample positions snap to actual depth texels.
    [ForceUnroll]
    for (int j = 0; j < 24; ++j) {
        float2 tap = uv + round(dir * extent * ((j + 0.5) / 24.0) / texel) * texel;
        dir = float2(-0.737369 * dir.x - 0.67549 * dir.y, 0.67549 * dir.x - 0.737369 * dir.y);
        float3 q = positionAt(tap);
        float3 v = q - p;
        float d2 = max(dot(v, v), 1e-10);
        float cosine = max(dot(n, v) * rsqrt(d2) - frame.effect.z, 0.0);
        if (q.z > 0 && all(tap > 0) && all(tap < 1))
            occlusion += cosine * saturate(1.0 - d2 / (radius * radius));
    }
    return float2(exp(-occlusion * frame.effect.y * (3.0 / 24.0)), min(p.z, 65504.0));
}

float bilateral(float2 uv) {
    float z = viewZ(uv);
    if (z <= 0) return 1;
    float2 stepUV = frame.texel.zw;
    float2 cell = uv / stepUV - 0.5;
    float2 center = floor(cell);
    float2 sum = 0;
    [ForceUnroll]
    for (int y = -1; y <= 2; ++y) {
        [ForceUnroll]
        for (int x = -1; x <= 2; ++x) {
            float2 tap = center + float2(x, y);
            float2 sampleAO = visibilityMap.SampleLevel((tap + 0.5) * stepUV, 0).rg;
            float dz = (sampleAO.y - z) / max(0.003 * z, frame.effect.x * 0.09);
            float weight = exp2(-0.53 * dot(tap - cell, tap - cell) - dz * dz);
            sum += float2(sampleAO.x, 1) * weight;
        }
    }
    return sum.y > 0.0001 ? sum.x / sum.y : 1.0;
}

[shader("fragment")]
float4 fragmentMain(Vertex i) : SV_Target0 {
    if (frame.effect.w > 0) return float4(float3(bilateral(i.uv)), 1);
    return float4(estimate(i.uv, i.clip.xy), 0, 1);
}
