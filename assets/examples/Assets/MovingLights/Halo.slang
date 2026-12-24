// @surface
// @param radiance 1.65

float4 surface(VsOut i, float3 shade, SurfaceParams params) {
    float3 view = normalize(gFrame.eye - i.wpos);
    float3 n = normalize(i.nrm);
    float rim = pow(1.0 - saturate(dot(n, view)), 3.0);
    float3 tint = gFrame.baseColor.rgb;
    float3 gold = tint * (0.32 * shade + params.radiance * (0.42 + 1.8 * rim));
    return float4(gold, 1);
}
