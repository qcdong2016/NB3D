// @pass Particle
#include "fog.slangh"
struct FrameCB {
    column_major float4x4 vp;
    float4 tile;
    FogUniforms fog;
};
[[vk::binding(0, 1)]]
ConstantBuffer<FrameCB> frame : register(b0, space1);
[[vk::binding(0, 2)]]
Sampler2D sprite : register(t0, space2) : register(s0, space2);

struct Instance {
    float4 center : TEXCOORD0;
    float4 right : TEXCOORD1;
    float4 up : TEXCOORD2;
    float4 color : TEXCOORD3;
    float4 frames : TEXCOORD4;
};
struct Vertex {
    float4 clip : SV_Position;
    float4 color : TEXCOORD0;
    float4 uv : TEXCOORD1;
    float4 params : TEXCOORD2;
    float3 mist : TEXCOORD3;
};

[shader("vertex")]
Vertex vertexMain(Instance i, uint id : SV_VertexID) {
    float2 uv = float2(id == 1 || id == 4 || id == 5, id == 2 || id == 3 || id == 5);
    float3 p = i.center.xyz + i.right.xyz * (uv.x - 0.5) + i.up.xyz * (0.5 - uv.y);
    Vertex o;
    o.clip = mul(frame.vp, float4(p, 1));
    o.color = i.color;
    float fog = fogAmount(frame.fog, p);
    // Additive particles only lose radiance. Alpha-blended sprites also scatter fog light.
    o.color.rgb *= 1.0 - fog;
    o.mist = frame.tile.z > 0 ? float3(0.0) : frame.fog.colorDensity.rgb * fog;
    o.uv = (i.frames + uv.xyxy) * frame.tile.xyxy;
    o.params = float4(uv * 2 - 1, i.right.w, i.up.w);
    return o;
}

[shader("fragment")]
float4 fragmentMain(Vertex i) : SV_Target0 {
    float4 color = sprite.Sample(i.uv.xy);
    if (i.params.z > 0) color = lerp(color, sprite.Sample(i.uv.zw), i.params.z);
    if (i.params.w > 0)
        color.a *= 1 - smoothstep(1 - i.params.w, 1, length(i.params.xy));
    return color * i.color + float4(i.mist, 0);
}
