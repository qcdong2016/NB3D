find_path(TINYGLTF_INCLUDE_DIR NAMES tiny_gltf.h REQUIRED)

target_sources(engine PRIVATE native/GltfImport.cpp)
target_include_directories(engine PRIVATE native)
target_include_directories(engine SYSTEM PRIVATE "${TINYGLTF_INCLUDE_DIR}" "${STB_INCLUDE_DIR}")
