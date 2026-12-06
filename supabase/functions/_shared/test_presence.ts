/** In-memory PresenceRepo for tests: site_contains is simulated with the shared geo rule. */
import { isSampleInside } from '@cpm/shared';
import type { PresenceRepo } from './presence.ts';
import type { WardSecret } from './qr.ts';
import { type SiteRow, type StudentRow, toSite } from './rows.ts';

export function fakePresenceRepo(opts: {
  student: StudentRow | null;
  activeInstalls: string[];
  sites: SiteRow[];
  wards?: (WardSecret & { site_id: string })[];
}): PresenceRepo {
  return {
    getStudentByUserId: () => Promise.resolve(opts.student),
    findActiveDevice: (_s, installId) =>
      Promise.resolve(opts.activeInstalls.includes(installId) ? { id: `device-${installId.slice(0, 4)}` } : null),
    siteContains: (siteId, fix) => {
      const row = opts.sites.find((s) => s.id === siteId);
      if (!row) return Promise.resolve(null);
      return Promise.resolve(
        isSampleInside(
          { at: 0, position: fix.position, accuracyMeters: fix.accuracyMeters, mocked: fix.mocked },
          toSite(row),
        ),
      );
    },
    wardSecrets: (siteId, wardId) =>
      Promise.resolve((opts.wards ?? []).filter((w) => w.site_id === siteId && (!wardId || w.id === wardId))),
  };
}
