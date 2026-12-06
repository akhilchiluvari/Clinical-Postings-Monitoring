import type { Repository } from './repository';
import { createSeed, type SeedData } from './seed';
import type { CollectionMap, CollectionName, Id } from './types';

// v3: added leaves and exceptionRequests.
const STORAGE_KEY = 'cpm.dashboard.mock.v3';
/** Small delay so loading states are visible and behave like a network call. */
const LATENCY_MS = 120;

function wait() {
  return new Promise((resolve) => setTimeout(resolve, LATENCY_MS));
}

function newId(): Id {
  return crypto.randomUUID();
}

/** Mock repository that keeps every collection in one localStorage entry. */
export function createLocalRepository(): Repository {
  let data: SeedData = load();

  function load(): SeedData {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      try {
        return { ...createSeed(), ...(JSON.parse(raw) as Partial<SeedData>) };
      } catch {
        // Corrupt entry: fall through to a fresh seed.
      }
    }
    const seed = createSeed();
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
    return seed;
  }

  function save() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
  }

  function rows<K extends CollectionName>(collection: K): CollectionMap[K][] {
    return data[collection] as CollectionMap[K][];
  }

  function setRows<K extends CollectionName>(collection: K, next: CollectionMap[K][]) {
    data = { ...data, [collection]: next };
    save();
  }

  return {
    async list(collection) {
      await wait();
      return structuredClone(rows(collection));
    },
    async get(collection, id) {
      await wait();
      const row = rows(collection).find((r) => r.id === id);
      return row ? structuredClone(row) : null;
    },
    async create(collection, input) {
      await wait();
      const row = { ...structuredClone(input), id: newId() } as CollectionMap[typeof collection];
      setRows(collection, [...rows(collection), row]);
      return structuredClone(row);
    },
    async update(collection, id, patch) {
      await wait();
      const current = rows(collection);
      const index = current.findIndex((r) => r.id === id);
      const existing = current[index];
      if (!existing) throw new Error(`${collection}: no row with id ${id}`);
      const updated = { ...existing, ...structuredClone(patch), id } as CollectionMap[typeof collection];
      const next = [...current];
      next[index] = updated;
      setRows(collection, next);
      return structuredClone(updated);
    },
    async remove(collection, ids) {
      await wait();
      const drop = new Set(ids);
      setRows(
        collection,
        rows(collection).filter((r) => !drop.has(r.id)),
      );
    },
    async reset() {
      await wait();
      data = createSeed();
      save();
    },
  };
}
