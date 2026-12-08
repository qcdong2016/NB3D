#pragma once
#include <cstring>
#include <cglm/cglm.h>
#include <cglm/clipspace/persp_lh_zo.h>
#include <cglm/clipspace/view_lh_zo.h>
#include <cstdint>

#include <filesystem>
#include "math_types.generated.h"
namespace fs = std::filesystem;

VibeClass({ Value: true })
struct Vector2 {
    union {
        struct {
            float x, y;
        };
        vec2 v;
    };
    Vector2() = default;
    Vector2(float ax, float ay) : x(ax), y(ay) {}
    GENERATED_BODY()
    VibeProperty({ Name: "x", Type: "float", GetCall: "self->x", SetCall: "self->x = (float)a0" });
    VibeProperty({ Name: "y", Type: "float", GetCall: "self->y", SetCall: "self->y = (float)a0" });
};

VibeClass({ Value: true })
struct Vector3 {
    union {
        struct {
            float x, y, z;
        };
        vec3 v;
    };
    Vector3() = default;
    Vector3(float ax, float ay, float az) : x(ax), y(ay), z(az) {}
    GENERATED_BODY()
    VibeProperty({ Name: "x", Type: "float", GetCall: "self->x", SetCall: "self->x = (float)a0" });
    VibeProperty({ Name: "y", Type: "float", GetCall: "self->y", SetCall: "self->y = (float)a0" });
    VibeProperty({ Name: "z", Type: "float", GetCall: "self->z", SetCall: "self->z = (float)a0" });
};

VibeClass({ Value: true })
struct Vector4 {
    union {
        struct {
            float x, y, z, w;
        };
        float v[4];
    };
    Vector4() = default;
    Vector4(float ax, float ay, float az, float aw) : x(ax), y(ay), z(az), w(aw) {}
    Vector4(const Vector3& a, float aw) {
        memcpy(v, a.v, sizeof(float) * 3);
        w = aw;
    }
    GENERATED_BODY()
    VibeProperty({ Name: "x", Type: "float", GetCall: "self->x", SetCall: "self->x = (float)a0" });
    VibeProperty({ Name: "y", Type: "float", GetCall: "self->y", SetCall: "self->y = (float)a0" });
    VibeProperty({ Name: "z", Type: "float", GetCall: "self->z", SetCall: "self->z = (float)a0" });
    VibeProperty({ Name: "w", Type: "float", GetCall: "self->w", SetCall: "self->w = (float)a0" });
};

VibeClass({ Value: true })
struct Color {
    union {
        struct {
            float r, g, b, a;
        };
        float v[4];
    };
    Color() = default;
    Color(float ar, float ag, float ab, float aa = 1.f) : r(ar), g(ag), b(ab), a(aa) {}
    explicit Color(const Vector4& c) : r(c.x), g(c.y), b(c.z), a(c.w) {}
    explicit Color(const Vector3& c, float aa = 1.f) : r(c.x), g(c.y), b(c.z), a(aa) {}

    static Color bytes(std::uint8_t ar, std::uint8_t ag, std::uint8_t ab, std::uint8_t aa = 255) {
        return Color(ar * (1.f / 255.f), ag * (1.f / 255.f), ab * (1.f / 255.f), aa * (1.f / 255.f));
    }
    static Color rgb(std::uint32_t c) {
        return bytes((c >> 16) & 255, (c >> 8) & 255, c & 255);
    }
    static Color rgba(std::uint32_t c) {
        return bytes((c >> 24) & 255, (c >> 16) & 255, (c >> 8) & 255, c & 255);
    }

    std::uint8_t byteR() const { return toByte(r); }
    std::uint8_t byteG() const { return toByte(g); }
    std::uint8_t byteB() const { return toByte(b); }
    std::uint8_t byteA() const { return toByte(a); }
    std::uint32_t toRgb() const {
        return (std::uint32_t)byteR() << 16 | (std::uint32_t)byteG() << 8 | byteB();
    }
    std::uint32_t toRgba() const {
        return (std::uint32_t)byteR() << 24 | (std::uint32_t)byteG() << 16 | (std::uint32_t)byteB() << 8 | byteA();
    }
    Vector3 toVector3() const { return Vector3(r, g, b); }
    Vector4 toVector4() const { return Vector4(r, g, b, a); }
    explicit operator Vector4() const { return toVector4(); }
    GENERATED_BODY()
    VibeProperty({ Name: "r", Type: "float", GetCall: "self->r", SetCall: "self->r = (float)a0" });
    VibeProperty({ Name: "g", Type: "float", GetCall: "self->g", SetCall: "self->g = (float)a0" });
    VibeProperty({ Name: "b", Type: "float", GetCall: "self->b", SetCall: "self->b = (float)a0" });
    VibeProperty({ Name: "a", Type: "float", GetCall: "self->a", SetCall: "self->a = (float)a0", Default: "1" });

private:
    static std::uint8_t toByte(float c) {
        if (c <= 0.f) return 0;
        if (c >= 1.f) return 255;
        return (std::uint8_t)(c * 255.f + 0.5f);
    }
};

