import Constants from 'expo-constants';
import { AndroidImportance } from 'expo-notifications';
import * as Notifications from 'expo-notifications';
import { router } from 'expo-router';
import { useEffect } from 'react';
import { Platform } from 'react-native';

import { registerPushDevice } from './pushDeviceApi';

Notifications.setNotificationHandler({
  handleNotification: async () => ({
    shouldPlaySound: true,
    shouldSetBadge: false,
    shouldShowBanner: true,
    shouldShowList: true,
  }),
});

export function PushNotificationRegistration({ enabled }: { enabled: boolean }) {
  useEffect(() => {
    if (!enabled || (Platform.OS !== 'ios' && Platform.OS !== 'android')) return;

    let isActive = true;
    const responseSubscription = Notifications.addNotificationResponseReceivedListener(
      (response) => {
        const data = response.notification.request.content.data;
        if (!data) return;

        if (
          data.type === 'chat-message' &&
          typeof data.pvId === 'string' &&
          typeof data.adShortLink === 'string'
        ) {
          router.push({
            pathname: '/chat/[pvId]',
            params: { pvId: data.pvId, adShortLink: data.adShortLink },
          });
        } else if (
          (data.type === 'ad-published' || data.type === 'ad-status') &&
          typeof data.shortLink === 'string'
        ) {
          router.push({
            pathname: '/ad/[shortLink]',
            params: { shortLink: data.shortLink },
          });
        }
      },
    );

    void registerDevice().catch((error: unknown) => {
      if (isActive) console.error('Failed to register push notification device', error);
    });

    return () => {
      isActive = false;
      responseSubscription.remove();
    };
  }, [enabled]);

  return null;
}

async function registerDevice(): Promise<void> {
  const platform = Platform.OS;
  if (platform !== 'ios' && platform !== 'android') return;

  if (platform === 'android') {
    await Notifications.setNotificationChannelAsync('messages', {
      name: 'پیام‌ها و آگهی‌ها',
      importance: AndroidImportance.DEFAULT,
    });
  }

  const permission = await Notifications.getPermissionsAsync();
  const finalPermission =
    permission.status === 'granted'
      ? permission
      : await Notifications.requestPermissionsAsync();
  if (finalPermission.status !== 'granted') return;

  const projectId =
    Constants.expoConfig?.extra?.eas?.projectId ?? Constants.easConfig?.projectId;
  if (!projectId) throw new Error('Expo project ID is missing');

  const expoPushToken = (
    await Notifications.getExpoPushTokenAsync({ projectId })
  ).data;

  await registerPushDevice(expoPushToken, platform);
}
