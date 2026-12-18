cmake_minimum_required(VERSION 3.28)
project(openbone_sfml LANGUAGES C CXX)

# SFML 3 sample renderer. Needs SFML 3 installed (find_package) or -DOPENBONE_FETCH_SFML=ON to build SFML 3.1.0 from
# source (CMake 3.28+; on Linux that needs the X11, Xrandr, Xcursor, Xi, udev and OpenGL development packages).
#
# Sound uses sfml-audio when it is available (OPENBONE_SFML_AUDIO, on by default). SFML 3's audio module is built on
# miniaudio (public domain / MIT-0) with libogg, libvorbis and libFLAC (BSD), so no LGPL library is involved. When SFML
# is built from source here its dependencies (those three, FreeType, HarfBuzz, SheenBidi; all permissive) are
# downloaded with it, so the sample always has sound.

option(OPENBONE_FETCH_SFML "Download and build SFML 3.1 when it is not installed" OFF)
option(OPENBONE_SFML_AUDIO "Play the document's sounds with sfml-audio" ON)

set(OB_SFML_AUDIO OFF)
if(OPENBONE_SFML_AUDIO)
  find_package(SFML 3 COMPONENTS Graphics Window System Audio QUIET)
  if(SFML_FOUND)
    set(OB_SFML_AUDIO ON)
  endif()
endif()
if(NOT SFML_FOUND)
  find_package(SFML 3 COMPONENTS Graphics Window System QUIET)
endif()
if(NOT SFML_FOUND)
  if(NOT OPENBONE_FETCH_SFML)
    message(FATAL_ERROR "SFML 3 not found: install it or configure with -DOPENBONE_FETCH_SFML=ON")
  endif()
  include(FetchContent)
  set(BUILD_SHARED_LIBS OFF)
  set(SFML_USE_SYSTEM_DEPS OFF CACHE BOOL "" FORCE)  # build FreeType, Vorbis, FLAC… too: no system audio packages needed
  set(SFML_BUILD_AUDIO ${OPENBONE_SFML_AUDIO} CACHE BOOL "" FORCE)
  set(SFML_BUILD_NETWORK OFF CACHE BOOL "" FORCE)
  FetchContent_Declare(sfml URL https://github.com/SFML/SFML/archive/refs/tags/3.1.0.tar.gz DOWNLOAD_EXTRACT_TIMESTAMP TRUE)
  FetchContent_MakeAvailable(sfml)
  set(OB_SFML_AUDIO ${OPENBONE_SFML_AUDIO})
endif()

set(OPENBONE_BUILD_SHARED OFF CACHE BOOL "" FORCE)
set(OPENBONE_BUILD_TESTS OFF CACHE BOOL "" FORCE)
add_subdirectory(${CMAKE_CURRENT_SOURCE_DIR}/../.. openbone EXCLUDE_FROM_ALL)

add_executable(openbone_sfml main.cpp)
target_include_directories(openbone_sfml PRIVATE ${CMAKE_CURRENT_SOURCE_DIR}/../common)
target_link_libraries(openbone_sfml PRIVATE SFML::Graphics SFML::Window SFML::System openbone::openbone)
if(OB_SFML_AUDIO)
  target_link_libraries(openbone_sfml PRIVATE SFML::Audio)
  target_compile_definitions(openbone_sfml PRIVATE OPENBONE_SFML_AUDIO=1)
else()
  target_compile_definitions(openbone_sfml PRIVATE OPENBONE_SFML_AUDIO=0)
endif()
message(STATUS "OpenBone SFML sample: sound ${OB_SFML_AUDIO}")
target_compile_features(openbone_sfml PRIVATE cxx_std_17)
