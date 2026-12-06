import type { DeviceInfo } from '@cpm/shared';
import * as Application from 'expo-application';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

import { getInstallId } from './storage';

/** Device details sent at first login for binding (D13.6). No hardware identifiers are collected. */
export async function getDeviceInfo(): Promise<DeviceInfo> {
  const nonEmpty = (v: string | null | undefined, max: number) => (v && v.trim() ? v.trim().slice(0, max) : null);
  return {
    installId: await getInstallId(),
    // iOS is listed for later; v1 ships on Android only (D4). Web falls back to "android" only in dev.
    platform: Platform.OS === 'ios' ? 'ios' : 'android',
    model: nonEmpty([Device.manufacturer, Device.modelName].filter(Boolean).join(' '), 128),
    osVersion: nonEmpty(Device.osVersion, 64),
    appVersion: appVersion(),
  };
}

export function appVersion(): string {
  const version = Application.nativeApplicationVersion ?? '0.0.0';
  const build = Application.nativeBuildVersion;
  return build ? `${version} (${build})` : version;
}
