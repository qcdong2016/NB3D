// @surface
// @param speed 1
// @param foam 0.42

float4 surface(VsOut i, float3 shade, SurfaceParams params) {
    // U spans the channel, V follows the current in metres. Two flow speeds
    // break up the repeating ripples as the stream winds around bends.
    float time = gFrame.time * params.speed;
    float2 st = i.uv * float2(3.0, 0.16);
    float2 ripple = gTex.Sample(st - float2(0.013, 0.23) * time).rg - 0.5;
    float2 detail = gTex.Sample(st * float2(2.7, 3.1) + ripple * 0.24 + float2(0.025, -0.49) * time).rg - 0.5;
    float2 waves = ripple + 0.48 * detail;
    float bank = smoothstep(0.46, 0.84, abs(i.uv.x * 2.0 - 1.0) + waves.x * 0.16);
    float crest = smoothstep(0.12, 0.41, waves.x + waves.y * 0.6);
    float3 deep = gFrame.baseColor.rgb;
    float3 water = lerp(deep, float3(0.27, 0.47, 0.41), bank);
    water += float3(0.14, 0.24, 0.30) * (0.4 + waves.y) + crest * (0.19 + bank * params.foam);
    return float4(saturate(water * (0.75 + shade * 0.25)), 1.0 - 0.34 * bank);
}
