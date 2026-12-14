find_package(slang CONFIG REQUIRED GLOBAL)

target_sources(engine PRIVATE native/EditorSlang.cpp)
target_include_directories(engine PRIVATE native)
target_link_libraries(engine PRIVATE slang::slang)
