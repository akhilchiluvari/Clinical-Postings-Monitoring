import { describe, expect, it } from 'vitest';
import {
  BindDeviceResponseSchema,
  CheckInRequestSchema,
  CheckInResponseSchema,
  CheckOutRequestSchema,
  ConsentRecordSchema,
  EvidenceBatchResultSchema,
  EvidenceBatchSchema,
  ExceptionRequestSchema,
  FirstLoginRequestSchema,
  GrievanceSchema,
  MAX_SAMPLES_PER_BATCH,
  VerificationPromptSchema,
  VerificationResponseSchema,
  type FirstLoginRequest,
  type LocationSampleUpload,
} from './api';

// Placeholder ids and values for tests only.
const ID_A = '3f1c2b4a-8d6e-4f7a-9b2c-1d3e5f7a9b0c';
const ID_B = '7a2d9e10-4b3c-4d5e-8f60-112233445566';
const ID_C = 'c0ffee00-1234-4abc-9def-0123456789ab';

const device = {
  installId: ID_A,
  platform: 'android',
  model: 'Placeholder Phone',
  osVersion: '15',
  appVersion: '0.1.0',
} as const;

const firstLogin: FirstLoginRequest = {
  rollNumber: 'ROLL-0001',
  temporaryPassword: 'Temp-1234',
  newPassword: 'quiet river 42',
  device: { ...device },
};

const sample: LocationSampleUpload = {
  recordedAt: '2026-12-06T03:30:00Z',
  latitude: 17.4,
  longitude: 78.5,
  accuracyMeters: 12,
  mocked: false,
};

describe('FirstLoginRequestSchema', () => {
  it('accepts a valid request', () => {
    expect(FirstLoginRequestSchema.safeParse(firstLogin).success).toBe(true);
  });

  it('accepts a device with unknown model and OS version', () => {
    const r = FirstLoginRequestSchema.safeParse({ ...firstLogin, device: { ...device, model: null, osVersion: null } });
    expect(r.success).toBe(true);
  });

  it.each([
    ['too short', 'ab12'],
    ['no digit', 'only letters here'],
    ['no letter', '12345678'],
    ['leading space', ' padded123'],
    ['too long', `a1${'x'.repeat(80)}`],
  ])('rejects a new password that is %s', (_label, newPassword) => {
    expect(FirstLoginRequestSchema.safeParse({ ...firstLogin, newPassword }).success).toBe(false);
  });

  it('rejects reusing the temporary password or the roll number', () => {
    expect(FirstLoginRequestSchema.safeParse({ ...firstLogin, newPassword: 'Temp-1234' }).success).toBe(false);
    expect(FirstLoginRequestSchema.safeParse({ ...firstLogin, newPassword: 'roll-0001' }).success).toBe(false);
  });

  it('rejects an install id that is not a UUID and an unknown platform', () => {
    expect(FirstLoginRequestSchema.safeParse({ ...firstLogin, device: { ...device, installId: 'abc' } }).success).toBe(false);
    expect(FirstLoginRequestSchema.safeParse({ ...firstLogin, device: { ...device, platform: 'web' } }).success).toBe(false);
  });
});

describe('BindDeviceResponseSchema', () => {
  it('parses each status', () => {
    const t = '2026-12-06T03:00:00.000Z';
    expect(BindDeviceResponseSchema.parse({ status: 'bound', deviceId: ID_B, boundAt: t, serverTime: t }).status).toBe('bound');
    expect(BindDeviceResponseSchema.parse({ status: 'pending-approval', serverTime: t }).status).toBe('pending-approval');
    expect(BindDeviceResponseSchema.safeParse({ status: 'rejected', reason: 'invalid-credentials', serverTime: t }).success).toBe(true);
    expect(BindDeviceResponseSchema.safeParse({ status: 'rejected', reason: 'nope', serverTime: t }).success).toBe(false);
  });
});

