// Keep all storage records and uniform rows 16-byte aligned across Metal and Vulkan.
struct Particle {
    float4 positionAge;
    float4 velocityLife;
    float4 motionSize;
    float4 initial;
    float4 rotationTintFrameRow;
};
struct Instance {
    float4 center, right, up, color, frames;
};
cbuffer Settings : register(b0, space2) {
    column_major float4x4 world;
    column_major float4x4 view;
    uint4 job;       // operation, active span, padded span, previously initialized slots
    uint4 sortPass;  // sequence length, compare distance, additive, enabled velocity
    uint4 births;    // total, distributed, random seed, integrate
    float4 originPhase, travel;
    float4 low, high, modes;
    uint4 warmup; // first record, record count, total births, elapsed ticks
    float4 emitter;   // shape, radius, inner radius, cone angle
    float4 offsetSpace, boxMode;
    float4 gravityDrag, forceLimit, velocitySpin;
    float4 initialLow, initialHigh, startColor, endColor, randomTint, materialColor;
    float4 render;    // facing, stretch, softness, color enabled
    float4 sheet;     // columns, rows, fixed row, random row
    float4 animation; // fps, cycles, random start, interpolate
};

#ifdef METAL_BUFFERS
StructuredBuffer<float4> tracks : register(t1);
RWStructuredBuffer<Particle> pool : register(u2);
RWStructuredBuffer<uint2> scratch : register(u3);
RWStructuredBuffer<uint> indirect : register(u4);
RWStructuredBuffer<Instance> instances : register(u5);
#else
StructuredBuffer<float4> tracks : register(t0, space0);
RWStructuredBuffer<Particle> pool : register(u0, space1);
RWStructuredBuffer<uint2> scratch : register(u1, space1);
RWStructuredBuffer<uint> indirect : register(u2, space1);
RWStructuredBuffer<Instance> instances : register(u3, space1);
#endif

static const float dt = 1.0 / 60.0;
static const uint blockSize = 128;

// Each track starts with (first row, key count). Two rows per key plus
// one extra for scalar Bezier handles. Search for the last key at or before t.
uint segment(uint track, float t, uint stride, out float x) {
    uint2 span = uint2(tracks[track].xy);
    x = 0;
    if (span.y == 0) return 0;
    uint lo = 0, hi = span.y;
    while (lo + 1 < hi) {
        uint mid = (lo + hi) >> 1;
        if (tracks[span.x + mid * stride].x <= t) lo = mid;
        else hi = mid;
    }
    uint i = span.x + lo * stride;
    float2 key = tracks[i].xy;
    if (lo + 1 < span.y && key.y != 2 && t > key.x)
        x = saturate((t - key.x) / (tracks[i + stride].x - key.x));
    return i;
}

float cubic(float4 p, float t) {
    float u = 1 - t;
    return dot(p, float4(u*u*u, 3*u*u*t, 3*u*t*t, t*t*t));
}

float curve(uint track, float t, float fallback = 1) {
    float x;
    uint i = segment(track, t, 3, x);
    if (!i) return fallback;
    float a = tracks[i+1].x;
    if (x == 0) return a;
    float b = tracks[i+4].x;
    if (tracks[i].y != 1) return lerp(a, b, x);
    float4 h = tracks[i+2];
    float lo = 0, hi = 1;
    for (int j = 0; j < 16; ++j) {
        float mid = (lo + hi) * 0.5;
        if (cubic(float4(0, h.x, h.z, 1), mid) < x) lo = mid;
        else hi = mid;
    }
    return cubic(float4(a, a+h.y, b+h.w, b), (lo+hi)*0.5);
}

float4 gradient(uint track, float t, float4 fallback) {
    float x;
    uint i = segment(track, t, 2, x);
    float4 c = fallback;
    if (i) {
        c = tracks[i+1];
        if (x > 0) c = lerp(c, tracks[i+3], x);
    }
    c.a = curve(track+1, t, c.a);
    return c;
}

