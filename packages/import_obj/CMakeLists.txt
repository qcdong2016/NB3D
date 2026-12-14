find_package(tinyobjloader CONFIG REQUIRED)

target_sources(engine PRIVATE native/ObjMesh.cpp)
target_include_directories(engine PRIVATE native)
target_link_libraries(engine PRIVATE tinyobjloader::tinyobjloader)
