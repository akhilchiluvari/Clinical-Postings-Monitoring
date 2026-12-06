/**
 * First login (D13.6, D14): roll number + temporary password -> student's own password, and the
 * phone is bound to the account. Pure logic over a repository so it can be unit-tested.
 *
 * Rules:
 * - Unknown roll number, no account yet, or wrong password -> `invalid-credentials` (not told apart).
 * - Student not `active` -> `account-disabled` (only after the password checked out).
 * - This install was revoked for the student -> `device-revoked`.
 * - Not activated yet: the new password is set and `account_activated_at` stamped, then
 *     no active device           -> bind this one (`bound`)
 *     this install already active -> `bound` (idempotent retry)
 *     another device is active    -> rebinding request for the Placement Officer (`pending-approval`)
 * - Already activated (the "temporary password" field then holds the current password; the new
 *   password is ignored):
 *     this install is active      -> `already-activated`
 *     no active device            -> bind this one (`bound`), e.g. after the officer revoked the old phone
 *     another device is active    -> rebinding request (`pending-approval`)
 *   This makes first-login also the "I have a new phone" path until a dedicated function exists.
 */
import type { BindDeviceResponse, DeviceInfo, FirstLoginRequest } from '@cpm/shared';
import type { DeviceRow, StudentRow } from '../_shared/rows.ts';
import { iso } from '../_shared/time.ts';

export interface FirstLoginRepo {
  /** Case-insensitive exact match on roll_no. */
  findStudentByRollNumber(rollNumber: string): Promise<StudentRow | null>;
  /** The auth user's login email (source of truth, survives roll-number edits). */
  getLoginEmail(userId: string): Promise<string | null>;
  verifyPassword(email: string, password: string): Promise<boolean>;
  setPassword(userId: string, password: string): Promise<void>;
  markActivated(studentId: string, atIso: string): Promise<void>;
  listDevices(studentId: string): Promise<DeviceRow[]>;
  /** Inserts an active device. Returns null if another active device won a race (unique index). */
  insertActiveDevice(studentId: string, device: DeviceInfo, atIso: string): Promise<DeviceRow | null>;
  updateDeviceSeen(deviceId: string, device: DeviceInfo, atIso: string): Promise<void>;
  /** Replaces any pending request of the student with one for this device. */
  requestRebind(studentId: string, device: DeviceInfo, atIso: string): Promise<void>;
}

export async function firstLogin(
  request: FirstLoginRequest,
  repo: FirstLoginRepo,
  now: () => number,
): Promise<BindDeviceResponse> {
  const reject = (reason: Extract<BindDeviceResponse, { status: 'rejected' }>['reason']): BindDeviceResponse => ({
    status: 'rejected',
    reason,
    serverTime: iso(now()),
  });

  const student = await repo.findStudentByRollNumber(request.rollNumber);
  if (!student?.user_id) return reject('invalid-credentials');
  const email = await repo.getLoginEmail(student.user_id);
  if (!email || !(await repo.verifyPassword(email, request.temporaryPassword))) return reject('invalid-credentials');
  if (student.status !== 'active') return reject('account-disabled');

  const devices = await repo.listDevices(student.id);
  const installId = request.device.installId.toLowerCase();
  const active = devices.find((d) => d.status === 'active');
  const sameInstall = active?.device_key.toLowerCase() === installId;
  if (!sameInstall && devices.some((d) => d.status === 'revoked' && d.device_key.toLowerCase() === installId)) {
    return reject('device-revoked');
  }

  const at = iso(now());
  if (student.account_activated_at && sameInstall) return reject('already-activated');
  if (!student.account_activated_at) {
    await repo.setPassword(student.user_id, request.newPassword);
    await repo.markActivated(student.id, at);
  }

  if (active && sameInstall) {
    await repo.updateDeviceSeen(active.id, request.device, at);
    return { status: 'bound', deviceId: active.id, boundAt: iso(Date.parse(active.bound_at)), serverTime: at };
  }
  if (!active) {
    const bound = await repo.insertActiveDevice(student.id, { ...request.device, installId }, at);
    if (bound) return { status: 'bound', deviceId: bound.id, boundAt: iso(Date.parse(bound.bound_at)), serverTime: at };
    // Lost a race with another bind: fall through to a rebinding request.
  }
  await repo.requestRebind(student.id, { ...request.device, installId }, at);
  return { status: 'pending-approval', serverTime: at };
}
