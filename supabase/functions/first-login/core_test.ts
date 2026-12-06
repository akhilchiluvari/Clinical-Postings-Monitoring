import { assertEquals } from '@std/assert';
import type { DeviceInfo, FirstLoginRequest } from '@cpm/shared';
import type { DeviceRow, StudentRow } from '../_shared/rows.ts';
import { IDS, student } from '../_shared/test_fixtures.ts';
import { firstLogin, type FirstLoginRepo } from './core.ts';

const NOW = Date.parse('2026-12-06T04:00:00.000Z');

function fakeRepo(init: { student: StudentRow | null; password: string; devices?: DeviceRow[] }) {
  const state = {
    student: init.student,
    password: init.password,
    devices: [...(init.devices ?? [])],
    rebinds: [] as string[],
    activatedAt: null as string | null,
  };
  const repo: FirstLoginRepo = {
    findStudentByRollNumber: (roll) =>
      Promise.resolve(
        state.student && state.student.roll_no.toLowerCase() === roll.trim().toLowerCase() ? state.student : null,
      ),
    getLoginEmail: () => Promise.resolve('placeholder-001@students.invalid'),
    verifyPassword: (_e, p) => Promise.resolve(p === state.password),
    setPassword: (_u, p) => {
      state.password = p;
      return Promise.resolve();
    },
    markActivated: (_s, at) => {
      state.activatedAt = at;
      return Promise.resolve();
    },
    listDevices: () => Promise.resolve(state.devices),
    insertActiveDevice: (studentId, d: DeviceInfo, at) => {
      if (state.devices.some((x) => x.status === 'active')) return Promise.resolve(null);
      const row: DeviceRow = {
        id: IDS.device,
        student_id: studentId,
        device_key: d.installId,
        status: 'active',
        bound_at: at,
      };
      state.devices.push(row);
      return Promise.resolve(row);
    },
    updateDeviceSeen: () => Promise.resolve(),
    requestRebind: (_s, d) => {
      state.rebinds.push(d.installId);
      return Promise.resolve();
    },
  };
  return { repo, state };
}

const request = (over: Partial<FirstLoginRequest> = {}): FirstLoginRequest => ({
  rollNumber: 'placeholder-001',
  temporaryPassword: 'Temp1234abcd',
  newPassword: 'MyNewPass1',
  device: { installId: IDS.install, platform: 'android', model: 'Pixel', osVersion: '15', appVersion: '0.1.0' },
  ...over,
});

const now = () => NOW;
const fresh = () => student({ account_activated_at: null });

Deno.test('first login binds the device, sets password, stamps activation', async () => {
  const { repo, state } = fakeRepo({ student: fresh(), password: 'Temp1234abcd' });
  const res = await firstLogin(request(), repo, now);
  assertEquals(res.status, 'bound');
  assertEquals(state.password, 'MyNewPass1');
  assertEquals(state.activatedAt, '2026-12-06T04:00:00.000Z');
  assertEquals(state.devices.length, 1);
});

Deno.test('unknown roll number and wrong password are indistinguishable', async () => {
  const a = await firstLogin(
    request({ rollNumber: 'nope' }),
    fakeRepo({ student: fresh(), password: 'Temp1234abcd' }).repo,
    now,
  );
  const b = await firstLogin(
    request({ temporaryPassword: 'wrong' }),
    fakeRepo({ student: fresh(), password: 'Temp1234abcd' }).repo,
    now,
  );
  assertEquals(a, b);
  assertEquals(a, { status: 'rejected', reason: 'invalid-credentials', serverTime: '2026-12-06T04:00:00.000Z' });
  const noAccount = fakeRepo({ student: student({ user_id: null }), password: 'Temp1234abcd' });
  assertEquals((await firstLogin(request(), noAccount.repo, now)).status, 'rejected');
});

Deno.test('disabled account rejected after password check, password untouched', async () => {
  const { repo, state } = fakeRepo({
    student: student({ status: 'suspended', account_activated_at: null }),
    password: 'Temp1234abcd',
  });
  const res = await firstLogin(request(), repo, now);
  assertEquals(res.status === 'rejected' && res.reason, 'account-disabled');
  assertEquals(state.password, 'Temp1234abcd');
});

Deno.test('already activated on the same phone', async () => {
  const device: DeviceRow = {
    id: IDS.device,
    student_id: IDS.student,
    device_key: IDS.install,
    status: 'active',
    bound_at: '2026-11-01T00:00:00Z',
  };
  const { repo } = fakeRepo({ student: student(), password: 'Current123', devices: [device] });
  const res = await firstLogin(request({ temporaryPassword: 'Current123' }), repo, now);
  assertEquals(res.status === 'rejected' && res.reason, 'already-activated');
});

Deno.test('another active device -> rebinding request pending approval', async () => {
  const device: DeviceRow = {
    id: IDS.device,
    student_id: IDS.student,
    device_key: IDS.otherInstall,
    status: 'active',
    bound_at: '2026-11-01T00:00:00Z',
  };
  const { repo, state } = fakeRepo({ student: fresh(), password: 'Temp1234abcd', devices: [device] });
  const res = await firstLogin(request(), repo, now);
  assertEquals(res.status, 'pending-approval');
  assertEquals(state.rebinds, [IDS.install]);
  assertEquals(state.password, 'MyNewPass1'); // first login still completes
});

Deno.test('activated student on a new phone: rebinding request, password unchanged', async () => {
  const device: DeviceRow = {
    id: IDS.device,
    student_id: IDS.student,
    device_key: IDS.otherInstall,
    status: 'active',
    bound_at: '2026-11-01T00:00:00Z',
  };
  const { repo, state } = fakeRepo({ student: student(), password: 'Current123', devices: [device] });
  const res = await firstLogin(request({ temporaryPassword: 'Current123' }), repo, now);
  assertEquals(res.status, 'pending-approval');
  assertEquals(state.password, 'Current123');
});

Deno.test('revoked install is refused', async () => {
  const revoked: DeviceRow = {
    id: IDS.device,
    student_id: IDS.student,
    device_key: IDS.install,
    status: 'revoked',
    bound_at: '2026-11-01T00:00:00Z',
  };
  const { repo } = fakeRepo({ student: fresh(), password: 'Temp1234abcd', devices: [revoked] });
  const res = await firstLogin(request(), repo, now);
  assertEquals(res.status === 'rejected' && res.reason, 'device-revoked');
});

Deno.test('retry on the same phone after a successful bind is idempotent', async () => {
  const device: DeviceRow = {
    id: IDS.device,
    student_id: IDS.student,
    device_key: IDS.install,
    status: 'active',
    bound_at: '2026-12-06T03:59:00.000Z',
  };
  const { repo } = fakeRepo({ student: fresh(), password: 'Temp1234abcd', devices: [device] });
  const res = await firstLogin(request(), repo, now);
  assertEquals(res, {
    status: 'bound',
    deviceId: IDS.device,
    boundAt: '2026-12-06T03:59:00.000Z',
    serverTime: '2026-12-06T04:00:00.000Z',
  });
});
