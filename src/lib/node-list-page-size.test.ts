import { describe, expect, it } from 'vitest';
import { DEFAULT_PAGE_SIZE, PAGE_SIZES } from './node-list-page-size';

describe('node list page sizes (portal#2886)', () => {
  it('offers the default page size', () => {
    expect(PAGE_SIZES).toContain(DEFAULT_PAGE_SIZE);
  });
});
