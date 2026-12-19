cbuffer Settings : register(b0, space2)
{
    uint2 srcSize;
    uint2 dstSize;
    uint srgb;
    uint kaiser;
    uint border;
    uint padding;
};

#ifdef METAL_BUFFERS
StructuredBuffer<uint> source : register(t1);
RWStructuredBuffer<uint> target : register(u2);
#else
StructuredBuffer<uint> source : register(t0, space0);
RWStructuredBuffer<uint> target : register(u0, space1);
#endif

float linearize(float x)
{
    return x <= 0.04045 ? x / 12.92 : pow((x + 0.055) / 1.055, 2.4);
}

float encode(float x)
{
    return x <= 0.0031308 ? 12.92 * x : 1.055 * pow(x, 1.0 / 2.4) - 0.055;
}

// Kaiser-windowed sinc, radius 2, beta 4. Approximate I0 via its power series.
float kernel(float x)
{
    if (abs(x) >= 2.0) return 0;
    if (abs(x) < 0.0001) return 1;
    float t = 4.0 - x*x;
    float window = 1 + t*(1 + t*(0.25 + t*(1.0/36 + t*(1.0/576 + t*(1.0/14400 + t/518400)))));
    float a = 3.14159265 * x;
    return (sin(a) / a) * window / 11.30192;
}

float weight(int i, float center, float scale)
{
    float d = float(i) + 0.5 - center;
    if (kaiser != 0) return kernel(d / scale);
    return saturate((scale + 1) * 0.5 - abs(d));
}

[shader("compute")]
[numthreads(8, 8, 1)]
void mipmapMain(uint3 tid : SV_DispatchThreadID)
{
    uint2 p = tid.xy;
    if (any(p >= dstSize)) return;
    float2 scale = float2(srcSize) / float2(dstSize);
    float2 center = (float2(p) + 0.5) * scale;
    float2 radius = scale * (kaiser != 0 ? 2.0 : 0.5);
    int2 lo = int2(floor(center - radius));
    int2 hi = int2(ceil(center + radius));
    bool2 edge = (border != 0) & (dstSize > 1) & ((p == 0) | (p + 1 == dstSize));
    int2 outer = int2(min(p, 1u) * (srcSize - 1));
    if (edge.x) { lo.x = outer.x; hi.x = lo.x + 1; }
    if (edge.y) { lo.y = outer.y; hi.y = lo.y + 1; }

    float4 sum = 0;
    float total = 0;
    for (int y = lo.y; y < hi.y; ++y)
    {
        float wy = weight(y, center.y, scale.y);
        for (int x = lo.x; x < hi.x; ++x)
        {
            int2 q = clamp(int2(x,y), int2(0), int2(srcSize)-1);
            uint bits = source[q.y * srcSize.x + q.x];
            float4 v = float4((bits >> uint4(0,8,16,24)) & 255u) / 255.0;
            if (srgb != 0) v.rgb = float3(linearize(v.r), linearize(v.g), linearize(v.b));
            float w = wy * weight(x, center.x, scale.x);
            sum += v * w;
            total += w;
        }
    }
    float4 result = saturate(sum / total);
    if (srgb != 0) result.rgb = float3(encode(result.r), encode(result.g), encode(result.b));
    uint4 c = uint4(result * 255.0 + 0.5);
    target[p.y * dstSize.x + p.x] = c.x | (c.y << 8) | (c.z << 16) | (c.w << 24);
}
