import Constants from 'expo-constants';
import * as Notifications from 'expo-notifications';
import { Platform } from 'react-native';

import { http } from '@/services/http';

export async function registerPushDevice(
  expoPushToken: string,
  platform: 'ios' | 'android',
): Promise<void> {
  await http.request('/push-notification/devices', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ expoPushToken, platform }),
  });
}

export async function unregisterPushDevice(): Promise<void> {
  if (Platform.OS !== 'ios' && Platform.OS !== 'android') return;

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) return;

  const expoPushToken = (
    await Notifications.getExpoPushTokenAsync({ projectId })
  ).data;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 1500);
  try {
    await http.request('/push-notification/devices', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ expoPushToken, platform: Platform.OS }),
      signal: controller.signal,
    });
  } finally {
    clearTimeout(timeout);
  }
}
