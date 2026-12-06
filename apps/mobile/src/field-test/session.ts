import type { LatLng } from '@cpm/shared';
import * as Location from 'expo-location';
import { PermissionsAndroid, Platform } from 'react-native';

import { getSetting, recordEvent, setSetting } from './store';
import { GEOFENCE_TASK, LOCATION_TASK } from './tasks';

export interface FieldTestConfig {
  center: LatLng;
  radiusMeters: number;
  intervalSeconds: number;
  startedAt: number;
  /** Set when the tester stops the run; reports end here instead of "now". */
  stoppedAt?: number;
}

const CONFIG_KEY = 'config';

export type PermissionProblem = 'foreground-denied' | 'background-denied' | null;

/** Asks for location permission in the order Android requires: foreground first, then "Allow all the time". */
export async function ensurePermissions(): Promise<PermissionProblem> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (foreground.status !== Location.PermissionStatus.GRANTED) return 'foreground-denied';
  const background = await Location.requestBackgroundPermissionsAsync();
  if (background.status !== Location.PermissionStatus.GRANTED) return 'background-denied';
  await ensureNotificationPermission();
  return null;
}

/**
 * Android 13+ hides the "tracking is on" notification unless the app may post notifications, and
 * D15 requires that notification to be visible whenever tracking runs. Found on a OnePlus Nord 2
 * (Android 13) field test, 2026-12-05. Not blocking: tracking itself still works without it.
 * iOS shows its own location indicator, so nothing is needed there.
 */
async function ensureNotificationPermission(): Promise<void> {
  if (Platform.OS !== 'android' || Number(Platform.Version) < 33) return;
  const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
  if (await PermissionsAndroid.check(permission)) return;
  await PermissionsAndroid.request(permission);
}

export async function currentPosition(): Promise<Location.LocationObject> {
  return Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
}

export async function startFieldTest(config: Omit<FieldTestConfig, 'startedAt'>): Promise<FieldTestConfig> {
  await stopFieldTest('restart');
  const full: FieldTestConfig = { ...config, startedAt: Date.now() };
  await setSetting(CONFIG_KEY, full);

  await Location.startLocationUpdatesAsync(LOCATION_TASK, {
    accuracy: Location.Accuracy.High,
    timeInterval: config.intervalSeconds * 1000,
    distanceInterval: 0,
    pausesUpdatesAutomatically: false,
    foregroundService: {
      notificationTitle: 'Location test is running',
      notificationBody: 'Recording location for the background test. Open the app and tap Stop to end it.',
      notificationColor: '#1F4E79',
    },
  });
  await Location.startGeofencingAsync(GEOFENCE_TASK, [
    {
      identifier: 'test-site',
      latitude: config.center.latitude,
      longitude: config.center.longitude,
      radius: config.radiusMeters,
      notifyOnEnter: true,
      notifyOnExit: true,
    },
  ]);
  await recordEvent('start', `radius ${config.radiusMeters} m, every ${config.intervalSeconds} s`);
  return full;
}

export async function stopFieldTest(reason = 'stopped'): Promise<void> {
  let stoppedSomething = false;
  if (await Location.hasStartedLocationUpdatesAsync(LOCATION_TASK)) {
    await Location.stopLocationUpdatesAsync(LOCATION_TASK);
    stoppedSomething = true;
  }
  if (await Location.hasStartedGeofencingAsync(GEOFENCE_TASK)) {
    await Location.stopGeofencingAsync(GEOFENCE_TASK);
    stoppedSomething = true;
  }
  if (stoppedSomething) {
    await recordEvent('stop', reason);
    // Remember when the run ended so the report stops counting "expected" readings after it.
    const config = await getSetting<FieldTestConfig>(CONFIG_KEY);
    if (config && reason !== 'restart') await setSetting(CONFIG_KEY, { ...config, stoppedAt: Date.now() });
  }
}

export async function isFieldTestRunning(): Promise<boolean> {
  return Location.hasStartedLocationUpdatesAsync(LOCATION_TASK);
}

export async function loadConfig(): Promise<FieldTestConfig | null> {
  return getSetting<FieldTestConfig>(CONFIG_KEY);
}
