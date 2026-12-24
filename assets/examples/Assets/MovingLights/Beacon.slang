// @surface
// @param radiance 12

float4 surface(VsOut i, float3 shade, SurfaceParams params) {
    float facing = saturate(dot(normalize(i.nrm), normalize(gFrame.eye - i.wpos)));
    float3 tint = gFrame.baseColor.rgb;
    float3 core = lerp(tint, float3(1.0), 0.35 * pow(facing, 12.0));
    return float4(core * params.radiance * (0.18 + facing * facing), 1.0);
}
