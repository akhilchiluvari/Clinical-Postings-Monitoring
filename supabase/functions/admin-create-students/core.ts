/**
 * Admin-only bulk account creation (D14). Every row is validated first; if any row is wrong,
 * nothing is created and every problem is returned (missing/invalid fields, duplicate roll
 * numbers in the list or already in the database, unknown or inactive batch, custom fields not
 * matching custom_field_definitions). Then, per student: an auth user with a synthetic login
 * email (see _shared/login.ts) and a one-time temporary password, and the `students` row.
 * Temporary passwords are returned once and never stored in plain text.
 *
 * Not atomic across students (Auth and PostgREST are separate services): a failure on one row
 * rolls back that row's auth user and is reported under `failed`; the others stay created.
 */
import { z } from 'zod';
import { IsoDateSchema, RollNumberSchema, UuidSchema } from '@cpm/shared';
import { generateTemporaryPassword, rollNumberToEmail } from '../_shared/login.ts';

/** Placeholder cap so one request stays well inside the Edge Function time limit. */
export const MAX_STUDENTS_PER_REQUEST = 200;

const optionalText = (max: number) => z.string().trim().min(1).max(max).nullish();

/**
 * Request contract. Not in packages/shared/src/api.ts yet; it should move there so the
 * dashboard validates with the same schema.
 */
export const NewStudentSchema = z.object({
  rollNumber: RollNumberSchema,
  name: z.string().trim().min(1).max(200),
  dob: IsoDateSchema,
  batchOrgUnitId: UuidSchema,
  gender: optionalText(32),
  mobile: optionalText(32),
  email: z.email().nullish(),
  guardianName: optionalText(200),
  guardianRelationship: optionalText(100),
  guardianMobile: optionalText(32),
  customFields: z.record(z.string(), z.union([z.string(), z.number(), z.boolean(), z.null()])).optional(),
});
export type NewStudent = z.infer<typeof NewStudentSchema>;

export const CreateStudentsRequestSchema = z.object({
  students: z.array(NewStudentSchema).min(1).max(MAX_STUDENTS_PER_REQUEST),
});
export type CreateStudentsRequest = z.infer<typeof CreateStudentsRequestSchema>;

export interface RowError {
  index: number;
  rollNumber: string;
  field: string;
  message: string;
}

export type CreateStudentsResponse =
  | { status: 'invalid'; errors: RowError[] }
  | {
    status: 'done';
    created: { index: number; rollNumber: string; studentId: string; loginEmail: string; temporaryPassword: string }[];
    failed: { index: number; rollNumber: string; message: string }[];
  };

export interface CustomFieldDefinition {
  key: string;
  label: string;
  field_type: 'text' | 'number' | 'date' | 'boolean' | 'select';
  options: unknown[] | null;
  required: boolean;
}

export interface CreateStudentsRepo {
  /** Lower-cased roll numbers among `lowerRollNumbers` that already exist. */
  existingRollNumbers(lowerRollNumbers: string[]): Promise<Set<string>>;
  /** Ids among `ids` that are active org units. */
  activeOrgUnitIds(ids: string[]): Promise<Set<string>>;
  activeCustomFields(): Promise<CustomFieldDefinition[]>;
  /** Returns the new auth user id. */
  createAuthUser(email: string, password: string, rollNumber: string): Promise<string>;
  deleteAuthUser(userId: string): Promise<void>;
  /** Returns the new students.id. */
  insertStudent(student: NewStudent, userId: string): Promise<string>;
}

function selectOptionValues(options: unknown[] | null): string[] {
  return (options ?? []).map((o) =>
    typeof o === 'object' && o !== null && 'value' in o ? String((o as { value: unknown }).value) : String(o)
  );
}

