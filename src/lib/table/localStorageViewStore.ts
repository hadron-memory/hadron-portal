// localStorage implementation of ViewStore (spec 020, v1). Per-list namespaced
// keys; SSR/disabled-storage safe (reads degrade to empty, writes throw a typed
// error). Storage is injectable so the logic is unit-testable without a DOM.
import { type SavedView, normalizeView } from './savedView';
import {
  type ViewStore,
  type SavedViewRecord,
  ViewStorageError,
  viewStorageErrorMessages,
  normalizeViewName,
} from './viewStore';

// #2713 item 2: the key builders are exported so tests (and diagnostics) seed
// storage through them instead of hand-building `hadron:views:v1:…` strings —
// a prefix change must not have to be chased through test files.
export const VIEW_STORAGE_PREFIX = 'hadron:views:v1';
export const viewRecordsKey = (listKey: string) => `${VIEW_STORAGE_PREFIX}:${listKey}`;
export const viewActiveKey = (listKey: string) => `${VIEW_STORAGE_PREFIX}:active:${listKey}`;

function nowIso(): string {
  return new Date().toISOString();
}

function newId(): string {
  return crypto.randomUUID();
}

export class LocalStorageViewStore implements ViewStore {
  // Resolve lazily so importing this module under SSR never throws.
  constructor(private readonly injected?: Storage) {}

  private get storage(): Storage | null {
    if (this.injected) return this.injected;
    try {
      return typeof globalThis !== 'undefined' && globalThis.localStorage
        ? globalThis.localStorage
        : null;
    } catch {
      return null;
    }
  }

  private readRecords(listKey: string): SavedViewRecord[] {
    const s = this.storage;
    if (!s) return [];
    try {
      const raw = s.getItem(viewRecordsKey(listKey));
      if (!raw) return [];
      const parsed = JSON.parse(raw);
      // Normalize each stored view to the full shape so legacy records (saved
      // before a slice like columnSizing existed) compare/apply cleanly.
      return Array.isArray(parsed)
        ? (parsed as SavedViewRecord[]).map((r) => ({ ...r, view: normalizeView(r.view) }))
        : [];
    } catch {
      return [];
    }
  }

  private writeRecords(listKey: string, records: SavedViewRecord[]): void {
    const s = this.storage;
    if (!s) throw new ViewStorageError(viewStorageErrorMessages.unavailable);
    try {
      s.setItem(viewRecordsKey(listKey), JSON.stringify(records));
    } catch {
      throw new ViewStorageError(viewStorageErrorMessages.saveFailed);
    }
  }

  async list(listKey: string): Promise<SavedViewRecord[]> {
    return this.readRecords(listKey);
  }

  async get(listKey: string, id: string): Promise<SavedViewRecord | null> {
    return this.readRecords(listKey).find((r) => r.id === id) ?? null;
  }

  async create(listKey: string, name: string, view: SavedView): Promise<SavedViewRecord> {
    const records = this.readRecords(listKey);
    const ts = nowIso();
    const record: SavedViewRecord = {
      id: newId(),
      listKey,
      name: normalizeViewName(name),
      view,
      isDefault: false,
      createdAt: ts,
      updatedAt: ts,
    };
    records.push(record);
    this.writeRecords(listKey, records);
    return record;
  }

  async update(
    listKey: string,
    id: string,
    patch: Partial<Pick<SavedViewRecord, 'name' | 'view'>>,
  ): Promise<SavedViewRecord> {
    const records = this.readRecords(listKey);
    const idx = records.findIndex((r) => r.id === id);
    if (idx === -1) throw new ViewStorageError(viewStorageErrorMessages.viewNotFound);
    const next: SavedViewRecord = {
      ...records[idx],
      ...(patch.name !== undefined ? { name: normalizeViewName(patch.name) } : {}),
      ...(patch.view !== undefined ? { view: patch.view } : {}),
      updatedAt: nowIso(),
    };
    records[idx] = next;
    this.writeRecords(listKey, records);
    return next;
  }

  async remove(listKey: string, id: string): Promise<void> {
    const records = this.readRecords(listKey).filter((r) => r.id !== id);
    this.writeRecords(listKey, records);
    if ((await this.getActiveId(listKey)) === id) await this.setActiveId(listKey, null);
  }

  async getDefault(listKey: string): Promise<SavedViewRecord | null> {
    return this.readRecords(listKey).find((r) => r.isDefault) ?? null;
  }

  async setDefault(listKey: string, id: string | null): Promise<void> {
    const ts = nowIso();
    const records = this.readRecords(listKey).map((r) => {
      const isDefault = id != null && r.id === id;
      // Bump updatedAt only for records whose default flag actually changed.
      return isDefault === r.isDefault ? r : { ...r, isDefault, updatedAt: ts };
    });
    this.writeRecords(listKey, records);
  }

  async getActiveId(listKey: string): Promise<string | null> {
    const s = this.storage;
    if (!s) return null;
    try {
      return s.getItem(viewActiveKey(listKey));
    } catch {
      return null;
    }
  }

  async setActiveId(listKey: string, id: string | null): Promise<void> {
    const s = this.storage;
    if (!s) throw new ViewStorageError(viewStorageErrorMessages.unavailable);
    try {
      if (id == null) s.removeItem(viewActiveKey(listKey));
      else s.setItem(viewActiveKey(listKey), id);
    } catch {
      throw new ViewStorageError(viewStorageErrorMessages.saveActiveFailed);
    }
  }
}

/** Default store used by the picker when none is injected. */
export const localStorageViewStore: ViewStore = new LocalStorageViewStore();
