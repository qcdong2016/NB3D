// @pass ShadowClear
#include "fullscreen.slangh"

[shader("fragment")]
float4 fragmentMain(Vertex i) : SV_Target0 {
    return float4(1);
}