struct Quat {
    union {
        struct {
            float x, y, z, w;
        };
        versor v;
    };
};

struct u16v4 {
    std::uint16_t x, y, z, w;
};

VibeClass({ Value: true })
struct Matrix {
    union {
        struct {
            float _11, _12, _13, _14;
            float _21, _22, _23, _24;
            float _31, _32, _33, _34;
            float _41, _42, _43, _44;
        };
        mat4 v;
    };
    Matrix(float a11, float a12, float a13, float a14, float a21, float a22, float a23, float a24, float a31, float a32, float a33, float a34, float a41, float a42, float a43, float a44)
        : _11(a11), _12(a12), _13(a13), _14(a14), _21(a21), _22(a22), _23(a23), _24(a24), _31(a31), _32(a32), _33(a33), _34(a34), _41(a41), _42(a42), _43(a43), _44(a44) {}
    GENERATED_BODY()
    VibeProperty({ Name: "_11", Type: "float", GetCall: "self->_11", SetCall: "self->_11 = (float)a0", Default: "1" });
    VibeProperty({ Name: "_12", Type: "float", GetCall: "self->_12", SetCall: "self->_12 = (float)a0" });
    VibeProperty({ Name: "_13", Type: "float", GetCall: "self->_13", SetCall: "self->_13 = (float)a0" });
    VibeProperty({ Name: "_14", Type: "float", GetCall: "self->_14", SetCall: "self->_14 = (float)a0" });
    VibeProperty({ Name: "_21", Type: "float", GetCall: "self->_21", SetCall: "self->_21 = (float)a0" });
    VibeProperty({ Name: "_22", Type: "float", GetCall: "self->_22", SetCall: "self->_22 = (float)a0", Default: "1" });
    VibeProperty({ Name: "_23", Type: "float", GetCall: "self->_23", SetCall: "self->_23 = (float)a0" });
    VibeProperty({ Name: "_24", Type: "float", GetCall: "self->_24", SetCall: "self->_24 = (float)a0" });
    VibeProperty({ Name: "_31", Type: "float", GetCall: "self->_31", SetCall: "self->_31 = (float)a0" });
    VibeProperty({ Name: "_32", Type: "float", GetCall: "self->_32", SetCall: "self->_32 = (float)a0" });
    VibeProperty({ Name: "_33", Type: "float", GetCall: "self->_33", SetCall: "self->_33 = (float)a0", Default: "1" });
    VibeProperty({ Name: "_34", Type: "float", GetCall: "self->_34", SetCall: "self->_34 = (float)a0" });
    VibeProperty({ Name: "_41", Type: "float", GetCall: "self->_41", SetCall: "self->_41 = (float)a0" });
    VibeProperty({ Name: "_42", Type: "float", GetCall: "self->_42", SetCall: "self->_42 = (float)a0" });
    VibeProperty({ Name: "_43", Type: "float", GetCall: "self->_43", SetCall: "self->_43 = (float)a0" });
    VibeProperty({ Name: "_44", Type: "float", GetCall: "self->_44", SetCall: "self->_44 = (float)a0", Default: "1" });

    Matrix() { glm_mat4_identity(v); }

    operator float*() { return &v[0][0]; }

    Matrix operator*(const Matrix& b) const {
        Matrix r;
        glm_mat4_mul((vec4*)v, (vec4*)b.v, r.v);
        return r;
    }

    VibeFunction()
    Matrix mul(const Matrix& b) const;

    VibeFunction()
    Vector3 transformPoint(const Vector3& point) const {
        vec3 result;
        glm_mat4_mulv3((vec4*)v, (float*)point.v, 1.f, result);
        return Vector3(result[0], result[1], result[2]);
    }

    VibeFunction()
    static Matrix identity();

    VibeFunction()
    static Matrix perspective(float fovy, float aspect, float near, float far);

    VibeFunction()
    static Matrix lookAt(const Vector3& eye, const Vector3& at, const Vector3& up);

    VibeFunction()
    static Matrix rotateX(float angle);

    VibeFunction()
    static Matrix rotateY(float angle);

    VibeFunction()
    static Matrix rotateZ(float angle);

    static Matrix rotate(const Quat& quat) {
        Matrix m;
        glm_quat_mat4((float*)quat.v, m.v);
        return m;
    }

    VibeFunction()
    static Matrix scale(const Vector3& s);

    VibeFunction()
    static Matrix translate(const Vector3& trans);

    VibeFunction()
    Matrix inverse() const;
};

inline Matrix Matrix::mul(const Matrix& b) const
{
	return *this * b;
}

inline Matrix Matrix::identity()
{
	Matrix m;
	glm_mat4_identity(m.v);
	return m;
}

