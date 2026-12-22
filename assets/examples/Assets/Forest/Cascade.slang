// @surface
// @param speed 0.94

float4 surface(VsOut i, float3 shade, SurfaceParams params) {
    // V measures flight time. The curved mesh stretches streaks as the water accelerates.
    float t = gFrame.time * params.speed;
    float2 uv = i.uv;
    float2 flow = float2(uv.x, uv.y - t);
    float3 ribbons = gTex.Sample(flow * float2(2.7, 0.48)).rgb;
    float3 spray = gTex.Sample((flow + ribbons.rg * 0.014) * float2(8.2, 1.9) + float2(0, t * 0.24)).rgb;
    float edge = min(uv.x, 1.0 - uv.x);
    float coverage = smoothstep(0.0, 0.046, edge - (ribbons.b - 0.46) * 0.065);
    float breakup = smoothstep(0.08, 0.63, uv.y);
    float strands = gTex.Sample(float2(uv.x * 1.75, 0.28 + 0.031 * sin(t + 6.0 * uv.y))).g;
    float froth = smoothstep(0.2, 0.84, ribbons.r * 0.54 + spray.g * 0.36 + uv.y * 0.31);
    float3 water = lerp(float3(0.065, 0.27, 0.29), float3(0.86, 0.96, 1.0), froth);
    float density = lerp(1.0, smoothstep(0.19, 0.59, strands + spray.b * 0.23), breakup);
    return float4(water * (0.65 + 0.35 * shade), coverage * density * (0.53 + 0.46 * froth));
}
