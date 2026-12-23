cmake_minimum_required(VERSION 3.22.1)
project(nexium_c_core C ASM)

add_library(
    nexium_c_core
    SHARED
    nexium_c_core.c
    nexium_asm_arm64.S
)

target_compile_options(
    nexium_c_core
    PRIVATE
    $<$<COMPILE_LANGUAGE:C>:-O3 -Wall -Wextra -Wno-unused-parameter>
)

find_library(log-lib log)
find_library(android-lib android)

target_link_libraries(
    nexium_c_core
    ${log-lib}
    ${android-lib}
    m
)
