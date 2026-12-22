option(NB3D_ENABLE_PROFILER "Enable frame timing and resource tracking" ON)
target_compile_definitions(engine PRIVATE NB3D_ENABLE_PROFILER=$<BOOL:${NB3D_ENABLE_PROFILER}>)

target_sources(engine PRIVATE
  native/core/Buffer.cpp
  native/core/Profiler.cpp
  native/core/Ptr.cpp
  native/core/Reflect.cpp
  native/script/Vm.cpp
  native/script/napi/Addon.cpp
  native/embed.cpp
  native/core/Filesystem.cpp
  native/core/GpuObjects.cpp
  native/core/JsonReflect.cpp
  native/core/Shader.cpp
  native/resource/Ktx2.cpp
  native/resource/Mesh.cpp
  native/resource/ModelAsset.cpp
  native/resource/Skeleton.cpp
  native/resource/StaticMeshArtifact.cpp
  native/resource/ResourceCache.cpp
  native/resource/Texture2D.cpp
  native/resource/TextureImport.cpp
  native/scene/Animation.cpp
  native/scene/Bvh.cpp
  native/scene/Camera.cpp
  native/scene/Component.cpp
  native/scene/DebugRenderer.cpp
  native/scene/Environment.cpp
  native/scene/Gizmos.cpp
  native/scene/Light.cpp
  native/scene/LODGroup.cpp
  native/scene/MeshInstanceBatches.cpp
  native/scene/MeshRenderer.cpp
  native/scene/Node.cpp
  native/scene/PipelineCache.cpp
  native/scene/Scene.cpp
  native/scene/ShadowAtlas.cpp
  native/scene/SkinnedMeshRenderer.cpp
  native/scene/StaticMeshRenderer.cpp
  native/scene/Viewport.cpp
  native/backend/RenderTarget.cpp
  native/runtime/App.cpp
  native/runtime/Input.cpp
  native/runtime/InputRouter.cpp
  native/runtime/WindowCompositor.cpp
  native/runtime/WindowRuntime.cpp
  "${NB3D_GENERATED}/reflect.cpp"
  "${NB3D_GENERATED}/binding.cpp"
)
target_compile_features(engine PRIVATE cxx_std_20)
target_include_directories(engine PRIVATE
  native/core native/resource native/scene native/backend native/runtime
  native/script native/script/napi "${NB3D_GENERATED}"
)
target_include_directories(engine SYSTEM PRIVATE "${STB_INCLUDE_DIR}")
target_link_libraries(engine PRIVATE
  SDL3::SDL3 SDL3_image::SDL3_image zstd::libzstd cglm::cglm
  spdlog::spdlog Tracy::TracyClient
  unofficial::node-api-headers::node-api-headers
)
if(APPLE)
  target_sources(engine PRIVATE native/runtime/WindowClicks.mm)
  target_link_libraries(engine PRIVATE "-framework AppKit")
endif()
if(MSVC)
  target_sources(engine PRIVATE native/script/napi/WindowsHost.cpp)
  target_link_libraries(engine PRIVATE delayimp)
  target_link_options(engine PRIVATE "/DELAYLOAD:node.exe")
endif()
