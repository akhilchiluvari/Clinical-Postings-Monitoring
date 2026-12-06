import { assertEquals, assertRejects } from '@std/assert';
import type { EvidenceBatch } from '@cpm/shared';
import { HttpError } from '../_shared/http.ts';
import { IDS } from '../_shared/test_fixtures.ts';
import {
  type EvidenceRepo,
  type GeofenceInsert,
  type SampleInsert,
  type SessionWindow,
  uploadEvidence,
} from './core.ts';

const SESSION: SessionWindow = {
  id: IDS.session,
  student_id: IDS.student,
  site_id: IDS.site,
  tracking_from: '2026-12-07T03:15:00.000Z',
  tracking_until: '2026-12-07T10:45:00.000Z',
  check_out_at: null,
};

function fakeRepo(session: SessionWindow | null, storedSampleTimes: string[] = []) {
  const stored = new Set(storedSampleTimes);
  const state = { samples: [] as SampleInsert[], events: [] as GeofenceInsert[] };
  const repo: EvidenceRepo = {
    studentIdForUser: () => Promise.resolve(IDS.student),
    getSession: () => Promise.resolve(session),
    existingSiteIds: (ids) => Promise.resolve(new Set(ids.filter((id) => id === IDS.site))),
    insertSamples: (rows) => {
      const fresh = rows.filter((r) => !stored.has(r.recorded_at));
      fresh.forEach((r) => stored.add(r.recorded_at));
      state.samples.push(...fresh);
      return Promise.resolve(fresh.length);
    },
    insertGeofenceEvents: (rows) => {
      state.events.push(...rows);
      return Promise.resolve(rows.length);
    },
  };
  return { repo, state };
}

const sample = (recordedAt: string) => ({
  recordedAt,
  latitude: 0.001,
  longitude: 0.001,
  accuracyMeters: 10,
  mocked: false,
});
const now = () => Date.parse('2026-12-07T06:00:00.000Z');

Deno.test('counts accepted, duplicates (batch and stored) and outside-window', async () => {
  const { repo, state } = fakeRepo(SESSION, ['2026-12-07T04:00:00.000Z']);
  const batch: EvidenceBatch = {
    sessionId: IDS.session,
    samples: [
      sample('2026-12-07T04:00:00Z'), // already stored (different spelling, same instant)
      sample('2026-12-07T04:05:00.000Z'),
      sample('2026-12-07T04:05:00.000Z'), // repeated in batch
      sample('2026-12-07T03:00:00.000Z'), // before tracking_from
      sample('2026-12-07T11:00:00.000Z'), // after tracking_until
    ],
    geofenceEvents: [
      { occurredAt: '2026-12-07T04:01:00.000Z', type: 'enter', regionId: IDS.site },
      { occurredAt: '2026-12-07T04:01:00.000Z', type: 'exit', regionId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' },
    ],
  };
  const res = await uploadEvidence(IDS.user, batch, repo, now);
  assertEquals(res.samples, { accepted: 1, duplicates: 2, outsideWindow: 2 });
  assertEquals(res.geofenceEvents, { accepted: 2, duplicates: 0, outsideWindow: 0 });
  assertEquals(state.events.map((e) => e.site_id), [IDS.site, null]);
  assertEquals(res.serverTime, '2026-12-07T06:00:00.000Z');
});

Deno.test('nothing after check-out is stored', async () => {
  const { repo } = fakeRepo({ ...SESSION, check_out_at: '2026-12-07T05:00:00.000Z' });
  const res = await uploadEvidence(
    IDS.user,
    {
      sessionId: IDS.session,
      samples: [sample('2026-12-07T04:59:00.000Z'), sample('2026-12-07T05:01:00.000Z')],
      geofenceEvents: [],
    },
    repo,
    now,
  );
  assertEquals(res.samples, { accepted: 1, duplicates: 0, outsideWindow: 1 });
});

Deno.test("someone else's session is not found", async () => {
  const { repo } = fakeRepo({ ...SESSION, student_id: 'other' });
  await assertRejects(
    () =>
      uploadEvidence(
        IDS.user,
        { sessionId: IDS.session, samples: [sample('2026-12-07T04:00:00.000Z')], geofenceEvents: [] },
        repo,
        now,
      ),
    HttpError,
  );
});
