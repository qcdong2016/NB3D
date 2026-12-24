// @pass ScreenEffects
#include "fullscreen.slangh"

struct Params {
    column_major float4x4 reprojection;
    column_major float4x4 inverseVP;
    float4 lens, texel, camera, options, fog, fogColor, key, sun;
    column_major float4x4 cascades[4];
    float4 splits, atlas;
};
[[vk::binding(0, 3)]]
ConstantBuffer<Params> frame : register(b0, space3);
[[vk::binding(0, 2)]]
Sampler2D source : register(t0, space2) : register(s0, space2);
[[vk::binding(1, 2)]]
Sampler2D depthMap : register(t1, space2) : register(s1, space2);
[[vk::binding(2, 2)]]
Sampler2D auxiliary : register(t2, space2) : register(s2, space2);
[[vk::binding(3, 2)]]
Sampler2D extra : register(t3, space2) : register(s3, space2);

float linearDepth(float z) {
    return frame.lens.w / (z - frame.lens.z);
}

float4 clipAt(float2 uv, float d) {
    return float4(uv * float2(2, -2) + float2(-1, 1), d, 1);
}

float3 viewPosition(float2 uv, float d) {
    return float3(clipAt(uv, d).xy * frame.lens.xy, 1) * linearDepth(d);
}

float2 project(float3 p) {
    return p.xy / (p.z * frame.lens.xy) * float2(0.5, -0.5) + 0.5;
}

float4 reduceDepth(float2 pixel) {
    float2 uv = (floor(pixel) * 2 + 0.5) * frame.texel.xy;
    float2 d = frame.texel.xy;
    float a = source.SampleLevel(uv, 0).r;
    float b = source.SampleLevel(uv + float2(d.x, 0), 0).r;
    float c = source.SampleLevel(uv + float2(0, d.y), 0).r;
    float e = source.SampleLevel(uv + d, 0).r;
    return float4(min(min(a, b), min(c, e)), 0, 0, 1);
}

float3 reflections(float2 uv, float d, float3 color) {
    float4 packed = auxiliary.SampleLevel(uv, 0);
    float roughness = packed.a;
    if (d >= 1 || roughness > 0.74) return color;
    float3 n = normalize(packed.rgb * 2 - 1);
    float3 p = viewPosition(uv, d);
    float3 dir = reflect(normalize(p), n);
    if (dot(n, -p) <= 0) return color;
    float fresnel = pow(1 - saturate(dot(-normalize(p), n)), 5);
    float3 origin = p + n * max(0.015, p.z * 0.002);
    float stepSize = max(0.04, p.z * 0.012);
    float t = stepSize;
    float previousDelta = 0;
    for (int j = 0; j < 48; ++j) {
        float3 q = origin + dir * t;
        if (q.z <= 0.01 || t > 60) break;
        float2 hit = project(q);
        if (any(hit <= 0) || any(hit >= 1)) break;
        float coarse = linearDepth(extra.SampleLevel(hit, 0).r);
        float stepLength = stepSize + t * 0.045;
        if (q.z < coarse - 2 * stepLength) {
            previousDelta = -2 * stepLength;
            t += 2 * stepLength;
            continue;
        }
        float delta = q.z - linearDepth(depthMap.SampleLevel(hit, 0).r);
        if (previousDelta < 0 && delta >= 0 && delta < stepLength * 2 + 0.02) {
            float lo = max(0.0, t - 2 * stepLength), hi = t;
            [ForceUnroll]
            for (int k = 0; k < 5; ++k) {
                float mid = (lo + hi) * 0.5;
                float3 v = origin + dir * mid;
                if (v.z > linearDepth(depthMap.SampleLevel(project(v), 0).r)) hi = mid;
                else lo = mid;
            }
            hit = project(origin + dir * hi);
            float3 hitNormal = normalize(auxiliary.SampleLevel(hit, 0).rgb * 2 - 1);
            float confidence = smoothstep(0, 0.25, dot(hitNormal, -dir)) * smoothstep(0.04, 0.3, hi);
            float2 edge = min(hit, 1 - hit);
            float weight = saturate(min(edge.x, edge.y) * 12) * (1 - smoothstep(0.1, 0.74, roughness));
            float2 blur = frame.texel.xy * min(4.0, roughness * roughness * hi * 8);
            float3 reflected = source.SampleLevel(hit, 0).rgb * 0.4;
            reflected += (source.SampleLevel(hit + blur, 0).rgb + source.SampleLevel(hit - blur, 0).rgb
                + source.SampleLevel(hit + blur * float2(-1,1), 0).rgb
                + source.SampleLevel(hit + blur * float2(1,-1), 0).rgb) * 0.15;
            return lerp(color, reflected * confidence + color * (1 - confidence),
                saturate(frame.options.x * weight * (0.15 + 0.85 * fresnel)));
        }
        previousDelta = delta;
        t += stepLength;
    }
    return color;
}

