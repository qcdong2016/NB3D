// @pass Skybox
#include "fog.slangh"
struct Lens {
    column_major float4x4 rays;
};
struct Sky {
    float4 zenith;
    float4 horizon;
    float4 ground;
    float4 sun;
    float4 tint;
    float4 panorama;
    FogUniforms fog;
};
[[vk::binding(0, 1)]]
ConstantBuffer<Lens> lens : register(b0, space1);
[[vk::binding(0, 3)]]
ConstantBuffer<Sky> sky : register(b0, space3);
[[vk::binding(0, 2)]]
Sampler2D environmentMap : register(t0, space2) : register(s0, space2);

struct Vertex {
    float4 clip : SV_Position;
    float3 ray : TEXCOORD0;
};

[shader("vertex")]
Vertex vertexMain(uint id : SV_VertexID) {
    float2 p = float2(id == 1 ? 3.0 : -1.0, id == 2 ? 3.0 : -1.0);
    Vertex o;
    o.clip = float4(p, 1, 1);
    o.ray = mul(lens.rays, float4(p, 0, 1)).xyz;
    return o;
}

float skyHash(float2 p) {
    float3 q = frac(p.xyx * float3(0.1031, 0.1030, 0.0973));
    q += dot(q, q.yzx + 33.33);
    return frac((q.x + q.y) * q.z);
}

float skyNoise(float2 p) {
    float2 cell = floor(p);
    float2 f = frac(p);
    f = f * f * (3.0 - 2.0 * f);
    return lerp(lerp(skyHash(cell), skyHash(cell + float2(1, 0)), f.x),
                lerp(skyHash(cell + float2(0, 1)), skyHash(cell + 1.0), f.x), f.y);
}

float3 skyColor(float3 ray) {
    if (sky.panorama.z > 0.0) {
        float2 r = sky.panorama.xy;
        float2 dir = float2(dot(ray.xz, r), dot(ray.zx, r * float2(1, -1)));
        float u = 0.5 + atan2(dir.x, dir.y) * 0.159154943;
        float v = acos(clamp(ray.y, -1.0, 1.0)) * 0.318309886;
        // Wrap only longitude and avoid a false mip jump at the seam.
        float2 uv = float2(u, clamp(v, sky.panorama.w, 1.0 - sky.panorama.w));
        float2 dx = ddx(uv), dy = ddy(uv);
        dx.x -= round(dx.x);
        dy.x -= round(dy.x);
        return environmentMap.SampleGrad(uv, dx, dy).rgb;
    }
    float3 pole = ray.y >= 0 ? sky.zenith.rgb : sky.ground.rgb;
    float3 color = lerp(sky.horizon.rgb, pole, 1.0 - exp(-abs(ray.y) * 3.6));
    float d = saturate(dot(ray, sky.sun.xyz));
    float halo = 0.22 * pow(d, 18.0) + 0.38 * pow(d, 380.0);
    float disc = smoothstep(0.99988, 0.99996, d);
    color += sky.tint.rgb * sky.sun.w * (disc + halo) * smoothstep(-0.03, 0.04, ray.y);
    float cover = sky.tint.w;
    if (cover > 0.0 && ray.y > 0.0) {
        // Project onto a distant cloud layer and soften the horizon.
        float2 p = ray.xz / (ray.y + 0.08) * float2(1.8, 2.6);
        float n = 0.54 * skyNoise(p) + 0.27 * skyNoise(p * 2.1 + 14.0)
                + 0.13 * skyNoise(p * 4.4) + 0.06 * skyNoise(p * 9.1);
        float opacity = smoothstep(0.90 - cover, 1.23 - cover, n) * smoothstep(0.0, 0.18, ray.y);
        color = lerp(color, lerp(sky.horizon.rgb, float3(1.0), n), opacity * 0.88);
    }
    return color;
}

[shader("fragment")]
float4 fragmentMain(Vertex i) : SV_Target0 {
    float3 ray = normalize(i.ray);
    float3 color = skyColor(ray);
    // Grazing rays travel farther through the fog layer than vertical rays.
    float4 range = sky.fog.modeEndHeightFar;
    float pathLength = min(range.w, range.z / max(abs(ray.y), 0.0001));
    float amount = range.z > 0.0 ? distanceFog(sky.fog, pathLength) : 0.0;
    return float4(lerp(color, sky.fog.colorDensity.rgb, amount), 1);
}