float random01(inout uint state) {
    state = state * 747796405u + 2891336453u;
    uint word = ((state >> ((state >> 28u) + 4u)) ^ state) * 277803737u;
    return float(((word >> 22u) ^ word) >> 8u) / 16777216.0;
}

float3 rotateWorld(float3 p) { return mul(world, float4(p, 0)).xyz; }

float initialValue(uint channel, float phase, float r) {
    float mode = modes[channel];
    if (mode == 0) return low[channel];
    if (mode == 1 || mode == 2) {
        uint track = 12 + channel*2;
        float a = curve(track,phase,low[channel]);
        if (mode == 1) return a;
        return lerp(a,curve(track+1,phase,low[channel]),r);
    }
    return low[channel] + (2*r-1)*high[channel];
}

Particle spawn(uint index, uint4 request, float4 origin, float3 delta) {
    uint seed = request.z + index;
    float theta = random01(seed) * 6.283185307;
    float3 radial = float3(cos(theta), 0, sin(theta));
    float3 p = 0, axis = float3(0,1,0);
    uint shape = uint(emitter.x);
    float inner = emitter.z;
    if (shape == 2 || shape == 3) {
        float y = random01(seed);
        if (shape == 2) y = y*2 - 1;
        axis = radial * sqrt(max(0.0, 1-y*y));
        axis.y = y;
        p = axis * emitter.y * pow(lerp(inner*inner*inner, 1.0, random01(seed)), 1.0/3.0);
    } else if (shape == 4) {
        p.x = random01(seed);
        p.y = random01(seed);
        p.z = random01(seed);
        p = (p - 0.5) * boxMode.xyz;
    } else if (shape == 1 || shape == 5) {
        float r = sqrt(lerp(inner*inner, 1.0, random01(seed)));
        p = radial * emitter.y * r;
        float tilt = shape == 5 ? 1.570796327 : emitter.w * r;
        axis = radial * sin(tilt);
        axis.y = cos(tilt);
    }
    p += offsetSpace.xyz;
    if (offsetSpace.w != 0) {
        p = rotateWorld(p) + origin.xyz;
        if (index < request.y) p += delta * ((index+1.0)/float(request.y) - 1.0);
        axis = rotateWorld(axis);
    }
    float4 r;
    r.x = random01(seed);
    r.y = random01(seed);
    r.z = random01(seed);
    r.w = random01(seed);
    float4 values;
    for (uint channel = 0; channel < 4; ++channel)
        values[channel] = initialValue(channel,origin.w,r[channel]);
    float f = random01(seed);
    uint mode = uint(boxMode.w);
    float4 tint = initialLow;
    if (mode == 2) tint = lerp(initialLow, initialHigh, f);
    else if (mode != 0) {
        tint = gradient(8, mode == 4 ? f : origin.w, initialLow);
        if (mode == 3) tint = lerp(tint, gradient(10, origin.w, initialHigh), f);
    }
    Particle result;
    result.positionAge = float4(p, 0);
    result.velocityLife = float4(axis * values.y, max(dt, values.x));
    result.motionSize = float4(result.velocityLife.xyz, max(0.0, values.z));
    result.initial = tint;
    result.rotationTintFrameRow.x = radians(values.w);
    result.rotationTintFrameRow.y = random01(seed);
    result.rotationTintFrameRow.z = random01(seed);
    result.rotationTintFrameRow.w = random01(seed);
    return result;
}

void integrate(inout Particle p) {
    p.positionAge.w += dt;
    float t = p.positionAge.w / p.velocityLife.w;
    if (t >= 1) { p.velocityLife.w = 0; return; }
    float3 accel = gravityDrag.xyz * curve(0,t) + forceLimit.xyz * curve(1,t);
    p.velocityLife.xyz = (p.velocityLife.xyz + accel*dt) * gravityDrag.w;
    float3 motion = p.velocityLife.xyz;
    if (sortPass.w) motion = (motion + velocitySpin.xyz) * curve(2,t);
    float speed = length(motion);
    if (forceLimit.w > 0 && speed > forceLimit.w) motion *= forceLimit.w/speed;
    p.motionSize.xyz = motion;
    p.positionAge.xyz += motion*dt;
    p.rotationTintFrameRow.x += velocitySpin.w * curve(3,t) * dt;
}

