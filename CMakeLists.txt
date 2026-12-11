cmake_minimum_required(VERSION 3.25)
project(Vibe VERSION 0.1.0 LANGUAGES CXX)

find_package(SDL3 CONFIG REQUIRED)
find_package(SDL3_image CONFIG REQUIRED)
find_package(SDL3_mixer 3.0 CONFIG REQUIRED)
if(TARGET SDL3_mixer::SDL3_mixer)
  set(VIBE_SDL_MIXER SDL3_mixer::SDL3_mixer)
else()
  set(VIBE_SDL_MIXER SDL3_mixer::SDL3_mixer-static)
endif()
find_package(slang CONFIG REQUIRED)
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
set(VIBE_PROJECT_TEMPLATE "${VIBE_BIN}/assets/project-template")
add_custom_command(
  OUTPUT "${VIBE_PROJECT_TEMPLATE}/bind.d.ts"
  COMMAND "${CMAKE_COMMAND}" -E make_directory "${VIBE_PROJECT_TEMPLATE}"
  COMMAND "${CMAKE_COMMAND}" -E copy "${VIBE_GENERATED}/bind.d.ts" "${VIBE_PROJECT_TEMPLATE}/bind.d.ts"
  DEPENDS "${VIBE_GENERATED}/bind.d.ts"
  VERBATIM
)
add_custom_target(vibe-codegen DEPENDS "${VIBE_GENERATED}/reflect.cpp" "${VIBE_GENERATED}/binding.cpp"
  "${VIBE_PROJECT_TEMPLATE}/bind.d.ts")
add_library(editor_support STATIC engine/editor_support/EditorSlang.cpp engine/editor_support/EditorLog.cpp)
add_dependencies(editor_support vibe-codegen)
set_target_properties(editor_support PROPERTIES POSITION_INDEPENDENT_CODE ON)
target_compile_features(editor_support PRIVATE cxx_std_20)
target_include_directories(editor_support PRIVATE engine/core "${VIBE_GENERATED}")
target_link_libraries(editor_support PRIVATE slang::slang spdlog::spdlog)

add_library(engine MODULE
  engine/core/Buffer.cpp
  engine/core/Ptr.cpp
  engine/core/Reflect.cpp
  engine/script/Vm.cpp
  engine/script/napi/Addon.cpp
  engine/embed.cpp
  engine/core/Filesystem.cpp
  engine/core/GpuObjects.cpp
  engine/core/JsonReflect.cpp
  engine/core/Shader.cpp
  engine/resource/Mesh.cpp
  engine/resource/ObjMesh.cpp
  engine/resource/ResourceCache.cpp
  engine/resource/Texture2D.cpp
  engine/scene/Animation.cpp
  engine/scene/Audio.cpp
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
  engine/backend/Framebuffer.cpp
  engine/backend/UiPipeline.cpp
  engine/ui/FontAtlas.cpp
  engine/ui/GpuPainter.cpp
  engine/ui/RenderBatcher.cpp
  engine/ui/ScrollBox.cpp
  engine/ui/StyleSheet.cpp
  engine/ui/TextField.cpp
  engine/ui/TextLayout.cpp
  engine/ui/Ui.cpp
  engine/runtime/App.cpp
  engine/runtime/WindowRuntime.cpp
  engine/ui/UiJs.cpp
  "${VIBE_GENERATED}/reflect.cpp"
  "${VIBE_GENERATED}/binding.cpp"
)
target_compile_features(engine PRIVATE cxx_std_20)
target_include_directories(engine PRIVATE
  engine/core engine/resource engine/scene engine/backend engine/ui engine/runtime
  engine/script engine/script/napi engine/editor_support "${VIBE_GENERATED}"
)
target_include_directories(engine SYSTEM PRIVATE "${STB_INCLUDE_DIR}")
target_link_libraries(engine PRIVATE
  SDL3::SDL3 SDL3_image::SDL3_image ${VIBE_SDL_MIXER} cglm::cglm
  spdlog::spdlog Tracy::TracyClient yoga::yogacore Freetype::Freetype
  tinyobjloader::tinyobjloader editor_support
  unofficial::node-api-headers::node-api-headers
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

if(WIN32)
  find_package(directx-dxc CONFIG REQUIRED)
  get_filename_component(VIBE_DXC_DIR "${DIRECTX_DXC_TOOL}" DIRECTORY)
  set(VIBE_DXC_LIBRARIES "${VIBE_DXC_DIR}/dxcompiler.dll" "${VIBE_DXC_DIR}/dxil.dll")
  add_custom_command(TARGET engine POST_BUILD
    COMMAND "${CMAKE_COMMAND}" -E copy_if_different ${VIBE_DXC_LIBRARIES} "$<TARGET_FILE_DIR:engine>"
    VERBATIM
  )
endif()

if(APPLE OR WIN32)
  include(cmake/PackageEditor.cmake)
endif()
