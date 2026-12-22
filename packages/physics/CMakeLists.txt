find_package(Jolt CONFIG REQUIRED)

target_sources(engine PRIVATE native/Physics.cpp native/SurfaceCollider.cpp)
target_include_directories(engine PRIVATE native)
target_link_libraries(engine PRIVATE Jolt::Jolt)
