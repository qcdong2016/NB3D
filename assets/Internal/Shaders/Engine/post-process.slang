// @pass PostProcess
struct Frame {
    float4 sourceInfo; // texel size, Stage, ToneMapping
    float4 effect;     // exposure multiplier, threshold, scatter, strength
    float4 grading;
};
[[vk::binding(0, 3)]]
ConstantBuffer<Frame> frame : register(b0, space3);
[[vk::binding(0, 2)]]
Sampler2D source : register(t0, space2) : register(s0, space2);
[[vk::binding(1, 2)]]
Sampler2D detail : register(t1, space2) : register(s1, space2);

[[vk::binding(2, 2)]]
Sampler2D lookup : register(t2, space2) : register(s2, space2);

#include "fullscreen.slangh"

float3 readColor(float2 uv) {
    return clamp(source.SampleLevel(uv, 0).rgb, 0.0, 65504.0);
}

// A separable [1 2 1] tent keeps the reconstruction smooth across scales.
float3 tent(float2 uv, float2 stepUV) {
    float2 x = float2(stepUV.x, 0), y = float2(0, stepUV.y);
    float3 corners = readColor(uv - x - y) + readColor(uv + x - y)
                   + readColor(uv - x + y) + readColor(uv + x + y);
    float3 edges = readColor(uv - x) + readColor(uv + x) + readColor(uv - y) + readColor(uv + y);
    return (corners + 2.0 * edges + 4.0 * readColor(uv)) / 16.0;
}

float3 brightPass(float3 color) {
    float peak = max(color.r, max(color.g, color.b));
    float threshold = frame.effect.y;
    float knee = max(0.0001, threshold * 0.5);
    float soft = clamp(peak - threshold + knee, 0.0, 2.0 * knee);
    float excess = max(peak - threshold, soft * soft / (4.0 * knee));
    return color * (excess / max(peak, 0.0001));
}

float3 toneMap(float3 c) {
    if (frame.sourceInfo.w == 1) return c / (1.0 + c);
    // Narkowicz ACES filmic approximation.
    if (frame.sourceInfo.w == 2)
        return saturate((c * (2.51 * c + 0.03)) / (c * (2.43 * c + 0.59) + 0.14));
    return saturate(c);
}

[shader("fragment")]
float4 fragmentMain(Vertex i) : SV_Target0 {
    float stage = frame.sourceInfo.z;
    if (stage < 2) {
        float3 c = tent(i.uv, frame.sourceInfo.xy);
        return float4(stage == 0 ? brightPass(c) : c, 1);
    }
    if (stage == 2) {
        float3 wide = tent(i.uv, frame.sourceInfo.xy);
        return float4(lerp(detail.SampleLevel(i.uv, 0).rgb, wide, frame.effect.z), 1);
    }
    float4 scene = source.SampleLevel(i.uv, 0);
    float3 color = clamp(scene.rgb, 0.0, 65504.0);
    if (frame.effect.w > 0) color += detail.SampleLevel(i.uv, 0).rgb * frame.effect.w;
    float3 c = toneMap(color * frame.effect.x);
    float size = frame.grading.x;
    if (size > 1) {
        float3 cell = c * (size - 1);
        float2 uv = (cell.xy + 0.5) / size;
        uv.x = (uv.x + floor(cell.z)) / size;
        float3 a = lookup.SampleLevel(uv, 0).rgb;
        float3 b = lookup.SampleLevel(uv + float2(1 / size, 0), 0).rgb;
        c = lerp(c, lerp(a, b, frac(cell.z)), frame.grading.y);
    }
    if (frame.grading.z > 0) return float4(c, 1);
    float3 encoded = lerp(12.92 * c, 1.055 * pow(max(c, 0), 1.0 / 2.4) - 0.055, step(0.0031308, c));
    return float4(encoded, 1);
}
