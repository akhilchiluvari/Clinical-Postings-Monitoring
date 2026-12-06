import { assert, assertEquals } from '@std/assert';
import type { CheckInRequest } from '@cpm/shared';
import { wardQrPayload } from '../_shared/qr.ts';
import type { PostingRow, StudentRow } from '../_shared/rows.ts';
import { fakePresenceRepo } from '../_shared/test_presence.ts';
import {
  dayTemplate,
  FAR_OUTSIDE,
  IDS,
  INSIDE,
  ist,
  posting,
  siteRow,
  SQUARE,
  student,
} from '../_shared/test_fixtures.ts';
import { encodeEwkbHex } from '../_shared/geometry.ts';
import {
  type ActiveConsent,
  checkIn,
  type CheckInRepo,
  matchShift,
  type NewSession,
  type OpenSession,
  type ScheduleContext,
} from './core.ts';

const MONDAY = '2026-12-07';
const WARD = { id: IDS.ward, site_id: IDS.site, qr_secret: 'test-secret', qr_period_seconds: 30 };
const CONFIG = { maxAccuracyMeters: 100 };

function ctx(over: Partial<ScheduleContext> = {}): ScheduleContext {
  return {
    ancestry: [IDS.batch, IDS.university],
    postings: [posting()],
    templates: [dayTemplate()],
    holidays: [],
    leaves: [],
    ...over,
  };
}

function fakeRepo(opts: {
  student?: StudentRow;
  installs?: string[];
  consents?: ActiveConsent[];
  schedule?: ScheduleContext;
  open?: OpenSession | null;
  alternate?: { exceptionId: string; siteId: string | null; boundary: unknown; marginMeters: number | null }[];
} = {}) {
  const state = { inserted: [] as NewSession[], closed: [] as [string, string][], open: opts.open ?? null };
  const repo: CheckInRepo = {
    ...fakePresenceRepo({
      student: opts.student ?? student(),
      activeInstalls: opts.installs ?? [IDS.install],
      sites: [siteRow()],
      wards: [WARD],
    }),
    activeConsents: () => Promise.resolve(opts.consents ?? [{ givenByGuardian: false, versionCurrent: true }]),
    loadSchedule: () => Promise.resolve(opts.schedule ?? ctx()),
    getOpenSession: () => Promise.resolve(state.open),
    closeStaleSession: (id, at) => {
      state.closed.push([id, at]);
      state.open = null;
      return Promise.resolve();
    },
    activeSiteIds: () => Promise.resolve([IDS.site]),
    alternatePlaces: () => Promise.resolve(opts.alternate ?? []),
    insertSession: (s) => {
      if (state.open) return Promise.resolve(null);
      state.inserted.push(s);
      return Promise.resolve({ id: IDS.session });
    },
  };
  return { repo, state };
}

const request = (over: Partial<CheckInRequest> = {}): CheckInRequest => ({
  postingId: IDS.batchPosting,
  installId: IDS.install,
  clientTime: '2026-12-07T03:00:00.000Z',
  position: INSIDE,
  accuracyMeters: 10,
  mocked: false,
  ...over,
});

const at = (hhmm: string, date = MONDAY) => () => ist(date, hhmm);

Deno.test('accepted inside the site during the shift; tracking window = shift +/- margin', async () => {
  const { repo, state } = fakeRepo();
  const res = await checkIn(IDS.user, request(), repo, CONFIG, at('09:05'));
  assertEquals(res, {
    status: 'accepted',
    sessionId: IDS.session,
    serverTime: '2026-12-07T03:35:00.000Z',
    trackingFrom: '2026-12-07T03:15:00.000Z', // 08:45 IST
    trackingUntil: '2026-12-07T10:45:00.000Z', // 16:15 IST
  });
  const s = state.inserted[0]!;
  assertEquals([s.shift_date, s.site_id, s.posting_id, s.scheduled_start], [
    MONDAY,
    IDS.site,
    IDS.batchPosting,
    '2026-12-07T03:30:00.000Z',
  ]);
  assertEquals(s.check_in_at, '2026-12-07T03:35:00.000Z'); // server time, not clientTime
});

Deno.test('check-in window opens at start - margin and closes at shift end', async () => {
  assertEquals((await checkIn(IDS.user, request(), fakeRepo().repo, CONFIG, at('08:45'))).status, 'accepted');
  const early = await checkIn(IDS.user, request(), fakeRepo().repo, CONFIG, at('08:44'));
  assertEquals(early.status === 'rejected' && early.reason, 'outside-shift-window');
  const late = await checkIn(IDS.user, request(), fakeRepo().repo, CONFIG, at('16:00'));
  assertEquals(late.status === 'rejected' && late.reason, 'outside-shift-window');
});

Deno.test('not scheduled: Sunday, holiday, unknown posting, personal posting overrides batch', async () => {
  const sunday = await checkIn(IDS.user, request(), fakeRepo().repo, CONFIG, at('10:00', '2026-12-13'));
  assertEquals(sunday.status === 'rejected' && sunday.reason, 'not-scheduled');
  const holiday = ctx({
    holidays: [{ id: 'h', date: MONDAY, name: 'PLACEHOLDER', scope: 'global', org_unit_id: null, hospital_id: null }],
  });
  const h = await checkIn(IDS.user, request(), fakeRepo({ schedule: holiday }).repo, CONFIG, at('10:00'));
  assertEquals(h.status === 'rejected' && h.reason, 'not-scheduled');
  const personal: PostingRow = posting({ id: IDS.personalPosting, org_unit_id: null, student_id: IDS.student });
  const both = ctx({ postings: [posting(), personal] });
  const viaBatch = await checkIn(IDS.user, request(), fakeRepo({ schedule: both }).repo, CONFIG, at('10:00'));
  assertEquals(viaBatch.status === 'rejected' && viaBatch.reason, 'not-scheduled');
  const viaPersonal = await checkIn(
    IDS.user,
    request({ postingId: IDS.personalPosting }),
    fakeRepo({ schedule: both }).repo,
    CONFIG,
    at('10:00'),
  );
  assertEquals(viaPersonal.status, 'accepted');
});

