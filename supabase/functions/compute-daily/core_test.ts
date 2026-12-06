import { assert, assertEquals } from '@std/assert';
import { encodeEwkbHex } from '../_shared/geometry.ts';
import { dayTemplate, IDS, ist, policyRow, posting, siteRow, student } from '../_shared/test_fixtures.ts';
import { buildDailyRows, computeDaily, type ComputeDailyRepo, type DayDataset, type SampleRow } from './core.ts';

const MONDAY = '2026-12-07';
const point = (latitude: number, longitude: number) => encodeEwkbHex({ kind: 'point', point: { latitude, longitude } });

/** A sample every 5 minutes from `from` to `to` (IST wall clock) at a position. */
function samples(from: string, to: string, lat = 0.001, lng = 0.001): SampleRow[] {
  const out: SampleRow[] = [];
  for (let t = ist(MONDAY, from); t <= ist(MONDAY, to); t += 5 * 60_000) {
    out.push({
      session_id: IDS.session,
      recorded_at: new Date(t).toISOString(),
      position: point(lat, lng),
      accuracy_m: 10,
      mocked: false,
    });
  }
  return out;
}

function dataset(over: Partial<DayDataset> = {}): DayDataset {
  return {
    students: [student()],
    orgUnits: [{ id: IDS.university, parent_id: null }, { id: IDS.batch, parent_id: IDS.university }],
    postings: [posting()],
    templates: [dayTemplate()],
    holidays: [],
    leaves: [],
    policies: [policyRow()],
    assignments: [{
      id: 'pa-1',
      policy_id: IDS.policy,
      target_type: 'org_unit',
      org_unit_id: IDS.university,
      hospital_id: null,
      posting_id: null,
      priority: 0,
    }],
    sites: [siteRow()],
    exceptionTypes: [],
    exceptions: [],
    sessions: [{
      id: IDS.session,
      student_id: IDS.student,
      posting_id: IDS.batchPosting,
      site_id: IDS.site,
      tracking_until: new Date(ist(MONDAY, '16:15')).toISOString(),
      check_in_at: new Date(ist(MONDAY, '08:55')).toISOString(),
      check_out_at: new Date(ist(MONDAY, '16:00')).toISOString(),
    }],
    samples: samples('08:55', '16:00'),
    checks: [],
    existing: [],
    ...over,
  };
}

const opts = { date: MONDAY, refreshPolicy: false, nowMs: ist('2026-12-08', '03:00') };

Deno.test('full day inside the site -> Full day, snapshot stored, session summarised', () => {
  const r = buildDailyRows(dataset(), opts);
  assertEquals(r.skipped, []);
  const row = r.rows[0]!;
  assertEquals([row.day_status, row.band_label, row.credit, row.percent_inside], ['scheduled', 'Full day', 1, 100]);
  assertEquals(row.scheduled_seconds, 7 * 3600 - 45 * 60); // 09:00-16:00 minus 45 min break
  assertEquals(row.review_status, 'none');
  assertEquals(row.policy_snapshot.policy.id, IDS.policy);
  assertEquals(row.policy_snapshot.source.level, 'orgUnit');
  assertEquals(r.summarisedSessionIds, [IDS.session]);
});

Deno.test('left at noon -> lower band; samples outside count against', () => {
  const s = [...samples('08:55', '12:00'), ...samples('12:05', '16:00', 0.01, 0.01)];
  const row = buildDailyRows(dataset({ samples: s }), opts).rows[0]!;
  assert(row.percent_inside! < 75, String(row.percent_inside));
  assertEquals([row.band_label, row.credit], ['Absent', 0]);
});

Deno.test('mock locations flag the day for review', () => {
  const s = samples('08:55', '16:00').map((x) => ({ ...x, mocked: true }));
  const row = buildDailyRows(dataset({ samples: s }), opts).rows[0]!;
  assert(row.flags.includes('mock-location'));
  assertEquals(row.review_status, 'pending');
});

