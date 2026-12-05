import * as Battery from 'expo-battery';
import { GeofencingEventType, type LocationObject, type LocationRegion } from 'expo-location';
import * as TaskManager from 'expo-task-manager';

import { recordEvent, recordSamples } from './store';

/**
 * Background tasks must be defined at module load, before any component mounts, because Android
 * can start the JS runtime just to run them. This file is imported first by the root layout.
 */

export const LOCATION_TASK = 'field-test-location';
export const GEOFENCE_TASK = 'field-test-geofence';

async function batteryLevel(): Promise<number | null> {
  try {
    const level = await Battery.getBatteryLevelAsync();
    return level < 0 ? null : level;
  } catch {
    return null;
  }
}

TaskManager.defineTask<{ locations: LocationObject[] }>(LOCATION_TASK, async ({ data, error }) => {
  if (error) {
    await recordEvent('location-error', error.message);
    return;
  }
  const battery = await batteryLevel();
  await recordSamples(
    data.locations.map((l) => ({
      at: l.timestamp,
      position: { latitude: l.coords.latitude, longitude: l.coords.longitude },
      accuracyMeters: l.coords.accuracy,
      mocked: l.mocked === true,
      battery,
    })),
  );
});

TaskManager.defineTask<{ eventType: GeofencingEventType; region: LocationRegion }>(
  GEOFENCE_TASK,
  async ({ data, error }) => {
    if (error) {
      await recordEvent('geofence-error', error.message);
      return;
    }
    const kind = data.eventType === GeofencingEventType.Enter ? 'geofence-enter' : 'geofence-exit';
    await recordEvent(kind, data.region.identifier ?? '');
  },
);
