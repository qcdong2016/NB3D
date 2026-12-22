// @pass Debug
struct FrameCB {
    column_major float4x4 mvp;
    float4 grid;
};

// SDL vertex uniform slot 0 maps to Vulkan set 1 and D3D12 space1.
[[vk::binding(0, 1)]]
ConstantBuffer<FrameCB> gFrame : register(b0, space1);

struct VsIn {
    float3 pos : TEXCOORD0;
    float4 color : TEXCOORD1;
};

struct VsOut {
    float4 clip : SV_Position;
    float4 color : TEXCOORD0;
    float4 grid : TEXCOORD1;
};

[shader("vertex")]
VsOut vertexMain(VsIn vi) {
    VsOut o;
    o.clip = mul(gFrame.mvp, float4(vi.pos, 1.0));
    o.color = vi.color;
    o.grid = float4(vi.pos.xz, o.clip.w, gFrame.grid.x);
    return o;
}

// Coverage for the nearest line of each axis. Fade before lines get closer than a few pixels.
float gridLines(float2 world, float2 footprint, float spacing, float width) {
    float2 pixels = abs(frac(world / spacing + 0.5) - 0.5) * spacing / footprint;
    float2 coverage = saturate(0.5 * width + 0.5 - pixels) * min(width, 1.0);
    coverage *= smoothstep(3.0, 10.0, spacing / footprint);
    return max(coverage.x, coverage.y);
}

[shader("fragment")]
float4 fragmentMain(VsOut i) : SV_Target0 {
    if (i.grid.w <= 0.0) return i.color;

    float2 world = i.grid.xy;
    float2 dx = ddx(world), dy = ddy(world);
    float2 footprint = max(sqrt(dx * dx + dy * dy), 1e-6);
    float pixelSize = max(length(dx), 1e-6);
    float depth = i.grid.z;
    float fade = smoothstep(1.0, 4.0, depth) * (1.0 - smoothstep(0.72, 0.99, depth / i.grid.w));
    fade *= 1.0 - smoothstep(8.0, 40.0, length(dy) / pixelSize);

    // Keep each decade fixed to the origin as its major lines become the next minor lines.
    float level = max(0.0, log10(72.0 * pixelSize));
    float stepSize = pow(10.0, floor(level));
    float blend = smoothstep(0.0, 1.0, frac(level));
    float fine = gridLines(world, footprint, stepSize, 0.85) * (1.0 - blend) * 0.55;
    float major = gridLines(world, footprint, stepSize * 10.0, lerp(1.5, 0.85, blend)) * lerp(1.0, 0.55, blend);
    float coarse = gridLines(world, footprint, stepSize * 100.0, 1.5) * blend;
    return float4(i.color.rgb, i.color.a * fade * max(fine, max(major, coarse)));
}
