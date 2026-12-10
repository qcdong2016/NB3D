set(editor_package_stage "${CMAKE_CURRENT_BINARY_DIR}/editor-package/$<CONFIG>")
set(editor_executable "vibe-editor${CMAKE_EXECUTABLE_SUFFIX}")

if(APPLE)
  set_property(TARGET engine PROPERTY INSTALL_RPATH "@loader_path")
endif()

install(TARGETS engine RUNTIME_DEPENDENCY_SET editor_dependencies
  LIBRARY DESTINATION . COMPONENT Editor
  RUNTIME DESTINATION . COMPONENT Editor
)
install(RUNTIME_DEPENDENCY_SET editor_dependencies
  DIRECTORIES "$<TARGET_FILE_DIR:slang::slang>" "$<TARGET_FILE_DIR:SDL3::SDL3>"
    "$<TARGET_FILE_DIR:SDL3_image::SDL3_image>" "$<TARGET_FILE_DIR:${VIBE_SDL_MIXER}>"
  PRE_EXCLUDE_REGEXES "^[Nn][Oo][Dd][Ee]\\.exe$" "^(api-ms-|ext-ms-)"
  POST_EXCLUDE_REGEXES "^(/System/Library/|/usr/lib/)" "[/\\\\][Ss]ystem32[/\\\\]"
  LIBRARY DESTINATION . COMPONENT Editor
  RUNTIME DESTINATION . COMPONENT Editor
)
install(PROGRAMS "${editor_package_stage}/${editor_executable}" DESTINATION . COMPONENT Editor)
install(DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/assets" "${CMAKE_CURRENT_SOURCE_DIR}/engine/shaders"
  DESTINATION . COMPONENT Editor)
install(FILES "${CMAKE_CURRENT_SOURCE_DIR}/node_modules/solid-js/LICENSE"
  DESTINATION licenses/solid-js COMPONENT Editor)
if(WIN32)
  install(FILES ${VIBE_DXC_LIBRARIES} DESTINATION . COMPONENT Editor)
endif()
if(DEFINED VCPKG_INSTALLED_DIR AND DEFINED VCPKG_TARGET_TRIPLET)
  install(DIRECTORY "${VCPKG_INSTALLED_DIR}/${VCPKG_TARGET_TRIPLET}/share/"
    DESTINATION licenses COMPONENT Editor FILES_MATCHING PATTERN copyright)
endif()

if(MSVC)
  set(CMAKE_INSTALL_SYSTEM_RUNTIME_DESTINATION .)
  set(CMAKE_INSTALL_SYSTEM_RUNTIME_COMPONENT Editor)
  include(InstallRequiredSystemLibraries)
endif()

if(APPLE)
  # Changing the module's install RPATH can invalidate its build-time signature.
  install(CODE [[
    execute_process(COMMAND /usr/bin/codesign --force --sign -
      "$ENV{DESTDIR}${CMAKE_INSTALL_PREFIX}/engine.node" COMMAND_ERROR_IS_FATAL ANY)
  ]] COMPONENT Editor)
endif()

set(editor_package_arch "${CMAKE_SYSTEM_PROCESSOR}")
set(editor_bun_target "")
if(APPLE)
  if(CMAKE_OSX_ARCHITECTURES)
    set(editor_package_arch "${CMAKE_OSX_ARCHITECTURES}")
  endif()
  if(editor_package_arch STREQUAL "x86_64")
    set(editor_bun_target "bun-darwin-x64")
  elseif(editor_package_arch STREQUAL "arm64")
    set(editor_bun_target "bun-darwin-arm64")
  else()
    message(FATAL_ERROR "Package Apple Silicon and Intel separately with CMAKE_OSX_ARCHITECTURES")
  endif()
elseif(VCPKG_TARGET_TRIPLET MATCHES "^x64-windows")
  set(editor_package_arch x86_64)
  set(editor_bun_target "bun-windows-x64")
endif()

set(VIBE_BUN_TARGET_EXECUTABLE "" CACHE FILEPATH "Optional Bun executable for the package target architecture")

set(CPACK_GENERATOR ZIP)
set(CPACK_COMPONENTS_ALL Editor)
set(CPACK_PACKAGE_FILE_NAME "Vibe-${PROJECT_VERSION}-${CMAKE_SYSTEM_NAME}-${editor_package_arch}")
set(CPACK_PACKAGE_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/packages")
include(CPack)

add_custom_target(package-editor
  COMMAND "${BUN_EXECUTABLE}" "${CMAKE_CURRENT_SOURCE_DIR}/scripts/compile-editor.ts" "${editor_package_stage}"
    "${editor_bun_target}" "${VIBE_BUN_TARGET_EXECUTABLE}"
  COMMAND "${CMAKE_CPACK_COMMAND}" --config "${CMAKE_CURRENT_BINARY_DIR}/CPackConfig.cmake" -C "$<CONFIG>"
  DEPENDS engine
  WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
  USES_TERMINAL
  VERBATIM
)
