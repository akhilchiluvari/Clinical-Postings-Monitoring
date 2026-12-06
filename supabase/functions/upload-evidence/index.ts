/**
 * POST /functions/v1/upload-evidence   (verify_jwt = true; signed-in student)
 * Body: EvidenceBatch. Response: EvidenceBatchResult. 404 if the session isn't the caller's.
 */
import { EvidenceBatchSchema } from '@cpm/shared';
import { requireUserId } from '../_shared/auth.ts';
import { serviceClient } from '../_shared/clients.ts';
import { handler, json, readJson } from '../_shared/http.ts';
import { uploadEvidence } from './core.ts';
import { supabaseEvidenceRepo } from './db.ts';

Deno.serve(handler(async (req) => {
  const db = serviceClient();
  const userId = await requireUserId(req, db);
  const body = await readJson(req, EvidenceBatchSchema);
  return json(req, await uploadEvidence(userId, body, supabaseEvidenceRepo(db), Date.now));
}));
