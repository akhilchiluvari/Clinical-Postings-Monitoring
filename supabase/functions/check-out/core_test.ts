import { assertEquals } from '@std/assert';
import type { CheckOutRequest } from '@cpm/shared';
import { fakePresenceRepo } from '../_shared/test_presence.ts';
import { FAR_OUTSIDE, IDS, INSIDE, ist, siteRow, student } from '../_shared/test_fixtures.ts';
import { checkOut, type CheckOutRepo, type CloseSession, type SessionForCheckOut } from './core.ts';

const session = (over: Partial<SessionForCheckOut> = {}): SessionForCheckOut => ({
  id: IDS.session,
  student_id: IDS.student,
  posting_id: IDS.batchPosting,
  site_id: IDS.site,
  exception_id: null,
  check_in_at: '2026-12-07T03:35:00.000Z',
  check_out_at: null,
  ...over,
});

function fakeRepo(s: SessionForCheckOut | null) {
  const state = { closed: [] as CloseSession[] };
  const repo: CheckOutRepo = {
    ...fakePresenceRepo({ student: student(), activeInstalls: [IDS.install], sites: [siteRow()] }),
    getSession: () => Promise.resolve(s),
    exceptionPlace: () => Promise.resolve(null),
    postingWardId: () => Promise.resolve(IDS.ward),
    closeSession: (_id, c) => {
      state.closed.push(c);
      return Promise.resolve(true);
    },
  };
  return { repo, state };
}

const request = (over: Partial<CheckOutRequest> = {}): CheckOutRequest => ({
  sessionId: IDS.session,
  installId: IDS.install,
  clientTime: '2026-12-07T10:30:00.000Z',
  position: INSIDE,
  accuracyMeters: 10,
  mocked: false,
  ...over,
});
const now = () => ist('2026-12-07', '16:00');
const CONFIG = { maxAccuracyMeters: 100 };

Deno.test('check-out accepted with server time', async () => {
  const { repo, state } = fakeRepo(session());
  const res = await checkOut(IDS.user, request(), repo, CONFIG, now);
  assertEquals(res, { status: 'accepted', sessionId: IDS.session, serverTime: '2026-12-07T10:30:00.000Z' });
  assertEquals(state.closed[0]!.check_out_at, '2026-12-07T10:30:00.000Z');
  assertEquals(state.closed[0]!.check_out_reason, 'student');
});

Deno.test('check-out rejections', async () => {
  const reason = async (s: SessionForCheckOut | null, r: CheckOutRequest) => {
    const x = await checkOut(IDS.user, r, fakeRepo(s).repo, CONFIG, now);
    return x.status === 'rejected' ? x.reason : x.status;
  };
  assertEquals(await reason(null, request()), 'session-not-found');
  assertEquals(await reason(session({ student_id: 'someone-else' }), request()), 'session-not-found');
  assertEquals(await reason(session({ check_out_at: '2026-12-07T10:00:00.000Z' }), request()), 'already-checked-out');
  assertEquals(await reason(session(), request({ installId: IDS.otherInstall })), 'device-not-bound');
  assertEquals(await reason(session(), request({ mocked: true })), 'mocked-location');
  assertEquals(await reason(session(), request({ accuracyMeters: 1000 })), 'accuracy-too-low');
  assertEquals(await reason(session(), request({ position: FAR_OUTSIDE })), 'outside-boundary');
  assertEquals(await reason(session({ site_id: null }), request()), 'outside-boundary');
  assertEquals(await reason(session(), request({ wardQr: 'not-a-code' })), 'ward-qr-invalid');
});
