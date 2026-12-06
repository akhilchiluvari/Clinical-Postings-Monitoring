import { GeofencingEventType, type LocationObject, type LocationRegion } from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { SHIFT_GEOFENCE_TASK, SHIFT_LOCATION_TASK } from './names';
import { enqueueGeofenceEvent, enqueueSamples, readTrackingState } from './queue';
import { stopShiftTracking } from './tracker';

/**
 * Background tasks for real shift tracking. Like the field-test tasks they must be defined at module
 * load (Android may start the JS runtime only to run them), so the root layout imports this first.
 *
 * D15 is enforced here as well as in the UI: anything recorded after the tracking window is dropped,
 * and the first callback past the window stops tracking even if the app is never opened.
 */

TaskManager.defineTask<{ locations: LocationObject[] }>(SHIFT_LOCATION_TASK, async ({ data, error }) => {
  if (error) return;
  const state = await readTrackingState();
  if (!state) {
    await stopShiftTracking('no-active-session');
    return;
  }
  await enqueueSamples(
    state.sessionId,
    data.locations
      .filter((l) => l.timestamp <= state.trackingUntil)
      .map((l) => ({
        recordedAt: l.timestamp,
        latitude: l.coords.latitude,
        longitude: l.coords.longitude,
        accuracyMeters: l.coords.accuracy,
        mocked: l.mocked === true,
      })),
  );
  if (Date.now() >= state.trackingUntil) await stopShiftTracking('shift-ended');
});

TaskManager.defineTask<{ eventType: GeofencingEventType; region: LocationRegion }>(
  SHIFT_GEOFENCE_TASK,
  async ({ data, error }) => {
    if (error) return;
    const state = await readTrackingState();
    const now = Date.now();
    if (!state || now > state.trackingUntil) {
      await stopShiftTracking(state ? 'shift-ended' : 'no-active-session');
      return;
    }
    const regionId = data.region.identifier ?? state.regionId;
    if (!regionId) return;
    await enqueueGeofenceEvent(
      state.sessionId,
      now,
      data.eventType === GeofencingEventType.Enter ? 'enter' : 'exit',
      regionId,
    );
  },
);
