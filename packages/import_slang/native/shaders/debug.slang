struct FrameCB {
    column_major float4x4 mvp;
};

[[vk::binding(0, 1)]]
ConstantBuffer<FrameCB> gFrame;

struct VsIn {
    float3 pos : TEXCOORD0;
    float4 color : TEXCOORD1;
};

struct VsOut {
    float4 clip : SV_Position;
    float4 color : TEXCOORD0;
};

[shader("vertex")]
VsOut vertexMain(VsIn vi) {
    VsOut o;
    o.clip = mul(gFrame.mvp, float4(vi.pos, 1.0));
    o.color = vi.color;
    return o;
}

[shader("fragment")]
float4 fragmentMain(VsOut i) : SV_Target0 {
    return i.color;
}
