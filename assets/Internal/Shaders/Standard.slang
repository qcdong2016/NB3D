// @surface

float4 surface(VsOut i, float3 shade, SurfaceParams params) {
    float4 color = gTex.Sample(i.uv);
    return float4(saturate(color.rgb * gFrame.baseColor.rgb * shade), color.a);
}
