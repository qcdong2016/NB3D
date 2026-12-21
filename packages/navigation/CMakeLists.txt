find_package(recastnavigation CONFIG REQUIRED)

target_sources(engine PRIVATE native/Navigation.cpp)
target_include_directories(engine PRIVATE native)
target_link_libraries(engine PRIVATE RecastNavigation::Recast RecastNavigation::Detour)