describe('CheckInRequestSchema / CheckOutRequestSchema', () => {
  const checkIn = {
    postingId: ID_B,
    installId: ID_A,
    clientTime: '2026-12-06T03:25:10.123Z',
    position: { latitude: 17.4, longitude: 78.5 },
    accuracyMeters: 8.5,
    mocked: false,
  };

  it('accepts a valid check-in, with or without a ward QR payload', () => {
    expect(CheckInRequestSchema.safeParse(checkIn).success).toBe(true);
    expect(CheckInRequestSchema.safeParse({ ...checkIn, wardQr: 'ward:abc:123456', accuracyMeters: null }).success).toBe(true);
  });

  it('rejects out-of-range coordinates', () => {
    expect(CheckInRequestSchema.safeParse({ ...checkIn, position: { latitude: 91, longitude: 78.5 } }).success).toBe(false);
    expect(CheckInRequestSchema.safeParse({ ...checkIn, position: { latitude: 17.4, longitude: -180.5 } }).success).toBe(false);
    expect(CheckInRequestSchema.safeParse({ ...checkIn, position: { latitude: Number.NaN, longitude: 0 } }).success).toBe(false);
  });

  it('rejects non-UTC or non-ISO timestamps', () => {
    expect(CheckInRequestSchema.safeParse({ ...checkIn, clientTime: '2026-12-06 08:55' }).success).toBe(false);
    expect(CheckInRequestSchema.safeParse({ ...checkIn, clientTime: '2026-12-06T08:55:00+05:30' }).success).toBe(false);
    expect(CheckInRequestSchema.safeParse({ ...checkIn, clientTime: 1765000000000 }).success).toBe(false);
  });

  it('rejects negative accuracy and a missing mocked flag', () => {
    expect(CheckInRequestSchema.safeParse({ ...checkIn, accuracyMeters: -1 }).success).toBe(false);
    const { mocked: _mocked, ...withoutMocked } = checkIn;
    expect(CheckInRequestSchema.safeParse(withoutMocked).success).toBe(false);
  });

  it('accepts a valid check-out', () => {
    const { postingId: _postingId, ...rest } = checkIn;
    expect(CheckOutRequestSchema.safeParse({ ...rest, sessionId: ID_C }).success).toBe(true);
  });
});

describe('CheckInResponseSchema', () => {
  const t = '2026-12-06T03:25:11Z';

  it('parses accepted and rejected responses', () => {
    const accepted = CheckInResponseSchema.parse({
      status: 'accepted',
      sessionId: ID_C,
      serverTime: t,
      trackingFrom: '2026-12-06T03:15:00Z',
      trackingUntil: '2026-12-06T09:45:00Z',
    });
    expect(accepted.status).toBe('accepted');
    const rejected = CheckInResponseSchema.parse({ status: 'rejected', reason: 'already-checked-in', serverTime: t, sessionId: ID_C });
    expect(rejected.status === 'rejected' && rejected.reason).toBe('already-checked-in');
  });

  it('rejects an unknown reason', () => {
    expect(CheckInResponseSchema.safeParse({ status: 'rejected', reason: 'too-tired', serverTime: t }).success).toBe(false);
  });
});

describe('EvidenceBatchSchema', () => {
  const event = { occurredAt: '2026-12-06T03:31:00Z', type: 'exit', regionId: ID_B } as const;

  it('accepts a batch of samples and geofence events', () => {
    expect(EvidenceBatchSchema.safeParse({ sessionId: ID_C, samples: [sample], geofenceEvents: [event] }).success).toBe(true);
    expect(EvidenceBatchSchema.safeParse({ sessionId: ID_C, samples: [], geofenceEvents: [event] }).success).toBe(true);
  });

  it('accepts a full batch but rejects an oversized one', () => {
    const full = Array.from({ length: MAX_SAMPLES_PER_BATCH }, () => sample);
    expect(EvidenceBatchSchema.safeParse({ sessionId: ID_C, samples: full, geofenceEvents: [] }).success).toBe(true);
    expect(EvidenceBatchSchema.safeParse({ sessionId: ID_C, samples: [...full, sample], geofenceEvents: [] }).success).toBe(false);
  });

  it('rejects an empty batch, bad samples and unknown event types', () => {
    expect(EvidenceBatchSchema.safeParse({ sessionId: ID_C, samples: [], geofenceEvents: [] }).success).toBe(false);
    expect(EvidenceBatchSchema.safeParse({ sessionId: ID_C, samples: [{ ...sample, latitude: -90.1 }], geofenceEvents: [] }).success).toBe(false);
    expect(EvidenceBatchSchema.safeParse({ sessionId: ID_C, samples: [{ ...sample, recordedAt: 'yesterday' }], geofenceEvents: [] }).success).toBe(false);
    expect(EvidenceBatchSchema.safeParse({ sessionId: ID_C, samples: [], geofenceEvents: [{ ...event, type: 'dwell' }] }).success).toBe(false);
  });

  it('result counts must be non-negative integers', () => {
    const counts = { accepted: 3, duplicates: 1, outsideWindow: 0 };
    const result = { sessionId: ID_C, serverTime: '2026-12-06T10:00:00Z', samples: counts, geofenceEvents: counts };
    expect(EvidenceBatchResultSchema.safeParse(result).success).toBe(true);
    expect(EvidenceBatchResultSchema.safeParse({ ...result, samples: { ...counts, duplicates: -1 } }).success).toBe(false);
    expect(EvidenceBatchResultSchema.safeParse({ ...result, samples: { ...counts, accepted: 1.5 } }).success).toBe(false);
  });
});

