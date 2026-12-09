cmake_minimum_required(VERSION 3.25)
project(Vibe VERSION 0.1.0 LANGUAGES CXX)

find_package(SDL3 CONFIG REQUIRED)
find_package(SDL3_image CONFIG REQUIRED)
find_package(cglm CONFIG REQUIRED)
find_package(spdlog CONFIG REQUIRED)
find_package(Tracy CONFIG REQUIRED)
find_package(unofficial-node-api-headers CONFIG REQUIRED)
find_package(yoga CONFIG REQUIRED)
find_package(Freetype REQUIRED)
find_package(tinyobjloader CONFIG REQUIRED)
find_path(STB_INCLUDE_DIR NAMES stb_textedit.h REQUIRED)
find_program(BUN_EXECUTABLE bun HINTS "$ENV{HOME}/.bun/bin" REQUIRED)

set(VIBE_GENERATED "${CMAKE_CURRENT_BINARY_DIR}/generated")
set(VIBE_BIN "${CMAKE_CURRENT_BINARY_DIR}/bin")

file(GLOB_RECURSE VIBE_CODEGEN CONFIGURE_DEPENDS codegen/*.ts codegen/*.ejs)
file(GLOB_RECURSE VIBE_REFLECT_INPUTS CONFIGURE_DEPENDS
  engine/*.h engine/*.hpp engine/*.cpp engine/*.js engine/*.slang)
set(VIBE_GENERATED_HEADERS "${VIBE_GENERATED}/classes.binding.h")
foreach(source IN LISTS VIBE_REFLECT_INPUTS)
  if(NOT source MATCHES "\\.(h|hpp|cpp)$")
    continue()
  endif()
  file(READ "${source}" content)
  get_filename_component(stem "${source}" NAME_WE)
  if(content MATCHES "(^|
)(VibeClass|VibeStruct)[ 	]*\\(")
    list(APPEND VIBE_GENERATED_HEADERS "${VIBE_GENERATED}/${stem}.generated.h"
      "${VIBE_GENERATED}/${stem}.binding.h" "${VIBE_GENERATED}/${stem}.binding.cpp.h")
  endif()
  if(content MATCHES "(^|
)(VibeClass|VibeStruct|VibeEnum)[ 	]*\\(")
    list(APPEND VIBE_GENERATED_HEADERS "${VIBE_GENERATED}/${stem}.generated.cpp.h")
  endif()
  if(content MATCHES "(^|
)EMBED[ 	]*\\(")
    list(APPEND VIBE_GENERATED_HEADERS "${VIBE_GENERATED}/${stem}.embed.h")
  endif()
endforeach()
add_custom_command(
  BYPRODUCTS ${VIBE_GENERATED_HEADERS}
  OUTPUT "${VIBE_GENERATED}/reflect.cpp" "${VIBE_GENERATED}/binding.cpp" "${VIBE_GENERATED}/bind.d.ts"
  COMMAND "${BUN_EXECUTABLE}" run codegen/generate.ts "${VIBE_GENERATED}" "${CMAKE_CURRENT_SOURCE_DIR}/engine"
  DEPENDS ${VIBE_CODEGEN} ${VIBE_REFLECT_INPUTS}
  WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
  VERBATIM
)
set(VIBE_SLANG_WASM_ARCHIVE "" CACHE FILEPATH "Local copy of the pinned Slang WebAssembly release ZIP")
set(VIBE_SLANG_WASM_DIR "${VIBE_BIN}/slang")
add_custom_command(
  OUTPUT "${VIBE_SLANG_WASM_DIR}/slang-wasm.wasm" "${VIBE_SLANG_WASM_DIR}/slang-wasm.mjs"
  COMMAND "${CMAKE_COMMAND}" "-DBUILD_DIR=${CMAKE_CURRENT_BINARY_DIR}"
    "-DOUTPUT_DIR=${VIBE_SLANG_WASM_DIR}" "-DSLANG_WASM_ARCHIVE=${VIBE_SLANG_WASM_ARCHIVE}"
    -P "${CMAKE_CURRENT_SOURCE_DIR}/cmake/FetchSlangWasm.cmake"
  DEPENDS cmake/FetchSlangWasm.cmake ${VIBE_SLANG_WASM_ARCHIVE}
  VERBATIM
)
add_custom_target(slang-wasm DEPENDS "${VIBE_SLANG_WASM_DIR}/slang-wasm.wasm"
  "${VIBE_SLANG_WASM_DIR}/slang-wasm.mjs")

set(VIBE_SHADER_FORMATS spirv)
if(APPLE)
  list(APPEND VIBE_SHADER_FORMATS metal)
elseif(WIN32)
  find_package(directx-dxc CONFIG REQUIRED)
  list(APPEND VIBE_SHADER_FORMATS dxil)
endif()
file(GLOB_RECURSE VIBE_SHADER_SOURCES CONFIGURE_DEPENDS engine/shaders/*)
set(VIBE_COMPILED_SHADERS "${VIBE_GENERATED}/shaders.generated.h")
add_custom_command(
  OUTPUT "${VIBE_COMPILED_SHADERS}"
  COMMAND "${CMAKE_COMMAND}" -E make_directory "${VIBE_GENERATED}"
  COMMAND "${BUN_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/scripts/build-shaders.ts"
    "${VIBE_SLANG_WASM_DIR}" "${VIBE_COMPILED_SHADERS}" "${DIRECTX_DXC_TOOL}" ${VIBE_SHADER_FORMATS}
  DEPENDS slang-wasm "${VIBE_SLANG_WASM_DIR}/slang-wasm.wasm" "${VIBE_SLANG_WASM_DIR}/slang-wasm.mjs"
    ${DIRECTX_DXC_TOOL} scripts/build-shaders.ts editor/assets/slang-compiler.ts ${VIBE_SHADER_SOURCES}
  VERBATIM
)
add_library(engine MODULE
  "${VIBE_COMPILED_SHADERS}"
  engine/embed.cpp
  engine/core/Buffer.cpp
  engine/core/Filesystem.cpp
  engine/core/GpuObjects.cpp
  engine/core/JsonReflect.cpp
  engine/core/Ptr.cpp
  engine/core/Reflect.cpp
  engine/core/Shader.cpp
  engine/resource/Mesh.cpp
  engine/resource/ObjMesh.cpp
  engine/resource/ResourceCache.cpp
  engine/resource/Texture2D.cpp
  engine/scene/Animation.cpp
  engine/scene/Bvh.cpp
  engine/scene/Camera.cpp
  engine/scene/Component.cpp
  engine/scene/DebugRenderer.cpp
  engine/scene/Gizmos.cpp
  engine/scene/Light.cpp
  engine/scene/MeshDrawable.cpp
  engine/scene/MeshInstanceBatches.cpp
  engine/scene/Node.cpp
  engine/scene/PipelineCache.cpp
  engine/scene/Scene.cpp
  engine/scene/Terrain.cpp
  engine/scene/TerrainGrass.cpp
  engine/backend/UiPipeline.cpp
  engine/ui/FontAtlas.cpp
  engine/ui/GpuPainter.cpp
  engine/ui/RenderBatcher.cpp
  engine/ui/ScrollBox.cpp
  engine/ui/StyleSheet.cpp
  engine/ui/TextField.cpp
  engine/ui/Ui.cpp
  engine/runtime/App.cpp
  engine/runtime/WindowRuntime.cpp
  engine/ui/UiJs.cpp
  engine/script/Vm.cpp
  engine/script/napi/Addon.cpp
  "${VIBE_GENERATED}/reflect.cpp"
  "${VIBE_GENERATED}/binding.cpp"
)
target_compile_features(engine PRIVATE cxx_std_20)
target_include_directories(engine PRIVATE
  engine/core engine/resource engine/scene engine/backend engine/ui engine/runtime
  engine/script engine/script/napi "${VIBE_GENERATED}"
)
target_include_directories(engine SYSTEM PRIVATE "${STB_INCLUDE_DIR}")
target_link_libraries(engine PRIVATE
  SDL3::SDL3 SDL3_image::SDL3_image cglm::cglm
  spdlog::spdlog Tracy::TracyClient yoga::yogacore Freetype::Freetype
  unofficial::node-api-headers::node-api-headers tinyobjloader::tinyobjloader
)
if(MSVC)
  target_sources(engine PRIVATE engine/script/napi/WindowsHost.cpp)
  target_link_libraries(engine PRIVATE delayimp)
  target_link_options(engine PRIVATE "/DELAYLOAD:node.exe")
endif()
set_target_properties(engine PROPERTIES PREFIX "" SUFFIX ".node"
  LIBRARY_OUTPUT_DIRECTORY "${VIBE_BIN}/$<0:>"
  RUNTIME_OUTPUT_DIRECTORY "${VIBE_BIN}/$<0:>"
)

if(APPLE OR WIN32)
  include(cmake/PackageEditor.cmake)
endif()
