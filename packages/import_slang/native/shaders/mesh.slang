struct ObjectLight {
    float4 pos;
    float4 color;
    float4 dir;
    float4 cone;
};

struct FrameCB {
    column_major float4x4 mvp;
    column_major float4x4 nrm;
    float alphaRef;
    float pad0;
    float pad1;
    float pad2;
    float4 ambient;
    float4 lightDir;
    float4 lightColor;
    float4 baseColor;
    column_major float4x4 world;
    ObjectLight lights[4];
};

#if defined(SKINNED)
struct PalCB {
    float4 m[512];
};
#endif

// SDL binds uniform slot 0 in set/space 1 for vertices and 3 for fragments.
// Keep both bindings explicit so Slang does not have to infer Vulkan slots from D3D registers.
#if defined(MESH_FRAGMENT)
[[vk::binding(0, 3)]]
ConstantBuffer<FrameCB> gFrame : register(b0, space3);
#else
[[vk::binding(0, 1)]]
ConstantBuffer<FrameCB> gFrame : register(b0, space1);
#endif

#if defined(SKINNED)
[[vk::binding(1, 1)]]
ConstantBuffer<PalCB> gPal : register(b1, space1);
#endif

// Slang splits Sampler2D into matching texture and sampler registers for HLSL.
// Without vk::binding the combined sampler lands in set 0, but SDL expects set 2.
[[vk::binding(0, 2)]]
Sampler2D gTex : register(t0, space2) : register(s0, space2);

#if defined(LAYERED)
struct LayerCB {
    float4 tintScale[4];
};
[[vk::binding(1, 3)]]
ConstantBuffer<LayerCB> layers : register(b1, space3);
[[vk::binding(1, 2)]]
Sampler2D layer0 : register(t1, space2) : register(s1, space2);
[[vk::binding(2, 2)]]
Sampler2D layer1 : register(t2, space2) : register(s2, space2);
[[vk::binding(3, 2)]]
Sampler2D layer2 : register(t3, space2) : register(s3, space2);
[[vk::binding(4, 2)]]
Sampler2D layer3 : register(t4, space2) : register(s4, space2);
#endif

#if defined(INSTANCED)
struct InstanceData {
    column_major float4x4 world;
    column_major float4x4 nrm;
    ObjectLight lights[4];
};
// SDL places fragment storage buffers after sampled textures, so gTex takes slot 0.
#if defined(MESH_FRAGMENT)
[[vk::binding(1, 2)]]
StructuredBuffer<InstanceData> gInstances : register(t1, space2);
#else
[[vk::binding(0, 0)]]
StructuredBuffer<InstanceData> gInstances : register(INSTANCE_BUFFER, space0);
#endif
#endif

struct VsIn {
    float3 pos : TEXCOORD0;
#if defined(INSTANCED)
    uint instance : SV_InstanceID;
#endif
#if defined(VERTEX_NORMALS)
    float3 nrm : TEXCOORD1;
#endif
#if defined(VERTEX_UVS)
    float2 uv : TEXCOORD2;
#endif
#if defined(SKINNED)
    float4 w : TEXCOORD3;
    uint4 bones : TEXCOORD4;
#elif defined(VERTEX_COLORS)
    float3 col : TEXCOORD3;
#endif
};

struct VsOut {
    float4 clip : SV_Position;
    float2 uv : TEXCOORD0;
    float3 nrm : TEXCOORD1;
    float3 col : TEXCOORD2;
    float alphaRef : TEXCOORD3;
    float3 wpos : TEXCOORD5;
#if defined(INSTANCED)
    nointerpolation uint instance : TEXCOORD6;
#endif
#if !defined(SKINNED)
    float opacity : TEXCOORD4;
#endif
};

[shader("vertex")]
VsOut vertexMain(VsIn vi) {
    VsOut o;
#if defined(SKINNED)
    float3 x = 0;
    float3 y = 0;
    float3 z = 0;
    float3 translation = 0;
    // Expand fixed loops in Slang before FXC compiles the Shader Model 5.1 variant.
    [ForceUnroll]
    for (int k = 0; k < 4; k++) {
        uint offset = vi.bones[k] * 4;
        float weight = vi.w[k];
        x += weight * gPal.m[offset].xyz;
        y += weight * gPal.m[offset + 1].xyz;
        z += weight * gPal.m[offset + 2].xyz;
        translation += weight * gPal.m[offset + 3].xyz;
    }
    float3 p = vi.pos.x * x + vi.pos.y * y + vi.pos.z * z + translation;
    float3 cx = cross(y, z);
    float det = dot(x, cx);
    // The cofactor transform gives the inverse-transpose direction without dividing by a small determinant.
    float3 n = (vi.nrm.x * cx + vi.nrm.y * cross(z, x) + vi.nrm.z * cross(x, y)) * (det < 0.0 ? -1.0 : 1.0);
    if (dot(n, n) < 1e-20)
        n = vi.nrm;
    o.clip = mul(gFrame.mvp, float4(p, 1.0));
    o.uv = vi.uv;
    o.nrm = mul(gFrame.nrm, float4(n, 0.0)).xyz;
    o.col = float3(gFrame.pad0, gFrame.pad1, gFrame.pad2);
    o.alphaRef = gFrame.alphaRef;
    o.wpos = mul(gFrame.world, float4(p, 1.0)).xyz;
#else
#if defined(INSTANCED)
    o.instance = asuint(gFrame.pad1) + vi.instance;
    float4 worldPos = mul(gInstances[o.instance].world, float4(vi.pos, 1.0));
    o.clip = mul(gFrame.mvp, worldPos);
    o.nrm = mul(gInstances[o.instance].nrm, float4(vi.nrm, 0.0)).xyz;
    o.wpos = worldPos.xyz;
#else
    o.clip = mul(gFrame.mvp, float4(vi.pos, 1.0));
    o.nrm = mul(gFrame.nrm, float4(vi.nrm, 0.0)).xyz;
    o.wpos = mul(gFrame.world, float4(vi.pos, 1.0)).xyz;
#endif
    o.uv = vi.uv;
    o.col = vi.col;
    o.alphaRef = gFrame.alphaRef;
    o.opacity = gFrame.pad0;
#endif
    return o;
}

