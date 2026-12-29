import { useEffect } from 'react';
import { router } from 'expo-router';

import ChatListScreen from '@/features/chat/ChatListScreen';
import { useAppConfig } from '@/features/app-config/AppConfigGate';

export default function ChatScreen() {
  const { config, requestFeature } = useAppConfig();
  const chatEnabled = config.features.chat;

  useEffect(() => {
    if (!chatEnabled) {
      requestFeature('chat');
      router.replace('/(tabs)');
    }
  }, [chatEnabled, requestFeature]);

  return chatEnabled ? <ChatListScreen /> : null;
}
