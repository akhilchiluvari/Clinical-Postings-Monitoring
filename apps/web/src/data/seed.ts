/**
 * Placeholder data for the mock repository. Every name here is deliberately fake: no real
 * hospital, coordinate, shift time or threshold has been confirmed by the client yet
 * (see OPEN_QUESTIONS.md). Site boundaries start empty; the admin draws them on the map.
 */
import { todayIst, addDays } from '../lib/time';
import type { CollectionMap, CollectionName } from './types';

export type SeedData = { [K in CollectionName]: CollectionMap[K][] };

export function createSeed(): SeedData {
  const today = todayIst();

  const orgUnits: SeedData['orgUnits'] = [
    { id: 'org-uni', parentId: null, type: 'University', name: 'Placeholder University', sortOrder: 0 },
    { id: 'org-college-a', parentId: 'org-uni', type: 'College', name: 'Placeholder College A', sortOrder: 0 },
    { id: 'org-college-b', parentId: 'org-uni', type: 'College', name: 'Placeholder College B', sortOrder: 1 },
    { id: 'org-dept-a1', parentId: 'org-college-a', type: 'Department', name: 'Placeholder Department A1', sortOrder: 0 },
    { id: 'org-prog-a1', parentId: 'org-dept-a1', type: 'Program', name: 'Placeholder Program A1', sortOrder: 0 },
    { id: 'org-batch-a1-1', parentId: 'org-prog-a1', type: 'Batch', name: 'Batch 1 (placeholder)', sortOrder: 0 },
    { id: 'org-batch-a1-2', parentId: 'org-prog-a1', type: 'Batch', name: 'Batch 2 (placeholder)', sortOrder: 1 },
    { id: 'org-prog-b1', parentId: 'org-college-b', type: 'Program', name: 'Placeholder Program B1', sortOrder: 0 },
    { id: 'org-batch-b1-1', parentId: 'org-prog-b1', type: 'Batch', name: 'Batch 1 (placeholder)', sortOrder: 0 },
  ];

  const hospitals: SeedData['hospitals'] = [
    { id: 'hosp-a', name: 'Placeholder Hospital A', address: 'Address to be confirmed', notes: '' },
    { id: 'hosp-b', name: 'Placeholder Hospital B', address: 'Address to be confirmed', notes: '' },
  ];

  const sites: SeedData['sites'] = [
    { id: 'site-a-main', hospitalId: 'hosp-a', name: 'Main campus', boundary: null, maxAccuracyMarginMeters: 30 },
    { id: 'site-a-annex', hospitalId: 'hosp-a', name: 'Annex building', boundary: null, maxAccuracyMarginMeters: 30 },
    { id: 'site-b-main', hospitalId: 'hosp-b', name: 'Main campus', boundary: null, maxAccuracyMarginMeters: 30 },
  ];

  const wards: SeedData['wards'] = [
    { id: 'ward-a-1', siteId: 'site-a-main', name: 'Ward 1 (placeholder)', qrSecretRotatedAt: null },
    { id: 'ward-a-2', siteId: 'site-a-main', name: 'Ward 2 (placeholder)', qrSecretRotatedAt: null },
    { id: 'ward-b-1', siteId: 'site-b-main', name: 'Ward 1 (placeholder)', qrSecretRotatedAt: null },
  ];

  const shiftTemplates: SeedData['shiftTemplates'] = [
    {
      id: 'shift-day',
      name: 'Day shift (placeholder times)',
      startTime: '09:00',
      endTime: '16:00',
      daysOfWeek: [1, 2, 3, 4, 5, 6],
      breaks: [{ label: 'Lunch', start: '13:00', end: '13:30' }],
      lateGraceMinutes: 15,
      timeZone: 'Asia/Kolkata',
    },
  ];

  const postings: SeedData['postings'] = [
    {
      id: 'posting-1',
      target: { kind: 'orgUnit', orgUnitId: 'org-batch-a1-1' },
      hospitalId: 'hosp-a',
      wardId: null,
      startDate: addDays(today, -7),
      endDate: addDays(today, 21),
      shiftTemplateId: 'shift-day',
    },
  ];

  const policies: SeedData['policies'] = [
    {
      id: 'policy-default',
      name: 'Example policy (placeholder thresholds)',
      bands: [
        { label: 'Full day', minPercent: 80, credit: 1 },
        { label: 'Half day', minPercent: 75, credit: 0.5 },
        { label: 'Absent', minPercent: 0, credit: 0 },
      ],
      selfieChecksPerShift: 3,
      responseWindowMinutes: 10,
      qrRequired: false,
      maxGapMinutes: 15,
      unknownCountsAs: 'absent',
    },
  ];

  const policyAssignments: SeedData['policyAssignments'] = [
    { id: 'assign-default', policyId: 'policy-default', target: { kind: 'orgUnit', orgUnitId: 'org-uni' }, priority: 0 },
  ];

  const holidays: SeedData['holidays'] = [
    { id: 'holiday-1', date: addDays(today, 30), name: 'Placeholder holiday', scope: { kind: 'global' } },
  ];

  const exceptionTypes: SeedData['exceptionTypes'] = [
    { id: 'exc-outreach', name: 'Outreach camp (example)', countsAsExcused: false, usesAlternateSite: true, studentCanRequest: false },
    { id: 'exc-transfer', name: 'Inter-hospital transfer (example)', countsAsExcused: false, usesAlternateSite: true, studentCanRequest: true },
    { id: 'exc-errand', name: 'Official errand (example)', countsAsExcused: true, usesAlternateSite: false, studentCanRequest: true },
  ];

  const customFields: SeedData['customFields'] = [
    { id: 'cf-guardian-phone', key: 'guardian_phone', label: 'Guardian phone (example field)', type: 'text', options: [], required: false },
  ];

  const batches = ['org-batch-a1-1', 'org-batch-a1-2', 'org-batch-b1-1'];
  const students: SeedData['students'] = Array.from({ length: 12 }, (_, i) => {
    const n = String(i + 1).padStart(3, '0');
    return {
      id: `student-${n}`,
      rollNumber: `DEMO-${n}`,
      fullName: `Placeholder Student ${n}`,
      orgUnitId: batches[i % batches.length] ?? 'org-batch-a1-1',
      dateOfBirth: null,
      phone: '',
      email: '',
      status: 'active',
      custom: {},
    };
  });

  const leaves: SeedData['leaves'] = [
    { id: 'leave-1', studentId: 'student-002', startDate: addDays(today, 3), endDate: addDays(today, 4), reason: 'Placeholder reason' },
  ];

  const exceptionRequests: SeedData['exceptionRequests'] = [
    {
      id: 'exc-req-1',
      target: { kind: 'student', studentId: 'student-001' },
      typeId: 'exc-errand',
      // 10:00–12:00 IST two days from now, stored as UTC (D16).
      startsAt: `${addDays(today, 2)}T04:30:00.000Z`,
      endsAt: `${addDays(today, 2)}T06:30:00.000Z`,
      reason: 'Placeholder request',
      status: 'requested',
      decidedAt: null,
    },
  ];

  return {
    orgUnits,
    hospitals,
    sites,
    wards,
    shiftTemplates,
    postings,
    policies,
    policyAssignments,
    holidays,
    exceptionTypes,
    leaves,
    exceptionRequests,
    customFields,
    students,
  };
}
