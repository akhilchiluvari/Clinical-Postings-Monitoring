import { assert, assertEquals, assertNotEquals } from '@std/assert';
import { ageOn, generateTemporaryPassword, rollNumberToEmail } from './login.ts';
import { encodeEwkbHex, parsePoint, parsePolygon, pointEwkt } from './geometry.ts';
import { effectivePosting } from './posting.ts';
import { verifyWardQr, wardQrPayload } from './qr.ts';
import { fixProblem, presenceConfigFromEnv } from './presence.ts';
import { isoDowToJs, toShiftTemplate } from './rows.ts';
import { localDate } from './time.ts';
import { dayTemplate, IDS, posting, SQUARE } from './test_fixtures.ts';
import { requireServiceCaller, safeEqual } from './auth.ts';
import { HttpError } from './http.ts';

Deno.test('rollNumberToEmail: lower-case, keeps safe chars, escapes the rest', () => {
  assertEquals(rollNumberToEmail(' 23N81A0501 '), '23n81a0501@students.invalid');
  assertEquals(rollNumberToEmail('MBBS/2024 07'), 'mbbs_2f2024_2007@students.invalid');
  assertEquals(rollNumberToEmail('a.b_c'), 'a_2eb_5fc@students.invalid');
  assertEquals(rollNumberToEmail('ABC-1'), rollNumberToEmail('abc-1'));
  assertEquals(rollNumberToEmail('é'), '_c3_a9@students.invalid');
});

Deno.test('generateTemporaryPassword: length, alphabet, letter and digit', () => {
  for (let i = 0; i < 200; i++) {
    const p = generateTemporaryPassword();
    assertEquals(p.length, 12);
    assert(/^[A-HJ-NP-Za-km-z2-9]+$/.test(p), p);
    assert(/[A-Za-z]/.test(p) && /[0-9]/.test(p), p);
  }
  assertNotEquals(generateTemporaryPassword(), generateTemporaryPassword());
});

Deno.test('ageOn', () => {
  assertEquals(ageOn('2008-12-07', '2026-12-06'), 17);
  assertEquals(ageOn('2008-12-06', '2026-12-06'), 18);
  assertEquals(ageOn('2004-01-01', '2026-12-06'), 22);
});

Deno.test('geometry: EWKB round trip for point and polygon, GeoJSON accepted', () => {
  const p = parsePoint(encodeEwkbHex({ kind: 'point', point: { latitude: 17.4, longitude: 78.5 } }));
  assertEquals(p, { latitude: 17.4, longitude: 78.5 });
  // Hand-checked hex for SRID=4326;POINT(1 2)
  assertEquals(parsePoint('0101000020E6100000000000000000F03F0000000000000040'), { latitude: 2, longitude: 1 });
  const ring = parsePolygon(encodeEwkbHex({ kind: 'polygon', rings: [SQUARE] }));
  assertEquals(ring.length, 4); // closing vertex dropped
  assertEquals(parsePolygon({ type: 'Polygon', coordinates: [[[0, 0], [1, 0], [1, 1], [0, 0]]] }).length, 3);
  assertEquals(pointEwkt({ latitude: 2, longitude: 1 }), 'SRID=4326;POINT(1 2)');
});

Deno.test('effectivePosting: personal beats batch, nearer unit beats ancestor, date range respected', () => {
  const ancestry = [IDS.batch, IDS.university];
  const uni = posting({ id: 'p-uni', org_unit_id: IDS.university });
  const batch = posting({ id: 'p-batch' });
  const personal = posting({ id: 'p-me', org_unit_id: null, student_id: IDS.student });
  const someoneElse = posting({ id: 'p-other', org_unit_id: null, student_id: 'x' });
  assertEquals(effectivePosting([uni, batch, personal, someoneElse], IDS.student, ancestry, '2026-12-05')?.id, 'p-me');
  assertEquals(effectivePosting([uni, batch], IDS.student, ancestry, '2026-12-05')?.id, 'p-batch');
  assertEquals(effectivePosting([uni], IDS.student, ancestry, '2026-12-05')?.id, 'p-uni');
  assertEquals(effectivePosting([batch], IDS.student, ancestry, '2027-01-01'), null);
  const newer = posting({ id: 'p-batch-2', created_at: '2026-11-25T00:00:00.000Z' });
  assertEquals(effectivePosting([batch, newer], IDS.student, ancestry, '2026-12-05')?.id, 'p-batch-2');
});

Deno.test('ward QR: current and previous step accepted, others refused', async () => {
  const ward = { id: IDS.ward, qr_secret: 'test-secret', qr_period_seconds: 30 };
  const t = Date.parse('2026-12-07T04:00:00Z');
  const payload = await wardQrPayload(ward, t);
  assertEquals(await verifyWardQr(payload, [ward], t), IDS.ward);
  assertEquals(await verifyWardQr(payload, [ward], t + 30_000), IDS.ward);
  assertEquals(await verifyWardQr(payload, [ward], t + 61_000), null);
  assertEquals(await verifyWardQr(payload, [{ ...ward, qr_secret: 'other' }], t), null);
  assertEquals(await verifyWardQr('garbage', [ward], t), null);
});

Deno.test('fix checks and config', () => {
  const cfg = presenceConfigFromEnv(() => undefined);
  assertEquals(cfg.maxAccuracyMeters, 100);
  assertEquals(presenceConfigFromEnv(() => 'off').maxAccuracyMeters, null);
  const fix = { position: { latitude: 0, longitude: 0 }, accuracyMeters: 20, mocked: false };
  assertEquals(fixProblem(fix, cfg), null);
  assertEquals(fixProblem({ ...fix, mocked: true }, cfg), 'mocked-location');
  assertEquals(fixProblem({ ...fix, accuracyMeters: 150 }, cfg), 'accuracy-too-low');
  assertEquals(fixProblem({ ...fix, accuracyMeters: null }, cfg), null);
});

Deno.test('template mapping: ISO weekdays to 0=Sunday, HH:MM', () => {
  assertEquals(isoDowToJs(7), 0);
  assertEquals(isoDowToJs(1), 1);
  const t = toShiftTemplate(dayTemplate({ days_of_week: [6, 7] }));
  assertEquals(t.daysOfWeek, [6, 0]);
  assertEquals([t.startTime, t.endTime], ['09:00', '16:00']);
});

Deno.test('localDate in IST', () => {
  assertEquals(localDate(Date.parse('2026-12-06T19:00:00Z'), 'Asia/Kolkata'), '2026-12-07');
  assertEquals(localDate(Date.parse('2026-12-06T18:00:00Z'), 'Asia/Kolkata'), '2026-12-06');
});

Deno.test('requireServiceCaller', () => {
  const req = (headers: Record<string, string>) => new Request('http://x', { method: 'POST', headers });
  requireServiceCaller(req({ authorization: 'Bearer svc' }), 'svc', undefined);
  requireServiceCaller(req({ 'x-cron-secret': 'cron' }), 'svc', 'cron');
  let threw = false;
  try {
    requireServiceCaller(req({ authorization: 'Bearer user-jwt', 'x-cron-secret': 'cron' }), 'svc', undefined);
  } catch (e) {
    threw = e instanceof HttpError && e.status === 403;
  }
  assert(threw);
  assert(safeEqual('abc', 'abc') && !safeEqual('abc', 'abd') && !safeEqual('abc', 'ab'));
});
