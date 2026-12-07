// portal#3039: a saved view never hides a column that declares `enableHiding: false`.
// table-core's setColumnVisibility does not consult getCanHide(), so a view stored
// before a column became non-hideable (the Google hub's Services, #3028 item 5)
// restored it hidden with no control to bring it back. applyView now drops a stored
// `false` for every known leaf column that cannot hide, on normal and columnsOnly
// restores, and leaves the supplied view untouched.
import { describe, it, expect } from 'vitest';
import { makeHeadlessTable } from '$lib/table/headlessTable';
import type { PortalColumnDef, PortalTable } from '$lib/table/features';
import { applyView, normalizeView, type SavedView } from './savedView';

interface Row { account: string; services: string; optional: string }
const DATA: Row[] = [
  { account: 'bob@example.com', services: 's', optional: 'o' },
  { account: 'ada@example.com', services: 's', optional: 'o' },
];
const columns: PortalColumnDef<Row>[] = [
  { accessorKey: 'account', header: 'Account', enableHiding: false },
  { accessorKey: 'services', header: 'Services', enableHiding: false },
  { accessorKey: 'optional', header: 'Optional' },
];

const makeTable = (): PortalTable<Row> =>
  makeHeadlessTable<Row>({ data: DATA, columns, globalFilterFn: 'includesString' });

const visible = (t: PortalTable<Row>) => t.getVisibleLeafColumns().map((c) => c.id);
const firstAccount = (t: PortalTable<Row>) => t.getRowModel().rows[0]!.original.account;

const view = (over: Partial<SavedView>): SavedView => normalizeView({ ...over });

describe('applyView keeps a non-hideable column visible (portal#3039)', () => {
  it('a stored services:false restores Services visible, and a hideable optional:false stays hidden', () => {
    const t = makeTable();
    applyView(t, view({ columnVisibility: { services: false, optional: false } }));
    expect(visible(t)).toEqual(['account', 'services']);
    expect(t.getColumn('services')!.getIsVisible()).toBe(true);
    expect(t.getColumn('optional')!.getIsVisible()).toBe(false);
  });

  it('applies the same rule on a columnsOnly restore', () => {
    const t = makeTable();
    applyView(t, view({ columnVisibility: { services: false, account: false, optional: false } }), { columnsOnly: true });
    expect(visible(t)).toEqual(['account', 'services']);
  });

  it('keeps a non-hideable true and a hideable true as stored', () => {
    const t = makeTable();
    t.setColumnVisibility({ optional: false });
    applyView(t, view({ columnVisibility: { services: true, optional: true } }));
    expect(t.store.get().columnVisibility).toEqual({ services: true, optional: true });
    expect(visible(t)).toEqual(['account', 'services', 'optional']);
  });

  it('a view with no visibility map, or a legacy one missing the slice, shows every column', () => {
    const t = makeTable();
    t.setColumnVisibility({ optional: false });
    applyView(t, { ...view({}), columnVisibility: undefined as never });
    expect(visible(t)).toEqual(['account', 'services', 'optional']);
  });

  it('passes an unknown id through as stored, renders no phantom column, and still restores the rest', () => {
    const t = makeTable();
    // Positive control: the sort and the hideable column prove the restore ran.
    applyView(t, view({ columnVisibility: { gone: false, ghost: true, services: false, optional: false }, sorting: [{ id: 'account', desc: false }] }));
    expect(t.store.get().columnVisibility).toEqual({ gone: false, ghost: true, optional: false });
    expect(visible(t)).toEqual(['account', 'services']);
    expect(firstAccount(t)).toBe('ada@example.com');
  });

  it('does not mutate the supplied view', () => {
    const t = makeTable();
    const stored = view({ columnVisibility: { services: false, optional: false, gone: false }, sorting: [{ id: 'account', desc: true }] });
    const before = structuredClone(stored);
    const visibilityRef = stored.columnVisibility;
    applyView(t, stored);
    applyView(t, stored, { columnsOnly: true });
    expect(stored).toEqual(before);
    expect(stored.columnVisibility).toBe(visibilityRef);
    expect(t.store.get().columnVisibility).not.toBe(visibilityRef);
  });

  it('leaves sort, filter, order, sizing and page size restoring as before', () => {
    const t = makeTable();
    applyView(t, view({
      columnVisibility: { services: false },
      sorting: [{ id: 'account', desc: false }],
      globalFilter: 'example',
      columnOrder: ['services', 'account', 'optional'],
      columnSizing: { account: 222 },
      pagination: { pageIndex: 4, pageSize: 50 },
    }));
    const s = t.store.get();
    expect(s.sorting).toEqual([{ id: 'account', desc: false }]);
    expect(s.globalFilter).toBe('example');
    expect(s.columnOrder).toEqual(['services', 'account', 'optional']);
    expect(s.columnSizing).toEqual({ account: 222 });
    expect(s.pagination).toEqual({ pageIndex: 0, pageSize: 50 });
    expect(firstAccount(t)).toBe('ada@example.com');
  });
});
