import * as Location from 'expo-location';

import type { TodaySite } from '@/api';

import { SHIFT_GEOFENCE_TASK, SHIFT_LOCATION_TASK } from './names';
import { readTrackingState, writeTrackingState, type TrackingState } from './queue';

/**
 * Starts and stops location tracking for one shift session (D15): starts at an accepted check-in,
 * stops at check-out or at `trackingUntil` (shift end + margin), whichever comes first.
 */

export interface StartTrackingOptions {
  sessionId: string;
  trackingUntil: string;
  sampleIntervalSeconds: number;
  site: TodaySite | null;
}

export async function startShiftTracking(options: StartTrackingOptions): Promise<void> {
  const until = Date.parse(options.trackingUntil);
  if (!(until > Date.now())) return;
  await stopLocationServices();
  await writeTrackingState({
    sessionId: options.sessionId,
    trackingUntil: until,
    regionId: options.site?.regionId ?? null,
    startedAt: Date.now(),
  });
  await Location.startLocationUpdatesAsync(SHIFT_LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: options.sampleIntervalSeconds * 1000,
    distanceInterval: 0,
    pausesUpdatesAutomatically: false,
    foregroundService: {
      notificationTitle: 'Posting attendance is being recorded',
      notificationBody: 'Your location is recorded only during your scheduled shift. It stops at check-out or shift end.',
      notificationColor: '#1F4E79',
    },
  });
  if (options.site) {
    await Location.startGeofencingAsync(SHIFT_GEOFENCE_TASK, [
      {
        identifier: options.site.regionId,
        latitude: options.site.center.latitude,
        longitude: options.site.center.longitude,
        radius: options.site.radiusMeters,
        notifyOnEnter: true,
        notifyOnExit: true,
      },
    ]);
  }
}

async function stopLocationServices(): Promise<void> {
  if (await Location.hasStartedLocationUpdatesAsync(SHIFT_LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(SHIFT_LOCATION_TASK);
  }
  if (await Location.hasStartedGeofencingAsync(SHIFT_GEOFENCE_TASK)) {
    await Location.stopGeofencingAsync(SHIFT_GEOFENCE_TASK);
  }
}

export type StopReason = 'check-out' | 'shift-ended' | 'no-active-session' | 'signed-out' | 'session-closed';

export async function stopShiftTracking(_reason: StopReason): Promise<void> {
  await stopLocationServices();
  await writeTrackingState(null);
}

export interface TrackingStatus {
  running: boolean;
  state: TrackingState | null;
}

export async function trackingStatus(): Promise<TrackingStatus> {
  const [running, state] = await Promise.all([
    Location.hasStartedLocationUpdatesAsync(SHIFT_LOCATION_TASK),
    readTrackingState(),
  ]);
  return { running, state };
}

/**
 * Brings local tracking in line with the server's view of the session: stops it once the window has
 * passed or the session is closed, and adopts a changed `trackingUntil` (the server is the authority).
 */
export async function reconcileTracking(
  serverSession: { sessionId: string; checkedOutAt: string | null; trackingUntil: string } | null,
): Promise<void> {
  const state = await readTrackingState();
  const running = await Location.hasStartedLocationUpdatesAsync(SHIFT_LOCATION_TASK);
  if (!state) {
    if (running) await stopShiftTracking('no-active-session');
    return;
  }
  if (Date.now() >= state.trackingUntil) {
    await stopShiftTracking('shift-ended');
    return;
  }
  if (serverSession && serverSession.sessionId === state.sessionId) {
    if (serverSession.checkedOutAt !== null) {
      await stopShiftTracking('session-closed');
      return;
    }
    const until = Date.parse(serverSession.trackingUntil);
    if (until !== state.trackingUntil) {
      if (Date.now() >= until) await stopShiftTracking('shift-ended');
      else await writeTrackingState({ ...state, trackingUntil: until });
    }
  }
}