export function validateCustomFields(
  values: NewStudent['customFields'],
  definitions: readonly CustomFieldDefinition[],
): { field: string; message: string }[] {
  const errors: { field: string; message: string }[] = [];
  const given = values ?? {};
  const byKey = new Map(definitions.map((d) => [d.key, d]));
  for (const key of Object.keys(given)) {
    if (!byKey.has(key)) errors.push({ field: `customFields.${key}`, message: `Unknown custom field "${key}".` });
  }
  for (const def of definitions) {
    const value = given[def.key];
    const field = `customFields.${def.key}`;
    if (value === undefined || value === null || value === '') {
      if (def.required) errors.push({ field, message: `${def.label} is required.` });
      continue;
    }
    const ok = def.field_type === 'text'
      ? typeof value === 'string'
      : def.field_type === 'number'
      ? typeof value === 'number' && Number.isFinite(value)
      : def.field_type === 'boolean'
      ? typeof value === 'boolean'
      : def.field_type === 'date'
      ? typeof value === 'string' && IsoDateSchema.safeParse(value).success
      : selectOptionValues(def.options).includes(String(value));
    if (!ok) errors.push({ field, message: `${def.label} must be a valid ${def.field_type}.` });
  }
  return errors;
}

export async function createStudents(
  request: CreateStudentsRequest,
  repo: CreateStudentsRepo,
  newPassword: () => string = () => generateTemporaryPassword(),
): Promise<CreateStudentsResponse> {
  const errors: RowError[] = [];
  const rows = request.students;
  const lower = rows.map((s) => s.rollNumber.toLowerCase());

  const firstIndex = new Map<string, number>();
  lower.forEach((roll, index) => {
    const first = firstIndex.get(roll);
    if (first === undefined) firstIndex.set(roll, index);
    else {
      errors.push({
        index,
        rollNumber: rows[index]!.rollNumber,
        field: 'rollNumber',
        message: `Duplicate roll number (also row ${first + 1}).`,
      });
    }
  });

  const [existing, units, definitions] = await Promise.all([
    repo.existingRollNumbers([...new Set(lower)]),
    repo.activeOrgUnitIds([...new Set(rows.map((s) => s.batchOrgUnitId.toLowerCase()))]),
    repo.activeCustomFields(),
  ]);
  rows.forEach((s, index) => {
    if (existing.has(lower[index]!)) {
      errors.push({ index, rollNumber: s.rollNumber, field: 'rollNumber', message: 'Roll number already exists.' });
    }
    if (!units.has(s.batchOrgUnitId.toLowerCase())) {
      errors.push({ index, rollNumber: s.rollNumber, field: 'batchOrgUnitId', message: 'Unknown or inactive batch.' });
    }
    for (const e of validateCustomFields(s.customFields, definitions)) {
      errors.push({ index, rollNumber: s.rollNumber, ...e });
    }
  });
  if (errors.length > 0) return { status: 'invalid', errors: errors.sort((a, b) => a.index - b.index) };

  const created: Extract<CreateStudentsResponse, { status: 'done' }>['created'] = [];
  const failed: Extract<CreateStudentsResponse, { status: 'done' }>['failed'] = [];
  for (const [index, student] of rows.entries()) {
    const loginEmail = rollNumberToEmail(student.rollNumber);
    const temporaryPassword = newPassword();
    let userId: string;
    try {
      userId = await repo.createAuthUser(loginEmail, temporaryPassword, student.rollNumber);
    } catch (error) {
      failed.push({ index, rollNumber: student.rollNumber, message: `Account not created: ${messageOf(error)}` });
      continue;
    }
    try {
      const studentId = await repo.insertStudent(student, userId);
      created.push({ index, rollNumber: student.rollNumber, studentId, loginEmail, temporaryPassword });
    } catch (error) {
      await repo.deleteAuthUser(userId).catch((e) => console.error('rollback auth user', userId, e));
      failed.push({ index, rollNumber: student.rollNumber, message: `Student not saved: ${messageOf(error)}` });
    }
  }
  return { status: 'done', created, failed };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
