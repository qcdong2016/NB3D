find_package(yoga CONFIG REQUIRED)
find_package(Freetype REQUIRED)

target_sources(engine PRIVATE
  native/FontAtlas.cpp
  native/GpuPainter.cpp
  native/RenderBatcher.cpp
  native/ScrollBox.cpp
  native/StyleSheet.cpp
  native/TextField.cpp
  native/TextLayout.cpp
  native/Ui.cpp
  native/UiJs.cpp
  native/UiPipeline.cpp
)
target_include_directories(engine PRIVATE native)
target_link_libraries(engine PRIVATE yoga::yogacore Freetype::Freetype)
