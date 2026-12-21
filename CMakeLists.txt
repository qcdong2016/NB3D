cmake_minimum_required(VERSION 3.25)
project(Vibe VERSION 0.0.1 LANGUAGES CXX)

if(APPLE)
  enable_language(OBJCXX)
endif()

find_package(SDL3 CONFIG REQUIRED)
find_package(SDL3_image CONFIG REQUIRED)
find_package(zstd CONFIG REQUIRED)
find_package(cglm CONFIG REQUIRED)
find_package(spdlog CONFIG REQUIRED)
find_package(Tracy CONFIG REQUIRED)
find_package(unofficial-node-api-headers CONFIG REQUIRED)
find_path(STB_INCLUDE_DIR NAMES stb_textedit.h REQUIRED)
find_program(BUN_EXECUTABLE bun HINTS "$ENV{HOME}/.bun/bin" REQUIRED)

set(VIBE_GENERATED "${CMAKE_CURRENT_BINARY_DIR}/generated")
set(VIBE_BIN "${CMAKE_CURRENT_BINARY_DIR}/bin")

file(GLOB_RECURSE VIBE_CODEGEN CONFIGURE_DEPENDS codegen/*.ts codegen/*.ejs)
file(GLOB_RECURSE VIBE_REFLECT_INPUTS CONFIGURE_DEPENDS
  packages/*/native/*.h packages/*/native/*.hpp packages/*/native/*.cpp
  packages/*/native/*.js packages/*/native/*.slang)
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
  COMMAND "${BUN_EXECUTABLE}" run codegen/generate.ts "${VIBE_GENERATED}" "${CMAKE_CURRENT_SOURCE_DIR}/packages"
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
add_library(engine MODULE)
add_dependencies(engine vibe-codegen)
add_subdirectory(packages/core)
add_subdirectory(packages/ui)
add_subdirectory(packages/editor_app)
add_subdirectory(packages/physics)
add_subdirectory(packages/particles)
add_subdirectory(packages/navigation)
add_subdirectory(packages/terrain)
add_subdirectory(packages/import_slang)
add_subdirectory(packages/audio)
add_subdirectory(packages/import_obj)
add_subdirectory(packages/import_gltf)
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
