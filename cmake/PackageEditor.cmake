set(editor_package_stage "${CMAKE_CURRENT_BINARY_DIR}/editor-package/$<CONFIG>")

if(APPLE)
  set_property(TARGET engine PROPERTY INSTALL_RPATH "@loader_path")
endif()

if(MSVC)
  set(CMAKE_INSTALL_SYSTEM_RUNTIME_DESTINATION .)
  set(CMAKE_INSTALL_SYSTEM_RUNTIME_COMPONENT Editor)
  include(InstallRequiredSystemLibraries)
  # CPack resolves dependencies before the redistributable DLLs are installed.
  foreach(runtime IN LISTS CMAKE_INSTALL_SYSTEM_RUNTIME_LIBS)
    cmake_path(GET runtime PARENT_PATH runtime_dir)
    list(APPEND editor_runtime_dirs "${runtime_dir}")
  endforeach()
  list(REMOVE_DUPLICATES editor_runtime_dirs)
endif()

install(TARGETS engine RUNTIME_DEPENDENCY_SET editor_dependencies
  LIBRARY DESTINATION . COMPONENT Editor
  RUNTIME DESTINATION . COMPONENT Editor
)
install(RUNTIME_DEPENDENCY_SET editor_dependencies
  DIRECTORIES "$<TARGET_FILE_DIR:slang::slang>" "$<TARGET_FILE_DIR:SDL3::SDL3>"
    "$<TARGET_FILE_DIR:SDL3_image::SDL3_image>" "$<TARGET_FILE_DIR:${VIBE_SDL_MIXER}>"
    ${editor_runtime_dirs}
  PRE_EXCLUDE_REGEXES "^[Nn][Oo][Dd][Ee]\\.exe$" "^(api-ms-|ext-ms-)"
  POST_EXCLUDE_REGEXES "^(/System/Library/|/usr/lib/)" "[/\\\\][Ss]ystem32[/\\\\]"
  LIBRARY DESTINATION . COMPONENT Editor
  RUNTIME DESTINATION . COMPONENT Editor
)
install(FILES "${editor_package_stage}/vibe-editor.js" DESTINATION . COMPONENT Editor)
install(FILES "${editor_package_stage}/javascript-licenses.md" DESTINATION licenses COMPONENT Editor)
install(DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}/assets" "${CMAKE_CURRENT_SOURCE_DIR}/packages/import_slang/native/shaders"
  DESTINATION . COMPONENT Editor)
install(FILES "${VIBE_PROJECT_TEMPLATE}/bind.d.ts" DESTINATION assets/project-template COMPONENT Editor)
install(FILES "${CMAKE_CURRENT_SOURCE_DIR}/node_modules/solid-js/LICENSE"
  DESTINATION licenses/solid-js COMPONENT Editor)
if(WIN32)
  install(FILES ${VIBE_DXC_LIBRARIES} DESTINATION . COMPONENT Editor)
endif()
if(DEFINED VCPKG_INSTALLED_DIR AND DEFINED VCPKG_TARGET_TRIPLET)
  install(DIRECTORY "${VCPKG_INSTALLED_DIR}/${VCPKG_TARGET_TRIPLET}/share/"
    DESTINATION licenses COMPONENT Editor FILES_MATCHING PATTERN copyright)
endif()

if(APPLE)
  # Changing the module's install RPATH can invalidate its build-time signature.
  install(CODE [[
    execute_process(COMMAND /usr/bin/codesign --force --sign -
      "$ENV{DESTDIR}${CMAKE_INSTALL_PREFIX}/engine.node" COMMAND_ERROR_IS_FATAL ANY)
  ]] COMPONENT Editor)
endif()

set(editor_package_arch "${CMAKE_SYSTEM_PROCESSOR}")
if(APPLE)
  if(CMAKE_OSX_ARCHITECTURES)
    set(editor_package_arch "${CMAKE_OSX_ARCHITECTURES}")
  endif()
  if(NOT editor_package_arch MATCHES "^(x86_64|arm64)$")
    message(FATAL_ERROR "Package Apple Silicon and Intel separately with CMAKE_OSX_ARCHITECTURES")
  endif()
elseif(VCPKG_TARGET_TRIPLET MATCHES "^x64-windows")
  set(editor_package_arch x86_64)
endif()

set(CPACK_GENERATOR ZIP)
set(CPACK_COMPONENTS_ALL Editor)
set(CPACK_PACKAGE_FILE_NAME "Vibe-${PROJECT_VERSION}-${CMAKE_SYSTEM_NAME}-${editor_package_arch}")
set(CPACK_PACKAGE_DIRECTORY "${CMAKE_CURRENT_BINARY_DIR}/packages")
include(CPack)

add_custom_target(package-editor
  COMMAND "${BUN_EXECUTABLE}" --bun vite build --outDir "${editor_package_stage}"
  COMMAND "${CMAKE_CPACK_COMMAND}" --config "${CMAKE_CURRENT_BINARY_DIR}/CPackConfig.cmake" -C "$<CONFIG>"
  DEPENDS engine
  WORKING_DIRECTORY "${CMAKE_CURRENT_SOURCE_DIR}"
  USES_TERMINAL
  VERBATIM
)