float3 centerOf(Particle p) {
    return offsetSpace.w != 0 ? p.positionAge.xyz : mul(world, float4(p.positionAge.xyz,1)).xyz;
}

Instance billboard(Particle p) {
    float t = p.positionAge.w / p.velocityLife.w;
    float3 center = centerOf(p);
    float3 right = render.x == 2 ? float3(1,0,0) : view[0].xyz;
    float3 up = render.x == 2 ? float3(0,0,1) : view[1].xyz;
    float rotation = p.rotationTintFrameRow.x;
    float size = p.motionSize.w * curve(4,t);
    float height = size;
    if (render.x == 1) {
        float3 motion = offsetSpace.w != 0 ? p.motionSize.xyz : rotateWorld(p.motionSize.xyz);
        float2 v = mul(view, float4(motion,0)).xy;
        if (length(v) > 0.0001) rotation -= atan2(v.x,v.y);
        height += length(v)*render.y;
    }
    float c = cos(rotation), s = sin(rotation);
    float4 color = p.initial * materialColor;
    if (render.w != 0) {
        float4 tint = lerp(float4(1), randomTint, p.rotationTintFrameRow.y);
        if (tracks[7].y > 0) tint.a = 1;
        color *= gradient(6,t,lerp(startColor,endColor,t)) * tint;
        color.a *= curve(5,t);
    }
    uint cols = uint(sheet.x), rows = uint(sheet.y);
    uint frames = sheet.w != 0 || sheet.z >= 0 ? cols : cols*rows;
    float time = animation.x > 0 ? animation.x*p.positionAge.w : t*frames*animation.y;
    float frame = fmod(max(0.0,time) + animation.z*floor(p.rotationTintFrameRow.z*frames), float(frames));
    uint base = (sheet.w != 0 ? uint(p.rotationTintFrameRow.w*rows) : uint(clamp(sheet.z,0.0,sheet.y-1))) * cols;
    uint a = base + uint(frame), b = base + (uint(frame)+1)%frames;
    Instance item;
    item.center = float4(center,1);
    item.right = float4((right*c + up*s)*size, frac(frame)*animation.w);
    item.up = float4((up*c - right*s)*height, render.z);
    item.color = color;
    item.frames = float4(a%cols,a/cols,b%cols,b/cols);
    return item;
}

// Assign free slots in index order. Each block first scans its own lanes,
// then a single block scans block totals. No CPU count or atomic race.
groupshared uint prefix[128];
uint scan(uint lane, uint value) {
    prefix[lane] = value;
    GroupMemoryBarrierWithGroupSync();
    for (uint step = 1; step < blockSize; step *= 2) {
        uint add = lane >= step ? prefix[max(lane,step)-step] : 0;
        GroupMemoryBarrierWithGroupSync();
        prefix[lane] += add;
        GroupMemoryBarrierWithGroupSync();
    }
    return prefix[lane];
}

// Empty pool with guaranteed headroom: each lane independently reconstructs
// the most recent birth for its slot and runs just its own remaining ticks.
Particle prewarm(uint id) {
    Particle p = (Particle)0;
    if (id >= warmup.z) return p;
    uint index = id + ((warmup.z-1-id) / job.y)*job.y;
    uint lo = 0, hi = warmup.y;
    while (lo+1 < hi) {
        uint mid = (lo+hi)/2;
        if (asuint(tracks[warmup.x+mid*3].x) <= index) lo = mid;
        else hi = mid;
    }
    uint i = warmup.x+lo*3;
    uint4 record = asuint(tracks[i]);
    p = spawn(index-record.x,record,tracks[i+1],tracks[i+2].xyz);
    for (uint k = record.w; k < warmup.w && p.velocityLife.w > 0; ++k) integrate(p);
    return p;
}