float3 temporal(float2 uv, float3 color) {
    float4 mv = auxiliary.SampleLevel(uv, 0);
    float2 prev = uv - mv.xy;
    if (any(prev <= 0) || any(prev >= 1) || mv.w <= 0) return color;
    float4 old = extra.SampleLevel(prev, 0);
    float speed = length(mv.xy / frame.texel.xy);
    // At a stationary silhouette, jitter alternates between the leaf and its background.
    // Keep bounded history for partial coverage, but reject disocclusions in motion.
    bool depthMismatch = abs(old.a - mv.z) > max(0.02, 0.02 * mv.z);
    if (depthMismatch && speed >= 0.5) return color;
    float3 lo = color, hi = color;
    [ForceUnroll]
    for (int y = -1; y <= 1; y++) {
        [ForceUnroll]
        for (int x = -1; x <= 1; x++) {
            float3 c = source.SampleLevel(uv + frame.texel.xy * float2(x,y), 0).rgb;
            lo = min(lo, c);
            hi = max(hi, c);
        }
    }
    float feedback = depthMismatch ? 0.78 * (1.0 - smoothstep(0.0, 0.5, speed))
                                   : lerp(0.9, 0.55, saturate(speed * 0.1));
    return lerp(color, clamp(old.rgb, lo, hi), feedback);
}

float3 defocus(float2 uv, float3 c, float z) {
    float radius = clamp(abs(z - frame.options.y) / max(z, 0.01) * frame.options.z, 0, 16);
    if (radius < 0.5) return c;
    float weight = 1;
    for (int j = 0; j < 20; ++j) {
        float theta = 2.39996323 * j;
        float2 tap = uv + frame.texel.xy * float2(cos(theta), sin(theta)) * radius * sqrt((j + 0.5) / 20);
        float depth = linearDepth(depthMap.SampleLevel(tap, 0).r);
        float w = smoothstep(0.9 * z, z, depth);
        c += source.SampleLevel(tap, 0).rgb * w;
        weight += w;
    }
    return c / weight;
}

float sunlight(float3 p, float z) {
    if (frame.atlas.x == 0 || z > frame.atlas.w) return 1;
    int layer = z < frame.splits.x ? 0 : z < frame.splits.y ? 1 : z < frame.splits.z ? 2 : 3;
    float4 clip = mul(frame.cascades[layer], float4(p, 1));
    float3 ndc = clip.xyz / clip.w;
    if (any(abs(ndc.xy) >= 1)) return 1;
    int grid = int(frame.atlas.x);
    float2 uv = (float2(layer % grid, layer / grid) + ndc.xy * float2(0.5, -0.5) + 0.5) / grid;
    return ndc.z <= auxiliary.SampleLevel(uv, 0).r ? 1 : 0;
}

float3 scatter(float2 uv, float d, float3 c) {
    float4 world = mul(frame.inverseVP, clipAt(uv, d));
    float3 ray = world.xyz / world.w - frame.camera.xyz;
    float distance = max(length(ray), 0.001);
    ray /= distance;
    float stepSize = min(distance, frame.fog.z) / 24;
    float phase = 0.25 / pow(max(0.1, 1.25 - dot(ray, frame.sun.xyz)), 1.5);
    float transmittance = 1;
    float3 sum = 0;
    float jitter = frac(52.9829189 * frac(dot(uv / frame.texel.xy, float2(0.06711056,0.00583715))));
    for (int j = 0; j < 24; ++j) {
        float t = (j + jitter) * stepSize;
        float3 p = frame.camera.xyz + ray * t;
        float density = frame.fog.x * exp(clamp(-p.y * frame.fog.y, -10.0, 5.0));
        float a = 1 - exp(-density * stepSize);
        float visibility = sunlight(p, t * linearDepth(d) / distance);
        sum += transmittance * a * (frame.fogColor.rgb + frame.key.rgb * phase * visibility);
        transmittance *= 1 - a;
    }
    return c * transmittance + sum;
}

[shader("fragment")]
float4 fragmentMain(Vertex i) : SV_Target0 {
    int stage = int(frame.texel.z);
    float2 uv = i.uv;
    if (stage == 0) return reduceDepth(i.clip.xy);
    float d = depthMap.SampleLevel(uv, 0).r;
    if (stage == 1) {
        float4 prev = mul(frame.reprojection, clipAt(uv, d));
        return float4(uv - (prev.xy / max(prev.w, 1e-5) * float2(0.5, -0.5) + 0.5),
            clamp(prev.w, 0, 65504), prev.w > 0 && d < 1 ? 1 : 0);
    }
    float3 color = source.SampleLevel(uv, 0).rgb;
    if (stage == 2) color = reflections(uv, d, color);
    if (stage == 3) color = scatter(uv, d, color);
    if (stage == 4) color = defocus(uv, color, linearDepth(d));
    if (stage == 5) {
        if (frame.texel.w > 0) color = temporal(uv, color);
        return float4(color, min(linearDepth(d), 65504.0));
    }
    return float4(color, 1);
}
