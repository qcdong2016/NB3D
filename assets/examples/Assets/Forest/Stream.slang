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
    float2 slope = drift * 0.065 + (ripple.gb - ripple.br) * 0.16 + (grain.br - grain.rg) * (0.16 * detail);
    slope *= params.ripples * (0.25 + 0.75 * detail) * smoothstep(0.0, 0.19, depth);
    float3 normal = normalize(i.nrm + float3(slope.x, 0, slope.y));
    float3 reflected = reflect(-view, normal);

    // Keep the distant reflection continuous as ripples cross the horizon.
    float facing = saturate(dot(view, normal));
    float fresnel = 0.02 + 0.98 * pow(1.0 - facing, 5.0);
    float3 horizon = gView.horizon.rgb;
    if (gView.fog.modeEndHeightFar.x > 0.0)
        horizon = lerp(horizon, gView.fog.colorDensity.rgb, 0.92);
    float elevation = max(0.0, reflected.y);
    float3 sky = lerp(horizon, gView.zenith.rgb, 1.0 - exp(-1.3 * elevation));
    // Rough water averages the saturated sky with indirect light from both banks.
    float luminance = dot(sky, float3(0.2126, 0.7152, 0.0722));
    sky = lerp(sky, float3(luminance), 0.53);
    float3 reflection = lerp(gView.ground.rgb * 0.65, sky, smoothstep(-0.065, 0.36, reflected.y));
    float sun = saturate(dot(reflected, -gView.sun[0].direction.xyz));
    // Remove the unshadowed sky fill so only direct sunlight produces glints.
    float3 fill = gView.sun[1].color.rgb * saturate(dot(normalize(i.nrm), -gView.sun[1].direction.xyz));
    float direct = saturate((shade.r - gView.ambient.r - fill.r) * 1.6);
    float glint = (0.09 * pow(sun, 76.0) + 5.5 * pow(sun, 1050.0)) * direct;

    // Clear gravel shallows, with a longer optical path when viewed edge-on.
    float opticalDepth = depth / (max(params.clarity, 0.1) * max(0.32, facing));
    float absorption = 1.0 - exp(-1.45 * opticalDepth);
    // Composite reflected light independently of the light scattered by the water.
    float scattered = (1.0 - fresnel) * absorption;
    float alpha = fresnel + scattered;
    float3 water = gFrame.baseColor.rgb * (0.28 + 0.69 * shade) * scattered;
    water += reflection * fresnel + glint * gView.sun[0].color.rgb;
    water /= alpha;

    float shallows = 1.0 - smoothstep(0.06, 0.29, depth);
    float foam = smoothstep(0.26, 0.56, ripple.r - ripple.g + drift.y * 0.4 + grain.b * 0.15);
    water = lerp(water, float3(0.78, 0.87, 0.82), saturate(foam * shallows * params.foam * detail));
    float coverage = smoothstep(0.012, 0.17, depth + min(depth, 0.08) * drift.x * 0.46);
    return float4(water, coverage * alpha);
}
