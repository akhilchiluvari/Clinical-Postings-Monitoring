/**
 * In-app summary of docs/consent/student-consent-letter.md (consent version 1.0, DRAFT, not yet
 * reviewed by the university). Keep this and the signed letter saying the same thing; when either
 * changes, bump the version on the server and here (D15). [Bracketed] values are placeholders still
 * to be confirmed by the university.
 */
export const CONSENT_TEXT_VERSION = '1.0';

export const CONSENT_SECTIONS: readonly { heading: string; points: readonly string[] }[] = [
  {
    heading: 'Why',
    points: [
      'Clinical postings are a required part of your program. MNR University uses this app to confirm that students attend their postings.',
    ],
  },
  {
    heading: 'What is collected, only during your scheduled posting hours at your assigned hospital',
    points: [
      'Location: whether your phone is inside the hospital boundary, with times. Tracking starts when you check in and stops at check-out or when the shift ends. A notification is shown while it runs.',
      'Verification selfies: 3–4 short checks at random times in a shift. Your face is compared with your enrolled photo on your phone; only the result is stored, not the photo. A photo is kept only if a check is flagged, and deleted within [30] days.',
      'Ward QR scans, if your hospital uses them.',
      'Device details: an app install ID for the phone linked to your account, the app version, and whether location-faking tools or a modified (rooted) system are detected.',
    ],
  },
  {
    heading: 'What is NOT collected',
    points: [
      'Your location outside scheduled posting hours, on holidays or on approved leave.',
      'Contacts, messages, files, gallery, browsing or other apps’ data. No audio or video.',
    ],
  },
  {
    heading: 'Use, access and retention',
    points: [
      'Used only to record and verify posting attendance, produce attendance reports and send you attendance alerts. Never sold or used for advertising.',
      'Seen by the Placement Officer and [other authorised University staff]. You can see your own records in this app.',
      'Detailed location records are kept up to [60] days; after that only the daily result is kept.',
    ],
  },
  {
    heading: 'Your rights',
    points: [
      'Under the Digital Personal Data Protection Act, 2023 you may see your data, ask for corrections and raise a grievance (also from this app).',
      'You may withdraw consent at any time by writing to [GRIEVANCE CONTACT]. Your attendance will then be verified through [ALTERNATIVE PROCESS SET BY THE UNIVERSITY].',
    ],
  },
  {
    heading: 'Your responsibilities',
    points: [
      'Use the app only on your own phone and account. Do not use location-faking apps or try to bypass checks; attempts are recorded.',
      'Report a lost or changed phone to the Placement Officer.',
    ],
  },
];
