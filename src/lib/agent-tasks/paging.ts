/**
 * portal#3092: the board reads one server page at a time, 50 roots
 * (hrn:node:hadronmemory.com:specs:cor:api:120:04), by offset until keyset paging lands (hadron-server#2753).
 * A page number is a position in the list as it is now, so no view depends on a page staying the same
 * while tasks are created. Shared by the loader and the view, which cannot import a server module.
 */
export const BOARD_PAGE_SIZE = 50;
