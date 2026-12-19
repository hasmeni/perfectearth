# Included after every project() call (CMAKE_PROJECT_INCLUDE): source paths in __FILE__ (SDL's asserts)
# are written relative to this folder, so the build machine's folder names stay out of the libraries.
get_filename_component(PE_ROOT "${CMAKE_CURRENT_LIST_DIR}/.." ABSOLUTE)
add_compile_options("-fmacro-prefix-map=${PE_ROOT}/=")
