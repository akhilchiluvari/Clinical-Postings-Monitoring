import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { repository } from './source';
import type { CollectionMap, CollectionName, Id } from './types';

export const queryKeys = {
  collection: (name: CollectionName) => ['collection', name] as const,
};

/** All rows of one collection. */
export function useCollection<K extends CollectionName>(name: K) {
  return useQuery({
    queryKey: queryKeys.collection(name),
    queryFn: () => repository.list(name),
  });
}

/** Create / update / remove for one collection; each invalidates that collection's list. */
export function useCollectionMutations<K extends CollectionName>(name: K) {
  const queryClient = useQueryClient();
  const invalidate = () => queryClient.invalidateQueries({ queryKey: queryKeys.collection(name) });

  const create = useMutation({
    mutationFn: (input: Omit<CollectionMap[K], 'id'>) => repository.create(name, input),
    onSuccess: invalidate,
  });
  const update = useMutation({
    mutationFn: ({ id, patch }: { id: Id; patch: Partial<Omit<CollectionMap[K], 'id'>> }) =>
      repository.update(name, id, patch),
    onSuccess: invalidate,
  });
  const remove = useMutation({
    mutationFn: (ids: Id[]) => repository.remove(name, ids),
    onSuccess: invalidate,
  });

  return { create, update, remove };
}

/** Deletes a hospital together with its sites and wards. */
export function useDeleteHospital() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (hospitalId: Id) => {
      const sites = (await repository.list('sites')).filter((s) => s.hospitalId === hospitalId);
      const siteIds = new Set(sites.map((s) => s.id));
      const wards = (await repository.list('wards')).filter((w) => siteIds.has(w.siteId));
      await repository.remove('wards', wards.map((w) => w.id));
      await repository.remove('sites', [...siteIds]);
      await repository.remove('hospitals', [hospitalId]);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['collection'] }),
  });
}

/** Deletes a site together with its wards. */
export function useDeleteSite() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (siteId: Id) => {
      const wards = (await repository.list('wards')).filter((w) => w.siteId === siteId);
      await repository.remove('wards', wards.map((w) => w.id));
      await repository.remove('sites', [siteId]);
    },
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['collection'] }),
  });
}

/** Restores the placeholder seed data (development only). */
export function useResetMockData() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: () => repository.reset(),
    onSuccess: () => queryClient.invalidateQueries(),
  });
}
