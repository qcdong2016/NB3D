// @pass EnvironmentFilter
#include "fullscreen.slangh"

struct Environment {
    float4 zenith, horizon, ground, panorama;
    float4 sun, radiance;
};
[[vk::binding(0, 3)]]
ConstantBuffer<Environment> env : register(b0, space3);
[[vk::binding(0, 2)]]
Sampler2D panorama : register(t0, space2) : register(s0, space2);

static const float pi = 3.14159265;

float3 sampleSky(float3 ray) {
    if (env.panorama.z > 0) {
        float2 r = env.panorama.xy;
        float2 dir = float2(dot(ray.xz, r), dot(ray.zx, r * float2(1, -1)));
        float u = 0.5 + atan2(dir.x, dir.y) / (2 * pi);
        float v = acos(clamp(ray.y, -1.0, 1.0)) / pi;
        return panorama.SampleLevel(float2(u, clamp(v, env.panorama.w, 1 - env.panorama.w)), 0).rgb;
    }
    float3 pole = ray.y >= 0 ? env.zenith.rgb : env.ground.rgb;
    float3 c = lerp(env.horizon.rgb, pole, 1.0 - exp(-abs(ray.y) * 3.6));
    float d = saturate(dot(ray, env.sun.xyz));
    return c + env.radiance.rgb * env.sun.w * (0.22 * pow(d, 18.0) + 0.38 * pow(d, 380.0));
}

float2 integrateBRDF(float nv, float a2) {
    float3 v = float3(sqrt(saturate(1 - nv * nv)), 0, nv);
    float2 sum = 0;
    for (uint k = 0; k < 128; ++k) {
        float u = (float(k) + 0.5) / 128.0;
        float phi = float(k) * 2.39996323;
        float nh = sqrt((1 - u) / (1 + (a2 - 1) * u));
        float3 h = float3(float2(cos(phi), sin(phi)) * sqrt(saturate(1 - nh * nh)), nh);
        float vh = saturate(dot(v, h));
        float nl = 2 * vh * nh - nv;
        if (nl > 0) {
            float g = nl * sqrt(nv * nv * (1 - a2) + a2) + nv * sqrt(nl * nl * (1 - a2) + a2);
            float w = 2 * nl * vh / max(g * nh, 1e-6);
            float f = pow(1 - vh, 5);
            sum += float2(1 - f, f) * w;
        }
    }
    return sum / 128.0;
}

// Six GGX levels, cosine-weighted irradiance and the split-sum BRDF in one atlas.
[shader("fragment")]
float4 fragmentMain(Vertex i) : SV_Target0 {
    int band = int(i.uv.y * 8);
    float2 uv = float2(i.uv.x, frac(i.uv.y * 8));
    if (band == 7) return float4(integrateBRDF(uv.x, pow(uv.y, 4)), 0, 1);
    float phi = (uv.x - 0.5) * 2 * pi;
    float theta = uv.y * pi;
    float3 n = float3(sin(phi) * sin(theta), cos(theta), cos(phi) * sin(theta));
    if (band == 0) return float4(sampleSky(n), 1);
    float3 x = float3(cos(phi), 0, -sin(phi));
    float3 y = cross(n, x);
    float a2 = pow(float(band) / 5, 4);
    float4 sum = 0;
    for (int k = 0; k < 64; ++k) {
        float u = (float(k) + 0.5) / 64;
        float angle = float(k) * 2.39996323;
        float nh = band == 6 ? sqrt(1 - u) : sqrt((1 - u) / (1 + (a2 - 1) * u));
        float3 h = n * nh + (x * cos(angle) + y * sin(angle)) * sqrt(saturate(1 - nh * nh));
        float3 l = band == 6 ? h : reflect(-n, h);
        float weight = band == 6 ? 1 : saturate(dot(n, l));
        sum += float4(sampleSky(l), 1) * weight;
    }
    return float4(sum.rgb / max(sum.a, 1e-5), 1);
}
