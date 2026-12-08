cmake_minimum_required(VERSION 3.25)
project(Vibe VERSION 0.1.0 LANGUAGES CXX)

find_package(SDL3 CONFIG REQUIRED)
find_package(SDL3_image CONFIG REQUIRED)
find_package(slang CONFIG REQUIRED)
find_package(cglm CONFIG REQUIRED)
find_package(spdlog CONFIG REQUIRED)
find_package(Tracy CONFIG REQUIRED)
find_package(qjs CONFIG REQUIRED)
find_package(yoga CONFIG REQUIRED)
find_package(Freetype REQUIRED)
find_path(STB_INCLUDE_DIR NAMES stb_textedit.h REQUIRED)
find_program(BUN_EXECUTABLE bun HINTS "$ENV{HOME}/.bun/bin" REQUIRED)

set(VIBE_GENERATED "${CMAKE_CURRENT_BINARY_DIR}/generated")
set(VIBE_BIN "${CMAKE_CURRENT_BINARY_DIR}/bin")
set(VIBE_APP_HEADER "${CMAKE_CURRENT_SOURCE_DIR}/editor/native/App.h")

file(GLOB_RECURSE VIBE_CODEGEN CONFIGURE_DEPENDS codegen/*.ts codegen/*.ejs)
file(GLOB_RECURSE VIBE_REFLECT_INPUTS CONFIGURE_DEPENDS
  engine/*.h engine/*.hpp engine/*.cpp engine/*.js engine/*.slang)
set(VIBE_GENERATED_HEADERS "${VIBE_GENERATED}/classes.binding.h")
foreach(source IN LISTS VIBE_REFLECT_INPUTS VIBE_APP_HEADER)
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
  COMMAND "${BUN_EXECUTABLE}" run codegen/generate.ts "${VIBE_GENERATED}" "${CMAKE_CURRENT_SOURCE_DIR}/engine" "${VIBE_APP_HEADER}"
  DEPENDS ${VIBE_CODEGEN} ${VIBE_REFLECT_INPUTS} "${VIBE_APP_HEADER}"
  WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
  VERBATIM
)
add_custom_target(vibe_codegen DEPENDS
  "${VIBE_GENERATED}/reflect.cpp" "${VIBE_GENERATED}/binding.cpp" "${VIBE_GENERATED}/bind.d.ts")

set(VIBE_ENGINE_SOURCES
  engine/embed.cpp
  engine/core/Buffer.cpp
  engine/core/Filesystem.cpp
  engine/core/GpuObjects.cpp
  engine/core/JsonReflect.cpp
  engine/core/Ptr.cpp
  engine/core/Reflect.cpp
  engine/core/Shader.cpp
  engine/resource/Mesh.cpp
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
  engine/ui/UiJs.cpp
)
add_library(vibe STATIC ${VIBE_ENGINE_SOURCES} "${VIBE_GENERATED}/reflect.cpp")
add_dependencies(vibe vibe_codegen)
set_target_properties(vibe PROPERTIES
  POSITION_INDEPENDENT_CODE ON
  VIBE_ENGINE_SOURCE_DIR "${CMAKE_CURRENT_SOURCE_DIR}/engine"
)
target_compile_features(vibe PUBLIC cxx_std_20)
target_include_directories(vibe PUBLIC
  engine/core engine/resource engine/scene engine/backend engine/ui "${VIBE_GENERATED}"
)
target_include_directories(vibe SYSTEM PRIVATE "${STB_INCLUDE_DIR}")
target_link_libraries(vibe PUBLIC
  SDL3::SDL3 SDL3_image::SDL3_image slang::slang cglm::cglm
  spdlog::spdlog Tracy::TracyClient yoga::yogacore Freetype::Freetype qjs
)

file(GLOB_RECURSE VIBE_EDITOR_SOURCES CONFIGURE_DEPENDS editor/*.js editor/*.ts editor/*.tsx editor/*.uss)
set(VIBE_BUNDLE "${VIBE_BIN}/editor/main.js")
add_custom_command(
  OUTPUT "${VIBE_BUNDLE}"
  COMMAND "${BUN_EXECUTABLE}" run build:editor --outDir "${VIBE_BIN}/editor"
  DEPENDS ${VIBE_EDITOR_SOURCES} package.json vite.config.ts
  WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
  VERBATIM
)

file(GLOB_RECURSE VIBE_ASSETS CONFIGURE_DEPENDS assets/*)
set(VIBE_ASSET_STAMP "${CMAKE_CURRENT_BINARY_DIR}/vibe-assets.stamp")
add_custom_command(
  OUTPUT "${VIBE_ASSET_STAMP}"
  COMMAND "${CMAKE_COMMAND}" -E copy_directory "${CMAKE_CURRENT_SOURCE_DIR}/assets" "${VIBE_BIN}/assets"
  COMMAND "${CMAKE_COMMAND}" -E touch "${VIBE_ASSET_STAMP}"
  DEPENDS ${VIBE_ASSETS}
  VERBATIM
)
add_custom_target(vibe_editor_assets DEPENDS "${VIBE_BUNDLE}" "${VIBE_ASSET_STAMP}")

add_executable(vibe-editor
  editor/native/main.cpp editor/native/App.cpp
  script/Vm.cpp script/qjs/QjsVM.cpp
  "${VIBE_GENERATED}/binding.cpp"
)
add_dependencies(vibe-editor vibe_codegen vibe_editor_assets)
target_include_directories(vibe-editor PRIVATE editor/native script script/qjs script/bind)
target_link_libraries(vibe-editor PRIVATE vibe)
set_target_properties(vibe-editor PROPERTIES RUNTIME_OUTPUT_DIRECTORY "${VIBE_BIN}/$<0:>")