void updateSlots(uint id, uint lane, uint group) {
    uint free = 0;
    if (id < job.y) {
        Particle p = (Particle)0;
        if (warmup.y) p = prewarm(id);
        else if (id < job.w) p = pool[id];
        for (uint tick = 0; tick < births.w && p.velocityLife.w > 0; ++tick) integrate(p);
        pool[id] = p;
        free = p.velocityLife.w == 0 ? 1 : 0;
    }
    uint rank = scan(lane, free);
    if (id < job.y) scratch[id] = uint2(rank,free);
    if (lane == blockSize-1) scratch[job.z+group] = uint2(rank,0);
}

void allocateSlots(uint lane) {
    uint total = 0;
    uint groups = (job.y + blockSize-1)/blockSize;
    for (uint i = 0; i < groups; i += blockSize) {
        uint n = i+lane;
        uint count = n < groups ? scratch[job.z+n].x : 0;
        uint rank = scan(lane,count);
        if (n < groups) scratch[job.z+n] = uint2(total+rank-count,0);
        total += prefix[blockSize-1];
        GroupMemoryBarrierWithGroupSync();
    }
    if (!lane) {
        indirect[0] = 6;
        indirect[1] = job.y - total + min(births.x,total);
        indirect[2] = 0;
        indirect[3] = 0;
    }
}

// Bitonic merge of (depth, slot). Keep small strides in group memory.
groupshared uint2 keys[128];
bool before(uint2 a, uint2 b) {
    return asfloat(a.x) > asfloat(b.x) || (a.x == b.x && a.y < b.y);
}

void localMerge(uint id, uint lane, uint sequence) {
    for (uint distance = min(sequence/2,blockSize/2); distance; distance >>= 1) {
        uint peer = lane ^ distance;
        if (lane < peer) {
            uint2 a = keys[lane], b = keys[peer];
            if (before(b,a) == ((id & sequence) == 0)) {
                keys[lane] = b;
                keys[peer] = a;
            }
        }
        GroupMemoryBarrierWithGroupSync();
    }
}

[shader("compute")]
[numthreads(128,1,1)]
void particleMain(uint id : SV_DispatchThreadID, uint lane : SV_GroupIndex, uint group : SV_GroupID) {
    if (job.x == 0) updateSlots(id,lane,group);
    else if (job.x == 1) allocateSlots(lane);
    else if (job.x == 2) {
        if (id >= job.y) return;
        uint2 slot = scratch[id];
        uint rank = scratch[job.z+group].x + slot.x;
        if (slot.y && rank <= births.x) pool[id] = spawn(rank-1,births,originPhase,travel.xyz);
        scratch[id] = uint2(rank - min(births.x,rank),0);
    } else if (job.x == 3 || job.x == 5) {
        if (job.x == 3) {
            float depth = -3.4e38;
            if (id < job.y) {
                Particle p = pool[id];
                if (p.velocityLife.w > 0) depth = mul(view,float4(centerOf(p),1)).z;
            }
            keys[lane] = uint2(asuint(depth),id);
        } else keys[lane] = scratch[job.z+id];
        GroupMemoryBarrierWithGroupSync();
        if (job.x == 3) {
            for (uint seq = 2; seq <= blockSize; seq *= 2) localMerge(id,lane,seq);
        } else localMerge(id,lane,sortPass.x);
        scratch[job.z+id] = keys[lane];
    } else if (job.x == 4) {
        uint peer = id ^ sortPass.y;
        if (id < peer) {
            uint2 a = scratch[job.z+id], b = scratch[job.z+peer];
            if (before(b,a) == ((id & sortPass.x) == 0)) {
                scratch[job.z+id] = b;
                scratch[job.z+peer] = a;
            }
        }
    } else if (sortPass.z) {
        if (id >= job.y) return;
        if (pool[id].velocityLife.w > 0)
            instances[id-scratch[id].x] = billboard(pool[id]);
    } else if (id < indirect[1]) {
        instances[id] = billboard(pool[scratch[job.z+id].y]);
    }
}