Deno.test('night shift: check-in after midnight belongs to the previous day', () => {
  const night = ctx({ templates: [dayTemplate({ start_time: '20:00:00', end_time: '08:00:00', days_of_week: [1] })] });
  const m = matchShift(night, IDS.student, IDS.batchPosting, ist('2026-12-08', '02:00'));
  assert(m.kind === 'ok');
  assertEquals(m.date, MONDAY);
});

Deno.test('rejections: device, mock, accuracy, consent, boundary', async () => {
  const reason = async (r: Promise<{ status: string; reason?: string }>) => {
    const x = await r;
    return x.status === 'rejected' ? x.reason : x.status;
  };
  assertEquals(
    await reason(checkIn(IDS.user, request(), fakeRepo({ installs: [IDS.otherInstall] }).repo, CONFIG, at('10:00'))),
    'device-not-bound',
  );
  assertEquals(
    await reason(checkIn(IDS.user, request({ mocked: true }), fakeRepo().repo, CONFIG, at('10:00'))),
    'mocked-location',
  );
  assertEquals(
    await reason(checkIn(IDS.user, request({ accuracyMeters: 500 }), fakeRepo().repo, CONFIG, at('10:00'))),
    'accuracy-too-low',
  );
  assertEquals(
    await reason(checkIn(IDS.user, request(), fakeRepo({ consents: [] }).repo, CONFIG, at('10:00'))),
    'consent-missing',
  );
  assertEquals(
    await reason(
      checkIn(
        IDS.user,
        request(),
        fakeRepo({ consents: [{ givenByGuardian: false, versionCurrent: false }] }).repo,
        CONFIG,
        at('10:00'),
      ),
    ),
    'consent-missing',
  );
  const minor = student({ dob: '2010-01-01' });
  assertEquals(
    await reason(checkIn(IDS.user, request(), fakeRepo({ student: minor }).repo, CONFIG, at('10:00'))),
    'consent-missing',
  );
  assertEquals(
    await reason(
      checkIn(
        IDS.user,
        request(),
        fakeRepo({ student: minor, consents: [{ givenByGuardian: true, versionCurrent: true }] }).repo,
        CONFIG,
        at('10:00'),
      ),
    ),
    'accepted',
  );
  assertEquals(
    await reason(checkIn(IDS.user, request({ position: FAR_OUTSIDE }), fakeRepo().repo, CONFIG, at('10:00'))),
    'outside-boundary',
  );
});

Deno.test('GPS margin: just outside the edge passes with enough accuracy radius', async () => {
  const edge = { latitude: 0.001, longitude: -0.0001 }; // ~11 m west of the boundary
  assertEquals(
    (await checkIn(IDS.user, request({ position: edge, accuracyMeters: 20 }), fakeRepo().repo, CONFIG, at('10:00')))
      .status,
    'accepted',
  );
  const r = await checkIn(
    IDS.user,
    request({ position: edge, accuracyMeters: 5 }),
    fakeRepo().repo,
    CONFIG,
    at('10:00'),
  );
  assertEquals(r.status === 'rejected' && r.reason, 'outside-boundary');
});

Deno.test('open session: resume it, or close it as timeout if its window has passed', async () => {
  const open = { id: 'open-1', check_in_at: '2026-12-07T03:35:00.000Z', tracking_until: '2026-12-07T10:45:00.000Z' };
  const r = await checkIn(IDS.user, request(), fakeRepo({ open }).repo, CONFIG, at('10:00'));
  assertEquals(r.status === 'rejected' && [r.reason, r.sessionId], ['already-checked-in', 'open-1']);
  const { repo, state } = fakeRepo({ open });
  const next = await checkIn(IDS.user, request(), repo, CONFIG, at('10:00', '2026-12-08'));
  assertEquals(next.status, 'accepted');
  assertEquals(state.closed, [['open-1', '2026-12-07T10:45:00.000Z']]);
});

Deno.test('ward QR: valid accepted, invalid rejected', async () => {
  const now = ist(MONDAY, '10:00');
  const good = await wardQrPayload(WARD, now);
  assertEquals(
    (await checkIn(IDS.user, request({ wardQr: good }), fakeRepo().repo, CONFIG, () => now)).status,
    'accepted',
  );
  const bad = await checkIn(
    IDS.user,
    request({ wardQr: good.slice(0, -2) + 'AA' }),
    fakeRepo().repo,
    CONFIG,
    () => now,
  );
  assertEquals(bad.status === 'rejected' && bad.reason, 'ward-qr-invalid');
});

Deno.test('approved exception with an ad-hoc boundary is an accepted place', async () => {
  const camp = SQUARE.map((p) => ({ latitude: p.latitude + 0.01, longitude: p.longitude + 0.01 }));
  const alternate = [{
    exceptionId: 'exc-1',
    siteId: null,
    boundary: encodeEwkbHex({ kind: 'polygon', rings: [camp] }),
    marginMeters: 25,
  }];
  const { repo, state } = fakeRepo({ alternate });
  const res = await checkIn(
    IDS.user,
    request({ position: { latitude: 0.011, longitude: 0.011 } }),
    repo,
    CONFIG,
    at('10:00'),
  );
  assertEquals(res.status, 'accepted');
  assertEquals([state.inserted[0]!.site_id, state.inserted[0]!.exception_id], [null, 'exc-1']);
});
