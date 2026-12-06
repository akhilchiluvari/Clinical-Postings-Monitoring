import * as Location from 'expo-location';
import { PermissionsAndroid, Platform } from 'react-native';

export type PermissionProblem = 'foreground-denied' | 'background-denied' | null;

/**
 * Same order Android requires (and the field test proved): foreground first, then "Allow all the
 * time", then notifications so the "tracking is on" notification is visible on Android 13+ (D15).
 */
export async function ensureTrackingPermissions(): Promise<PermissionProblem> {
  const foreground = await Location.requestForegroundPermissionsAsync();
  if (foreground.status !== Location.PermissionStatus.GRANTED) return 'foreground-denied';
  const background = await Location.requestBackgroundPermissionsAsync();
  if (background.status !== Location.PermissionStatus.GRANTED) return 'background-denied';
  if (Platform.OS === 'android' && Number(Platform.Version) >= 33) {
    const permission = PermissionsAndroid.PERMISSIONS.POST_NOTIFICATIONS;
    if (!(await PermissionsAndroid.check(permission))) await PermissionsAndroid.request(permission);
  }
  return null;
}

export async function currentFix(): Promise<Location.LocationObject> {
  return Location.getCurrentPositionAsync({ accuracy: Location.Accuracy.High });
}
