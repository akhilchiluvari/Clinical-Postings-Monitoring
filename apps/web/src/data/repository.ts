import type { CollectionMap, CollectionName, Id } from './types';

/**
 * The only thing the UI knows about storage. Today it is backed by localStorage
 * (`local-repository.ts`); swapping to Supabase means writing another implementation of this
 * interface and changing the one line in `index.ts` that picks it.
 */
export interface Repository {
  list<K extends CollectionName>(collection: K): Promise<CollectionMap[K][]>;
  get<K extends CollectionName>(collection: K, id: Id): Promise<CollectionMap[K] | null>;
  create<K extends CollectionName>(
    collection: K,
    input: Omit<CollectionMap[K], 'id'>,
  ): Promise<CollectionMap[K]>;
  update<K extends CollectionName>(
    collection: K,
    id: Id,
    patch: Partial<Omit<CollectionMap[K], 'id'>>,
  ): Promise<CollectionMap[K]>;
  remove<K extends CollectionName>(collection: K, ids: Id[]): Promise<void>;
  /** Development only: restore the placeholder seed data. */
  reset(): Promise<void>;
}
