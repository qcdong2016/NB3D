// @surface
// @param speed 0.85
// @param foam 0.24
// @param ripples 1.0
// @param clarity 1.0

float4 surface(VsOut i, float3 shade, SurfaceParams params) {
    // River.obj uses the terrain's diagonals. Both UV components are in metres:
    // lateral distance from the centreline and water level minus bed elevation.
    float depth = max(i.uv.y, 0.0);
    float time = gFrame.time * params.speed;
    float2 channel = float2(i.uv.x, i.wpos.z);
    float3 toEye = gFrame.eye - i.wpos;
    float3 view = toEye / max(length(toEye), 0.001);
    float detail = 1.0 - smoothstep(24.0, 115.0, length(toEye));

    // Two currents travel downstream at different speeds. Cross-channel drift
    // breaks up long parallel streaks without stretching the pattern over time.
    float3 swell = gTex.Sample(channel * float2(0.078, 0.052) - float2(0.006, 0.055) * time).rgb;
    float2 drift = swell.rg - swell.gb;
    float2 flow = channel + drift * 0.32;
    float3 ripple = gTex.Sample(flow * float2(0.21, 0.34) + float2(0.025, -0.25) * time).rgb;
    float3 grain = gTex.Sample(flow * float2(0.63, 0.87) - float2(0.041, 0.45) * time).rgb;
    float2 slope = drift * 0.115 + (ripple.gb - ripple.br) * 0.17 + (grain.br - grain.rg) * (0.09 * detail);
    slope *= params.ripples * (0.5 + 0.5 * detail) * smoothstep(0.0, 0.19, depth);
    float3 normal = normalize(float3(slope.x, 1.0, slope.y + 0.009));
    float3 reflected = reflect(-view, normal);

    // Approximate the forest sky and dark tree line at grazing angles.
    float facing = saturate(dot(view, normal));
    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    float3 sky = lerp(float3(0.82, 0.87, 0.90), float3(0.18, 0.46, 0.80),
                      1.0 - exp(-3.6 * max(0.0, reflected.y)));
    float canopy = smoothstep(0.015, 0.24, reflected.y + drift.x * 0.09);
    float3 reflection = lerp(float3(0.12, 0.23, 0.20), sky, canopy);
    float sun = saturate(dot(reflected, -gFrame.lightDir.xyz));
    float direct = saturate((shade.g - gFrame.ambient.g) * 1.3);
    float glint = (0.13 * pow(sun, 36.0) + 0.88 * pow(sun, 420.0)) * direct;

    // Clear gravel shallows, with a longer optical path when viewed edge-on.
    float opticalDepth = depth / (max(params.clarity, 0.1) * max(0.32, facing));
    float absorption = 1.0 - exp(-1.45 * opticalDepth);
    float3 tint = lerp(float3(0.24, 0.40, 0.32), gFrame.baseColor.rgb, smoothstep(0.0, 0.55, depth));
    float3 water = lerp(tint * (0.35 + 0.65 * shade), reflection, fresnel);
    water += glint * gFrame.lightColor.rgb;

    float shallows = 1.0 - smoothstep(0.06, 0.29, depth);
    float foam = smoothstep(0.26, 0.56, ripple.r - ripple.g + drift.y * 0.4 + grain.b * 0.15);
    water = lerp(water, float3(0.78, 0.87, 0.82), saturate(foam * shallows * params.foam * detail));
    float coverage = smoothstep(0.012, 0.17, depth + min(depth, 0.08) * drift.x * 0.46);
    float alpha = lerp(absorption, 1.0, saturate(fresnel + glint));
    return float4(saturate(water), coverage * alpha);
}
