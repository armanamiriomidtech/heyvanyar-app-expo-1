import { Redirect, router, useLocalSearchParams } from 'expo-router';
import { useEffect } from 'react';

import ChatConversationScreen from '@/features/chat/ChatConversationScreen';
import { useAppConfig } from '@/features/app-config/AppConfigGate';

export default function ExistingChatRoute() {
  const { pvId: rawPvId, adShortLink: rawAdShortLink } = useLocalSearchParams<{
    pvId: string | string[];
    adShortLink: string | string[];
  }>();
  const { config, requestFeature } = useAppConfig();
  const pvId = Array.isArray(rawPvId) ? rawPvId[0] : rawPvId;
  const adShortLink = Array.isArray(rawAdShortLink) ? rawAdShortLink[0] : rawAdShortLink;
  const chatEnabled = config.features.chat;

  useEffect(() => {
    if (!chatEnabled) {
      requestFeature('chat');
      router.replace('/(tabs)');
    }
  }, [chatEnabled, requestFeature]);

  if (!chatEnabled) return null;
  if (!pvId || !adShortLink) return <Redirect href="/(tabs)/chat" />;
  return <ChatConversationScreen adShortLink={adShortLink} pvId={pvId} />;
}
