/** The node list's rows per page until the reader picks another size (#275). The e2e checks derive their bounds from it. */
export const DEFAULT_PAGE_SIZE = 25;
/** The page sizes the node list offers; one of them is DEFAULT_PAGE_SIZE. */
export const PAGE_SIZES: readonly number[] = [10, 25, 100];
