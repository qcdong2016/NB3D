// @surface
// @param metallic 0
// @param roughness 0.5
// @param normalStrength 1
// @param uvScale 1
// @param reflectionStrength 1
// @texture normalMap
// @texture metallicRoughnessMap
#define PBR_SURFACE 1
#include "Engine/pbr.slangh"

// Shadow and picking passes only need coverage.
float4 surface(VsOut i, float3 shade, SurfaceParams params) {
    return gTex.Sample(i.uv * params.uvScale);
}

Lighting prepareLighting(VsOut i, SurfaceParams params) {
    float2 uv = i.uv * params.uvScale;
    float4 base = surface(i, float3(1), params);
    float3 n = dot(i.nrm, i.nrm) > 0.0001 ? normalize(i.nrm) : float3(0, 1, 0);
    if (gFrame.hasTexture.x > 0 && params.normalStrength != 0) {
        float3 ts = normalMap.Sample(uv).rgb * 2.0 - 1.0;
        ts.xy *= params.normalStrength;
        n = mappedNormal(n, i.wpos, uv, ts);
    }
    // glTF convention: green is roughness and blue is metallic. White is neutral.
    float2 mr = metallicRoughnessMap.Sample(uv).bg;
    float3 albedo = pow(saturate(base.rgb * gFrame.baseColor.rgb * i.col), 2.2);
    return makeLighting(n, normalize(gFrame.eye - i.wpos), albedo, base.a,
                        saturate(params.metallic * mr.x), clamp(params.roughness * mr.y, 0.06, 1.0),
                        max(0.0, params.reflectionStrength));
}