describe('VerificationPromptSchema / VerificationResponseSchema', () => {
  const prompt = {
    checkId: ID_A,
    sessionId: ID_C,
    kind: 'selfie',
    issuedAt: '2026-12-06T05:00:00Z',
    respondBy: '2026-12-06T05:05:00Z',
  };

  it('accepts a valid prompt and rejects one whose deadline is not after issue', () => {
    expect(VerificationPromptSchema.safeParse(prompt).success).toBe(true);
    expect(VerificationPromptSchema.safeParse({ ...prompt, respondBy: prompt.issuedAt }).success).toBe(false);
    expect(VerificationPromptSchema.safeParse({ ...prompt, kind: 'fingerprint' }).success).toBe(false);
  });

  const response = {
    checkId: ID_A,
    respondedAt: '2026-12-06T05:01:30Z',
    livenessPassed: true,
    faceMatchScore: 0.87,
  };

  it('accepts selfie, QR-only and combined responses', () => {
    expect(VerificationResponseSchema.safeParse(response).success).toBe(true);
    expect(
      VerificationResponseSchema.safeParse({ ...response, livenessPassed: null, faceMatchScore: null, wardQr: 'ward:abc:654321' }).success,
    ).toBe(true);
    expect(
      VerificationResponseSchema.safeParse({
        ...response,
        wardQr: 'ward:abc:654321',
        fix: { position: { latitude: 17.4, longitude: 78.5 }, accuracyMeters: 5, mocked: false },
      }).success,
    ).toBe(true);
  });

  it('rejects out-of-range scores, half-filled selfie results and empty responses', () => {
    expect(VerificationResponseSchema.safeParse({ ...response, faceMatchScore: 1.2 }).success).toBe(false);
    expect(VerificationResponseSchema.safeParse({ ...response, faceMatchScore: null }).success).toBe(false);
    expect(VerificationResponseSchema.safeParse({ ...response, livenessPassed: null, faceMatchScore: null }).success).toBe(false);
  });
});

describe('ConsentRecordSchema', () => {
  const consent = { consentVersionId: ID_B, accepted: true, givenByGuardian: false, appVersion: '0.1.0' };

  it('accepts student and named-guardian consent', () => {
    expect(ConsentRecordSchema.safeParse(consent).success).toBe(true);
    expect(
      ConsentRecordSchema.safeParse({ ...consent, givenByGuardian: true, guardianName: 'Placeholder Guardian', guardianRelationship: 'parent' })
        .success,
    ).toBe(true);
  });

  it('rejects guardian consent without a guardian name', () => {
    expect(ConsentRecordSchema.safeParse({ ...consent, givenByGuardian: true }).success).toBe(false);
    expect(ConsentRecordSchema.safeParse({ ...consent, givenByGuardian: true, guardianName: '   ' }).success).toBe(false);
  });
});

describe('ExceptionRequestSchema', () => {
  const request = {
    exceptionTypeId: ID_B,
    startsAt: '2026-12-07T03:30:00Z',
    endsAt: '2026-12-07T09:30:00Z',
    reason: 'Placeholder reason for testing only.',
  };

  it('accepts a valid request', () => {
    expect(ExceptionRequestSchema.safeParse(request).success).toBe(true);
  });

  it('rejects a short reason and an end that is not after the start', () => {
    expect(ExceptionRequestSchema.safeParse({ ...request, reason: 'sick' }).success).toBe(false);
    expect(ExceptionRequestSchema.safeParse({ ...request, endsAt: request.startsAt }).success).toBe(false);
  });
});

describe('GrievanceSchema', () => {
  it('accepts a grievance with or without a date', () => {
    expect(GrievanceSchema.safeParse({ subject: 'Wrong status', body: 'I was present all day.' }).success).toBe(true);
    expect(GrievanceSchema.safeParse({ subject: 'Wrong status', body: 'I was present.', relatedDate: '2026-12-05' }).success).toBe(true);
  });

  it('rejects a blank body and a malformed date', () => {
    expect(GrievanceSchema.safeParse({ subject: 'Wrong status', body: '  ' }).success).toBe(false);
    expect(GrievanceSchema.safeParse({ subject: 'Wrong status', body: 'x', relatedDate: '05/12/2026' }).success).toBe(false);
  });
});
