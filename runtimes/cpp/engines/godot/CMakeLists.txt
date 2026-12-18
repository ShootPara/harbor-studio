cmake_minimum_required(VERSION 3.18)
project(openbone_godot LANGUAGES C CXX)

# OpenBone GDExtension for Godot 4.4+. Builds bin/libopenbone_godot.<so|dll|dylib> into demo/bin (or OPENBONE_GODOT_OUT).
#   cmake -S runtimes/cpp/engines/godot -B build-godot -DGODOT_CPP_DIR=/path/to/godot-cpp   (or let it download 10.0.1)
#   cmake --build build-godot -j
# godot-cpp 10 builds one Godot target per configure: GODOTCPP_TARGET=template_debug (default) or template_release.
# Addon (prebuilt, for the Asset Store / Asset Library): configure twice, once per target, with
#   -DOPENBONE_GODOT_ADDON=ON -DOPENBONE_GODOT_OUT=<dir> -DGODOTCPP_TARGET=template_debug|template_release, then
#   ./package.sh <out> <dir>...   (see package.sh and .github/workflows/publish-godot.yml)

set(GODOT_CPP_DIR "" CACHE PATH "godot-cpp source tree (empty = download godot-cpp 10.0.1-stable)")
set(OPENBONE_GODOT_OUT "${CMAKE_CURRENT_SOURCE_DIR}/demo/bin" CACHE PATH "Where the extension library is written")

set(CMAKE_POSITION_INDEPENDENT_CODE ON)
# The runtime reports errors with exceptions; keep them on in godot-cpp too.
set(GODOTCPP_DISABLE_EXCEPTIONS OFF CACHE BOOL "" FORCE)
# Target the Godot 4.4 API (godot-cpp 10 can target 4.3 and later): the extension loads in Godot 4.4 and every later
# 4.x, matching compatibility_minimum = "4.4" in openbone.gdextension. Raising it raises the minimum Godot version.
set(GODOTCPP_API_VERSION "4.4" CACHE STRING "Godot API version godot-cpp targets (keep in step with compatibility_minimum)")

if(GODOT_CPP_DIR STREQUAL "")
  include(FetchContent)
  FetchContent_Declare(godot_cpp
    URL https://github.com/godotengine/godot-cpp/archive/refs/tags/10.0.1-stable.tar.gz
    URL_HASH SHA256=c9add3f7bc69b3f893071a30179553e59b3f150c5c589a925830ee36c2daa239
    DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
  FetchContent_MakeAvailable(godot_cpp)
else()
  add_subdirectory(${GODOT_CPP_DIR} godot-cpp EXCLUDE_FROM_ALL)
endif()

set(OPENBONE_BUILD_SHARED OFF CACHE BOOL "" FORCE)
set(OPENBONE_BUILD_TESTS OFF CACHE BOOL "" FORCE)
set(OPENBONE_BUILD_EXAMPLES OFF CACHE BOOL "" FORCE)
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/../.. openbone EXCLUDE_FROM_ALL)

# The library the demo (and CTest) loads: named libopenbone_godot.<ext>, for GODOTCPP_TARGET (template_debug by default).
add_library(openbone_godot SHARED src/register_types.cpp src/openbone_node.cpp)
target_link_libraries(openbone_godot PRIVATE godot::cpp openbone::openbone)

# Addon build (-DOPENBONE_GODOT_ADDON=ON): the library is named the way the addon's openbone.gdextension expects
# (libopenbone.<platform>.<target>.<arch>.<ext>, godot-cpp's suffix, e.g. libopenbone.linux.template_release.x86_64.so).
# Configure once with GODOTCPP_TARGET=template_debug and once with template_release; package.sh copies both into
# addons/openbone/bin/.
option(OPENBONE_GODOT_ADDON "Name the library for addons/openbone/bin (libopenbone.<platform>.<target>.<arch>)" OFF)
set(_ob_godot_targets openbone_godot)
if(OPENBONE_GODOT_ADDON)
  get_target_property(_ob_sfx godot-cpp GODOTCPP_SUFFIX)
  set_target_properties(openbone_godot PROPERTIES OUTPUT_NAME "openbone${_ob_sfx}")
endif()

foreach(t ${_ob_godot_targets})
  target_compile_features(${t} PRIVATE cxx_std_17)
  set_target_properties(${t} PROPERTIES
    # $<1:…> stops multi-config generators (Visual Studio, Xcode) from adding a Release/ subfolder.
    LIBRARY_OUTPUT_DIRECTORY "$<1:${OPENBONE_GODOT_OUT}>"
    RUNTIME_OUTPUT_DIRECTORY "$<1:${OPENBONE_GODOT_OUT}>"
    CXX_VISIBILITY_PRESET hidden)
  if(MSVC)
    target_compile_options(${t} PRIVATE /EHsc)
  elseif(CMAKE_SYSTEM_NAME STREQUAL "Linux" AND OPENBONE_GODOT_ADDON)
    # Self-contained .so for the addon: no dependency on the user's libstdc++ version, only openbone_library_init
    # exported (not QuickJS's or libstdc++'s symbols), no symbol tables.
    target_link_options(${t} PRIVATE -static-libstdc++ -static-libgcc -Wl,--exclude-libs,ALL $<$<CONFIG:Release,MinSizeRel>:-s>)
  elseif(ANDROID)
    # 16 KB page alignment of the LOAD segments: Google Play requires it for app updates from 2027-02-01, and NDK r27
    # and older align to 4 KB by default. Check with `readelf -lW <lib>.so` (LOAD Align 0x4000).
    target_link_options(${t} PRIVATE -Wl,-z,max-page-size=16384)
    if(OPENBONE_GODOT_ADDON)
      target_link_options(${t} PRIVATE -Wl,--exclude-libs,ALL $<$<CONFIG:Release,MinSizeRel>:-s>)
    endif()
  endif()
endforeach()

# Headless check: -DGODOT_EXECUTABLE=/path/to/godot, then `ctest` (needs the library built first).
set(GODOT_EXECUTABLE "" CACHE FILEPATH "Godot 4.4+ editor binary for the headless test")
if(GODOT_EXECUTABLE)
  enable_testing()
  get_filename_component(OB_REPO ${CMAKE_CURRENT_SOURCE_DIR}/../../../.. ABSOLUTE)
  foreach(f conformance/fixtures/interactive.obone conformance/fixtures/dynamics.obone examples/knight.obone examples/rocket.obone)
    get_filename_component(n ${f} NAME_WE)
    add_test(NAME godot.${n} COMMAND ${GODOT_EXECUTABLE} --headless --path ${CMAKE_CURRENT_SOURCE_DIR}/demo -s test_headless.gd -- ${OB_REPO}/${f})
  endforeach()
endif()