inline Matrix Matrix::perspective(float fovy, float aspect, float near, float far)
{
	Matrix m;
	glm_perspective_lh_zo(fovy, aspect, near, far, m.v);
	return m;
}

inline Matrix Matrix::lookAt(const Vector3& eye, const Vector3& at, const Vector3& up)
{
	Matrix m;
	glm_lookat_lh_zo((float*)eye.v, (float*)at.v, (float*)up.v, m.v);
	return m;
}

inline Matrix Matrix::rotateX(float angle)
{
	Matrix id, m;
	glm_rotate_x(id.v, angle, m.v);
	return m;
}

inline Matrix Matrix::rotateY(float angle)
{
	Matrix id, m;
	glm_rotate_y(id.v, angle, m.v);
	return m;
}

inline Matrix Matrix::rotateZ(float angle)
{
	Matrix id, m;
	glm_rotate_z(id.v, angle, m.v);
	return m;
}

inline Matrix Matrix::scale(const Vector3& s)
{
	Matrix m;
	glm_scale_make(m.v, (float*)s.v);
	return m;
}

inline Matrix Matrix::translate(const Vector3& trans)
{
	Matrix m;
	glm_translate_make(m.v, (float*)trans.v);
	return m;
}

inline Matrix Matrix::inverse() const
{
	Matrix m;
	glm_mat4_inv((vec4*)v, m.v);
	return m;
}

VibeClass({ Value: true })
struct AABB {
    vec3 v[2];

    AABB() { glm_aabb_invalidate(v); }

    GENERATED_BODY()

    static AABB from(const Vector3& mn, const Vector3& mx) {
        AABB a;
        glm_vec3_copy((float*)mn.v, a.v[0]);
        glm_vec3_copy((float*)mx.v, a.v[1]);
        return a;
    }

    VibeFunction()
    bool valid() const;

    void include(const Vector3& p) {
        glm_vec3_minv(v[0], (float*)p.v, v[0]);
        glm_vec3_maxv(v[1], (float*)p.v, v[1]);
    }

    VibeFunction()
    AABB transform(const Matrix& m) const;

    VibeFunction()
    Vector3 min() const;

    VibeFunction()
    Vector3 max() const;

    Vector3 center() const {
        vec3 c, s[2];
        glm_vec3_copy((float*)v[0], s[0]);
        glm_vec3_copy((float*)v[1], s[1]);
        glm_aabb_center(s, c);
        return Vector3(c[0], c[1], c[2]);
    }

    float radius() const {
        vec3 s[2];
        glm_vec3_copy((float*)v[0], s[0]);
        glm_vec3_copy((float*)v[1], s[1]);
        return glm_aabb_radius(s);
    }

    float reach() const {
        float r = 0.f;
        for (int i = 0; i < 8; ++i) {
            vec3 p = {
                (i & 1) ? v[1][0] : v[0][0],
                (i & 2) ? v[1][1] : v[0][1],
                (i & 4) ? v[1][2] : v[0][2],
            };
            float d = glm_vec3_norm(p);
            if (d > r)
                r = d;
        }
        return r;
    }

    void padThin(float minSpan, float pad) {
        for (int i = 0; i < 3; ++i) {
            if (v[1][i] - v[0][i] < minSpan) {
                v[0][i] -= pad;
                v[1][i] += pad;
            }
        }
    }

    bool ray(const Vector3& origin, const Vector3& dir, float& t) const {
        float tmin = 0.f, tmax = 1e30f;
        for (int i = 0; i < 3; ++i) {
            float o = ((const float*)origin.v)[i];
            float d = ((const float*)dir.v)[i];
            float a = v[0][i], b = v[1][i];
            if (d > -1e-8f && d < 1e-8f) {
                if (o < a || o > b)
                    return false;
                continue;
            }
            float inv = 1.f / d;
            float t0 = (a - o) * inv, t1 = (b - o) * inv;
            if (t0 > t1) {
                float s = t0;
                t0 = t1;
                t1 = s;
            }
            if (t0 > tmin)
                tmin = t0;
            if (t1 < tmax)
                tmax = t1;
            if (tmin > tmax)
                return false;
        }
        if (tmin < 0.f)
            tmin = 0.f;
    t = tmin;
    return tmax >= tmin;
}
};

inline bool AABB::valid() const
{
	vec3 s[2];
	glm_vec3_copy((float*)v[0], s[0]);
	glm_vec3_copy((float*)v[1], s[1]);
	return glm_aabb_isvalid(s);
}

inline AABB AABB::transform(const Matrix& m) const
{
	AABB o;
	vec3 s[2];
	glm_vec3_copy((float*)v[0], s[0]);
	glm_vec3_copy((float*)v[1], s[1]);
	glm_aabb_transform(s, (vec4*)m.v, o.v);
	return o;
}

inline Vector3 AABB::min() const
{
	return Vector3(v[0][0], v[0][1], v[0][2]);
}

inline Vector3 AABB::max() const
{
	return Vector3(v[1][0], v[1][1], v[1][2]);
}
