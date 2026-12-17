// SDL expects fragment images in set 2. Slang cannot infer that set from
// the separate HLSL texture and sampler registers of a combined Sampler2D.
[[vk::binding(0, 2)]]
Sampler2D image : register(t0, space2) : register(s0, space2);

struct Fragment {
    float4 position : SV_Position;
    float2 uv : TEXCOORD0;
    float4 color : TEXCOORD1;
};

#ifndef UI_FRAGMENT

struct Frame {
    float2 viewport;
    float2 origin;
    float scale;
    float pad0;
    float pad1;
    float pad2;
};

[[vk::binding(0, 1)]]
ConstantBuffer<Frame> frame : register(b0, space1);

struct InstanceIn {
    float2 corner : TEXCOORD0;
    float4 dst : TEXCOORD1;
    float4 src : TEXCOORD2;
    float4 color : TEXCOORD3;
};

struct MeshIn {
    float2 position : TEXCOORD0;
    float2 uv : TEXCOORD1;
    float4 color : TEXCOORD2;
};

float2 clip(float2 pixel) {
    return float2(pixel.x / frame.viewport.x * 2.0 - 1.0, 1.0 - pixel.y / frame.viewport.y * 2.0);
}

[shader("vertex")]
Fragment vertexMain(InstanceIn input) {
    Fragment result;
    float2 pixel = input.dst.xy + input.corner * input.dst.zw;
    result.position = float4(clip(pixel), 0.0, 1.0);
    result.uv = input.src.xy + input.corner * input.src.zw;
    result.color = input.color;
    return result;
}

[shader("vertex")]
Fragment vertexMesh(MeshIn input) {
    Fragment result;
    result.position = float4(clip((input.position + frame.origin) * frame.scale), 0.0, 1.0);
    result.uv = input.uv;
    result.color = input.color;
    return result;
}

#endif

[shader("fragment")]
float4 fragmentMain(Fragment input) : SV_Target0 {
    return image.Sample(input.uv) * input.color;
}
