import { assert, assertEquals } from '@std/assert';
import { IDS } from '../_shared/test_fixtures.ts';
import {
  createStudents,
  type CreateStudentsRepo,
  CreateStudentsRequestSchema,
  type CustomFieldDefinition,
  type NewStudent,
} from './core.ts';

function fakeRepo(
  opts: { existing?: string[]; units?: string[]; fields?: CustomFieldDefinition[]; failInsertFor?: string } = {},
) {
  const state = { users: new Map<string, string>(), students: [] as NewStudent[], deleted: [] as string[] };
  let n = 0;
  const repo: CreateStudentsRepo = {
    existingRollNumbers: (rolls) => Promise.resolve(new Set(rolls.filter((r) => (opts.existing ?? []).includes(r)))),
    activeOrgUnitIds: (ids) => Promise.resolve(new Set(ids.filter((id) => (opts.units ?? [IDS.batch]).includes(id)))),
    activeCustomFields: () => Promise.resolve(opts.fields ?? []),
    createAuthUser: (email, password) => {
      const id = `user-${++n}`;
      state.users.set(id, `${email}:${password}`);
      return Promise.resolve(id);
    },
    deleteAuthUser: (id) => {
      state.deleted.push(id);
      state.users.delete(id);
      return Promise.resolve();
    },
    insertStudent: (s) => {
      if (s.rollNumber === opts.failInsertFor) return Promise.reject(new Error('boom'));
      state.students.push(s);
      return Promise.resolve(`student-${state.students.length}`);
    },
  };
  return { repo, state };
}

const row = (rollNumber: string, over: Partial<NewStudent> = {}) => ({
  rollNumber,
  name: 'Placeholder Student',
  dob: '2004-01-01',
  batchOrgUnitId: IDS.batch,
  ...over,
});

Deno.test('creates accounts and returns temporary passwords once', async () => {
  const { repo, state } = fakeRepo();
  const req = CreateStudentsRequestSchema.parse({ students: [row('PH-001'), row('PH-002')] });
  const res = await createStudents(req, repo, () => 'Temp1234abcd');
  assert(res.status === 'done');
  assertEquals(res.created.map((c) => [c.rollNumber, c.loginEmail, c.temporaryPassword]), [
    ['PH-001', 'ph-001@students.invalid', 'Temp1234abcd'],
    ['PH-002', 'ph-002@students.invalid', 'Temp1234abcd'],
  ]);
  assertEquals(state.students.length, 2);
});

Deno.test('any invalid row: nothing is created, every problem reported', async () => {
  const { repo, state } = fakeRepo({
    existing: ['ph-009'],
    fields: [{ key: 'blood_group', label: 'Blood group', field_type: 'select', options: ['A+', 'B+'], required: true }],
  });
  const req = CreateStudentsRequestSchema.parse({
    students: [
      row('PH-001', { customFields: { blood_group: 'A+' } }),
      row('ph-001', { customFields: { blood_group: 'A+' } }),
      row('PH-009', { customFields: { blood_group: 'Z' } }),
      row('PH-010', { batchOrgUnitId: IDS.otherBatch, customFields: { unknown_key: 'x' } }),
    ],
  });
  const res = await createStudents(req, repo);
  assert(res.status === 'invalid');
  assertEquals(res.errors.map((e) => `${e.index}:${e.field}`), [
    '1:rollNumber',
    '2:rollNumber',
    '2:customFields.blood_group',
    '3:batchOrgUnitId',
    '3:customFields.unknown_key',
    '3:customFields.blood_group',
  ]);
  assertEquals(state.users.size, 0);
});

Deno.test('a failed student insert rolls back its auth user only', async () => {
  const { repo, state } = fakeRepo({ failInsertFor: 'PH-002' });
  const req = CreateStudentsRequestSchema.parse({ students: [row('PH-001'), row('PH-002')] });
  const res = await createStudents(req, repo);
  assert(res.status === 'done');
  assertEquals(res.created.length, 1);
  assertEquals(res.failed.map((f) => f.rollNumber), ['PH-002']);
  assertEquals(state.deleted, ['user-2']);
});

Deno.test('request schema rejects bad rows', () => {
  assert(!CreateStudentsRequestSchema.safeParse({ students: [] }).success);
  assert(!CreateStudentsRequestSchema.safeParse({ students: [row('X', { dob: '2004-13-01' })] }).success);
  assert(!CreateStudentsRequestSchema.safeParse({ students: [row('X', { batchOrgUnitId: 'nope' })] }).success);
});
