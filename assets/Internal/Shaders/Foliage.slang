// @surface
// @param roughness 0.86
// @param transmission 0.35
// @param normalUp 0.3
// @param reflectionStrength 0.15
// @param vertexContrast 1
#define PBR_SURFACE 1
#define THIN_FOLIAGE 1
#include "Engine/pbr.slangh"

float4 surface(VsOut i, float3 shade, SurfaceParams params) {
    return gTex.Sample(i.uv);
}

Lighting prepareLighting(VsOut i, SurfaceParams params) {
    float4 texel = surface(i, float3(1), params);
    if (texel.a < i.alphaRef) discard;
    float3 albedo = texel.rgb * gFrame.baseColor.rgb * pow(saturate(i.col), max(0.1, params.vertexContrast));
    float3 view = normalize(gFrame.eye - i.wpos);
    // Shade both sides of a leaf, blending towards the canopy normal on fine blades.
    float3 n = normalize(i.nrm);
    if (dot(n, view) < 0) n = -n;
    float3 blended = lerp(n, float3(0, 1, 0), saturate(params.normalUp));
    if (dot(blended, blended) > 0.0001) n = normalize(blended);
    Lighting m = makeLighting(n, view, albedo, texel.a, 0, clamp(params.roughness, 0.4, 1.0),
                              max(0.0, params.reflectionStrength));
    // The diffuse sky fill reaches both sides through neighbouring leaves.
    m.indirect += albedo * gView.ambient.rgb * 0.78;
    // Suppress transmission on the brown bark of mixed foliage atlases.
    m.transmission = saturate(params.transmission) * smoothstep(-0.24, 0.0, (texel.g - texel.r) / max(texel.g, 0.001));
    return m;
}