[shader("fragment")]
float4 fragmentMain(VsOut i) : SV_Target0 {
    float3 shade = i.col;
    if (dot(i.nrm, i.nrm) > 0.0001) {
        float3 N = normalize(i.nrm);
        float3 L = normalize(-gFrame.lightDir.xyz);
        float3 acc = gFrame.ambient.xyz + gFrame.lightColor.xyz * saturate(dot(N, L));
        // FXC fails to unroll the generated light loop with continue (X3511).
        [ForceUnroll]
        for (int li = 0; li < 4; li++) {
#if defined(INSTANCED)
            ObjectLight light = gInstances[i.instance].lights[li];
#else
            ObjectLight light = gFrame.lights[li];
#endif
            float typ = light.color.w;
            if (typ < 0.5)
                continue;
            float3 toL = light.pos.xyz - i.wpos;
            float dist = length(toL);
            float range = max(light.pos.w, 0.0001);
            float nd = dist / range;
            float att = pow(max(1.0 - nd * nd * nd * nd, 0.0), 2.0);
            float3 ldir = toL / max(dist, 0.0001);
            float spot = 1.0;
            if (typ > 1.5) {
                float cd = dot(light.dir.xyz, -ldir);
                float ci = light.cone.x;
                float co = light.cone.y;
                spot = saturate((cd - co) / max(ci - co, 0.0001));
                spot *= spot;
            }
            acc += light.color.xyz * att * spot * saturate(dot(N, ldir));
        }
        shade = acc * i.col;
    }
#if defined(LAYERED)
    float4 weights = gTex.Sample(i.uv);
    float2 p = i.wpos.xz;
    float3 ground = layer0.Sample(p * layers.tintScale[0].w).rgb * layers.tintScale[0].rgb * weights.x
                  + layer1.Sample(p * layers.tintScale[1].w).rgb * layers.tintScale[1].rgb * weights.y
                  + layer2.Sample(p * layers.tintScale[2].w).rgb * layers.tintScale[2].rgb * weights.z
                  + layer3.Sample(p * layers.tintScale[3].w).rgb * layers.tintScale[3].rgb * weights.w;
    return float4(saturate(ground * shade), 1.0);
#elif defined(RIVER)
    // U spans the channel, V follows the current in metres. Two flow speeds
    // break up the repeating ripples as the stream winds around bends.
    float time = gFrame.pad2;
    float2 st = i.uv * float2(3.0, 0.16);
    float2 ripple = gTex.Sample(st - float2(0.013, 0.23) * time).rg - 0.5;
    float2 detail = gTex.Sample(st * float2(2.7, 3.1) + ripple * 0.24 + float2(0.025, -0.49) * time).rg - 0.5;
    float2 waves = ripple + 0.48 * detail;
    float bank = smoothstep(0.46, 0.84, abs(i.uv.x * 2.0 - 1.0) + waves.x * 0.16);
    float crest = smoothstep(0.12, 0.41, waves.x + waves.y * 0.6);
    float3 deep = gFrame.baseColor.rgb;
    float3 water = lerp(deep, float3(0.27, 0.47, 0.41), bank);
    water += float3(0.14, 0.24, 0.30) * (0.4 + waves.y) + crest * (0.19 + bank * 0.42);
    return float4(saturate(water * (0.75 + shade * 0.25)), i.opacity * (1.0 - 0.34 * bank));
#else
    float4 c = gTex.Sample(i.uv);
    c.rgb *= gFrame.baseColor.xyz;
    if (c.a < i.alphaRef)
        discard;
#if defined(SKINNED)
    return float4(saturate(c.rgb * shade), c.a * gFrame.baseColor.w);
#else
    return float4(saturate(c.rgb * shade), c.a * i.opacity);
#endif
#endif
}