Deno.test('existing snapshot is reused unless refreshPolicy', () => {
  const first = buildDailyRows(dataset(), opts).rows[0]!;
  const old = structuredClone(first.policy_snapshot);
  old.policy.bands = [{ label: 'Old full day', minPercent: 50, credit: 1 }];
  const ds = dataset({ existing: [{ student_id: IDS.student, policy_snapshot: old, review_status: 'resolved' }] });
  const reused = buildDailyRows(ds, opts).rows[0]!;
  assertEquals([reused.band_label, reused.review_status], ['Old full day', 'resolved']);
  const refreshed = buildDailyRows(ds, { ...opts, refreshPolicy: true }).rows[0]!;
  assertEquals(refreshed.band_label, 'Full day');
});

Deno.test('holiday, not posted, no policy', () => {
  const holiday = buildDailyRows(
    dataset({
      holidays: [{
        id: 'h',
        date: MONDAY,
        name: 'PLACEHOLDER',
        scope: 'hospital',
        org_unit_id: null,
        hospital_id: IDS.hospital,
      }],
    }),
    opts,
  );
  assertEquals([holiday.rows[0]!.day_status, holiday.rows[0]!.credit], ['holiday', null]);
  const notPosted = buildDailyRows(dataset({ postings: [] }), opts);
  assertEquals([notPosted.rows.length, notPosted.notPosted], [0, 1]);
  const noPolicy = buildDailyRows(dataset({ assignments: [] }), opts);
  assertEquals(noPolicy.skipped.map((s) => s.reason), ['no-policy']);
});

Deno.test('session never checked out is closed as timeout at tracking_until', () => {
  const ds = dataset();
  ds.sessions[0]!.check_out_at = null;
  const r = buildDailyRows(ds, opts);
  assertEquals(r.timeouts, [{ id: IDS.session, checkOutAt: ds.sessions[0]!.tracking_until }]);
});

Deno.test('verification checks: missed and failed counted and flagged', () => {
  const checks = [
    {
      id: 'c1',
      session_id: IDS.session,
      kind: 'selfie' as const,
      scheduled_at: new Date(ist(MONDAY, '10:00')).toISOString(),
      expires_at: new Date(ist(MONDAY, '10:10')).toISOString(),
      responded_at: null,
      outcome: 'pending' as const,
    },
    {
      id: 'c2',
      session_id: IDS.session,
      kind: 'selfie_qr' as const,
      scheduled_at: new Date(ist(MONDAY, '11:00')).toISOString(),
      expires_at: new Date(ist(MONDAY, '11:10')).toISOString(),
      responded_at: new Date(ist(MONDAY, '11:02')).toISOString(),
      outcome: 'failed' as const,
    },
  ];
  const row = buildDailyRows(dataset({ checks }), opts).rows[0]!;
  assertEquals([row.checks_scheduled, row.checks_missed, row.checks_failed, row.checks_passed], [2, 1, 1, 0]);
  assert(row.flags.includes('selfie-missed') && row.flags.includes('selfie-failed') && row.flags.includes('qr-failed'));
});

Deno.test('computeDaily wires load -> timeouts -> upsert -> summarise, default date', async () => {
  const calls: string[] = [];
  const repo: ComputeDailyRepo = {
    loadDataset: (date) => {
      calls.push(`load ${date}`);
      return Promise.resolve(dataset());
    },
    timeoutSessions: () => Promise.resolve(void calls.push('timeout')),
    upsertDailyRows: (rows) => Promise.resolve(void calls.push(`upsert ${rows.length}`)),
    markSummarised: (ids) => Promise.resolve(void calls.push(`summarise ${ids.length}`)),
  };
  const res = await computeDaily({}, repo, () => opts.nowMs, () => MONDAY);
  assertEquals(calls, [`load ${MONDAY}`, 'upsert 1', 'summarise 1']);
  assertEquals([res.written, res.sessionsSummarised], [1, 1]);
});
