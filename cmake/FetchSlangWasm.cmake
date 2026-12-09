set(slang_version 2026.23.1)
set(slang_sha 51c5a808a5fd1bdf457b3ad3eb173a4e0c1eb66dcd50989cae21a5e66a9c91fb)

if(NOT SLANG_WASM_ARCHIVE)
  set(SLANG_WASM_ARCHIVE "${BUILD_DIR}/slang-${slang_version}-wasm.zip")
  if(NOT EXISTS "${SLANG_WASM_ARCHIVE}")
    set(url "https://github.com/shader-slang/slang/releases/download/v${slang_version}/slang-${slang_version}-wasm.zip")
    file(DOWNLOAD "${url}" "${SLANG_WASM_ARCHIVE}.part" TLS_VERIFY ON
      EXPECTED_HASH "SHA256=${slang_sha}" SHOW_PROGRESS)
    file(RENAME "${SLANG_WASM_ARCHIVE}.part" "${SLANG_WASM_ARCHIVE}")
  endif()
endif()
file(SHA256 "${SLANG_WASM_ARCHIVE}" actual_sha)
if(NOT actual_sha STREQUAL slang_sha)
  message(FATAL_ERROR "Unexpected SHA256 for ${SLANG_WASM_ARCHIVE}")
endif()

set(stage "${BUILD_DIR}/slang-${slang_version}")
file(ARCHIVE_EXTRACT INPUT "${SLANG_WASM_ARCHIVE}" DESTINATION "${stage}"
  PATTERNS slang-wasm.js slang-wasm.wasm "LICENSES/*" "third-party-notices/*")
file(MAKE_DIRECTORY "${OUTPUT_DIR}")
configure_file("${stage}/slang-wasm.js" "${OUTPUT_DIR}/slang-wasm.mjs" COPYONLY)
file(COPY "${stage}/LICENSES" "${stage}/third-party-notices" DESTINATION "${OUTPUT_DIR}")
configure_file("${stage}/slang-wasm.wasm" "${OUTPUT_DIR}/slang-wasm.wasm" COPYONLY)
