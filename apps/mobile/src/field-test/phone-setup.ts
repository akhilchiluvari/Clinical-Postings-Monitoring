import * as Battery from 'expo-battery';
import Constants from 'expo-constants';
import * as Device from 'expo-device';
import * as IntentLauncher from 'expo-intent-launcher';
import * as Location from 'expo-location';
import { Linking, Platform } from 'react-native';

export interface PhoneStatus {
  device: string;
  foregroundPermission: Location.PermissionStatus;
  backgroundPermission: Location.PermissionStatus;
  /** True when Android may pause the app in the background to save power. Null on iOS. */
  batteryOptimized: boolean | null;
  locationServicesOn: boolean;
}

export async function readPhoneStatus(): Promise<PhoneStatus> {
  const [foreground, background, locationServicesOn] = await Promise.all([
    Location.getForegroundPermissionsAsync(),
    Location.getBackgroundPermissionsAsync(),
    Location.hasServicesEnabledAsync(),
  ]);
  const batteryOptimized =
    Platform.OS === 'android' ? await Battery.isBatteryOptimizationEnabledAsync() : null;
  return {
    device: [Device.manufacturer, Device.modelName, `Android ${Device.osVersion ?? '?'}`]
      .filter(Boolean)
      .join(' · '),
    foregroundPermission: foreground.status,
    backgroundPermission: background.status,
    batteryOptimized,
    locationServicesOn,
  };
}

/** Opens the system prompt that exempts this app from battery optimisation, or the settings list as a fallback. */
export async function askToIgnoreBatteryOptimization(): Promise<void> {
  if (Platform.OS !== 'android') return;
  const packageName = Constants.expoConfig?.android?.package;
  try {
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, {
      data: `package:${packageName}`,
    });
  } catch {
    await IntentLauncher.startActivityAsync(IntentLauncher.ActivityAction.IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
  }
}

/** Brand-specific instructions for keeping background apps alive. */
export function openDontKillMyApp(): void {
  const brand = (Device.manufacturer ?? '').toLowerCase().replace(/\s+/g, '-');
  void Linking.openURL(brand ? `https://dontkillmyapp.com/${brand}` : 'https://dontkillmyapp.com');
}

export function openAppSettings(): void {
  void Linking.openSettings();
}
