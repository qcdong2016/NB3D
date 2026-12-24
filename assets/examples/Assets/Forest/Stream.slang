// @surface
// @param speed 0.85
// @param foam 0.24
// @param ripples 1.0
// @param clarity 1.0

float4 surface(VsOut i, float3 shade, SurfaceParams params) {
    // Each shared vertex stores a flow vector in RG and signed water depth in V.
    float depth = max(i.uv.y, 0.0);
    float time = gFrame.time * params.speed;
    float2 current = (i.col.rg - 0.625) / 0.375;
    float2 channel = i.wpos.xz;
    shade /= max(i.col, 0.25);
    float3 toEye = gFrame.eye - i.wpos;
    float3 view = toEye / max(length(toEye), 0.001);
    float detail = 1.0 - smoothstep(24.0, 115.0, length(toEye));

    // Crossfade two short advection cycles so bends and junctions do not stretch over time.
    float phase = frac(time * 0.24);
    float2 a = channel - current * phase * 3.7;
    float2 b = channel - current * frac(phase + 0.5) * 3.7;
    float weight = abs(2.0 * phase - 1.0);
    float3 swell = lerp(gTex.Sample(a * 0.072).rgb, gTex.Sample(b * 0.072).rgb, weight);
    float2 drift = swell.rg - swell.gb;
    a += drift * 0.32;
    b += drift * 0.32;
    float3 ripple = lerp(gTex.Sample(a * 0.29).rgb, gTex.Sample(b * 0.29).rgb, weight);
    float3 grain = lerp(gTex.Sample(a * 1.43).rgb, gTex.Sample(b * 1.43).rgb, weight);
    float2 slope = drift * 0.115 + (ripple.gb - ripple.br) * 0.17 + (grain.br - grain.rg) * (0.17 * detail);
    slope *= params.ripples * (0.5 + 0.5 * detail) * smoothstep(0.0, 0.19, depth);
    float3 normal = normalize(float3(slope.x, 1.0, slope.y) + (i.nrm - float3(0, 1, 0)));
    float3 reflected = reflect(-view, normal);

    // Approximate the forest sky and dark tree line at grazing angles.
    float facing = saturate(dot(view, normal));
    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    float3 sky = lerp(float3(1.0, 0.62, 0.31), float3(0.06, 0.30, 0.82),
                      1.0 - exp(-3.6 * max(0.0, reflected.y)));
    float canopy = smoothstep(0.015, 0.24, reflected.y + drift.x * 0.09);
    float3 reflection = lerp(float3(0.07, 0.16, 0.16), sky, canopy);
    float sun = saturate(dot(reflected, -gView.sun[0].direction.xyz));
    // Remove the unshadowed sky fill so only direct sunlight produces glints.
    float3 fill = gView.sun[1].color.rgb * saturate(dot(normalize(i.nrm), -gView.sun[1].direction.xyz));
    float direct = saturate((shade.r - gView.ambient.r - fill.r) * 1.6);
    float glint = (0.09 * pow(sun, 76.0) + 5.5 * pow(sun, 1050.0)) * direct;

    // Clear gravel shallows, with a longer optical path when viewed edge-on.
    float opticalDepth = depth / (max(params.clarity, 0.1) * max(0.32, facing));
    float absorption = 1.0 - exp(-1.45 * opticalDepth);
    float3 tint = lerp(float3(0.24, 0.40, 0.32), gFrame.baseColor.rgb, smoothstep(0.0, 0.55, depth));
    float3 water = lerp(tint * (0.28 + 0.69 * shade), reflection, fresnel);
    water += glint * gView.sun[0].color.rgb;

    float shallows = 1.0 - smoothstep(0.06, 0.29, depth);
    float foam = smoothstep(0.26, 0.56, ripple.r - ripple.g + drift.y * 0.4 + grain.b * 0.15);
    water = lerp(water, float3(0.78, 0.87, 0.82), saturate(foam * shallows * params.foam * detail));
    float coverage = smoothstep(0.012, 0.17, depth + min(depth, 0.08) * drift.x * 0.46);
    float alpha = lerp(absorption, 1.0, saturate(fresnel + glint));
    return float4(water, coverage * alpha);
}
