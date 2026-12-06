import { EvidenceBatchSchema, MAX_GEOFENCE_EVENTS_PER_BATCH, MAX_SAMPLES_PER_BATCH } from '@cpm/shared';

import { ApiError, type StudentApi } from '@/api';

import { deleteUploaded, discardChunk, nextChunk } from './queue';

export interface FlushResult {
  batches: number;
  accepted: number;
  /** True when something is still queued (offline or a server error); try again later. */
  remaining: boolean;
}

/**
 * Sends queued evidence in EvidenceBatch chunks (D12). Uploads are idempotent on the server, so a
 * chunk is deleted only after the server acknowledged it; a lost response just re-sends it.
 */
export async function flushEvidence(api: StudentApi, token: string, maxBatches = 20): Promise<FlushResult> {
  let batches = 0;
  let accepted = 0;
  for (let i = 0; i < maxBatches; i += 1) {
    const chunk = await nextChunk(MAX_SAMPLES_PER_BATCH, MAX_GEOFENCE_EVENTS_PER_BATCH);
    if (!chunk) return { batches, accepted, remaining: false };
    const parsed = EvidenceBatchSchema.safeParse({
      sessionId: chunk.sessionId,
      samples: chunk.samples,
      geofenceEvents: chunk.geofenceEvents,
    });
    if (!parsed.success) {
      // Malformed rows can never become valid; drop them rather than block the queue.
      await discardChunk(chunk);
      continue;
    }
    try {
      const result = await api.uploadEvidence(token, parsed.data);
      await deleteUploaded(chunk);
      batches += 1;
      accepted += result.samples.accepted + result.geofenceEvents.accepted;
    } catch (error) {
      if (error instanceof ApiError && error.code === 'invalid-request') {
        await discardChunk(chunk);
        continue;
      }
      return { batches, accepted, remaining: true };
    }
  }
  return { batches, accepted, remaining: true };
}
