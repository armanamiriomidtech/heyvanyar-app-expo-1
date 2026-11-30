import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Redirect, router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Socket } from 'socket.io-client';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, FontFamilies, Spacing } from '@/constants/theme';
import { getAdDetails } from '@/features/ads/api';
import {
  createMediaKey,
  deleteStoredMedia,
  savePickedMedia,
} from '@/features/ads/mediaStorage';
import { uploadChatMedia } from '@/features/ads/uploadApi';
import { getAuthErrorMessage } from '@/features/auth/api';
import { ChatReportModal } from '@/features/chat/ChatReportModal';
import { formatChatTime, formatRelativeChatTime } from '@/features/chat/format';
import { createChatSocket } from '@/features/chat/socket';
import {
  chatMessageSchema,
  chatMessagesResponseSchema,
  chatPvHeaderSchema,
  type ChatDeleteInfo,
  type ChatMessage,
  type ChatPvHeader,
} from '@/features/chat/types';
import { getCurrentUser } from '@/features/profile/api';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { readAuthSession, useAuthStore } from '@/store/authStore';

interface ChatConversationScreenProps {
  adShortLink: string;
  pvId?: string;
}

function createReplySnapshot(message: ChatMessage) {
  return {
    messageId: message._id,
    content:
      message.content.text ??
      (message.type === 'video'
        ? strings.tabs.chatVideoMessage
        : message.content.media
          ? strings.tabs.chatImageMessage
          : ''),
    senderId: String(message.senderId),
  };
}

export default function ChatConversationScreen({
  adShortLink,
  pvId,
}: ChatConversationScreenProps) {
  const status = useAuthStore((state) => state.status);
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const userQuery = useQuery({
    queryKey: ['chat-user'],
    queryFn: getCurrentUser,
    enabled: status === 'authenticated',
    retry: false,
  });
  const adQuery = useQuery({
    queryKey: ['chat-ad', adShortLink],
    queryFn: () => getAdDetails(adShortLink, false),
    enabled: Boolean(adShortLink),
    retry: false,
  });
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [draft, setDraft] = useState('');
  const [isConnected, setIsConnected] = useState(false);
  const [historyLoaded, setHistoryLoaded] = useState(false);
  const [socketError, setSocketError] = useState('');
  const [headerError, setHeaderError] = useState('');
  const [pvHeader, setPvHeader] = useState<ChatPvHeader | null>(null);
  const [deleteInfo, setDeleteInfo] = useState<ChatDeleteInfo | null>(null);
  const [sendError, setSendError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<ChatMessage | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null);
  const [isConversationMenuVisible, setIsConversationMenuVisible] = useState(false);
  const [isReportModalVisible, setIsReportModalVisible] = useState(false);
  const [isDeletePvConfirmationVisible, setIsDeletePvConfirmationVisible] = useState(false);
  const [isDeletingPv, setIsDeletingPv] = useState(false);
  const [pvDeleteError, setPvDeleteError] = useState('');
  const [pendingUpload, setPendingUpload] = useState<{
    uri: string;
    type: 'image' | 'video';
  } | null>(null);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const pickerLock = useRef(false);
  const socketRef = useRef<Socket | null>(null);
  const pvSocketRef = useRef<Socket | null>(null);
  const isConversationDeletedRef = useRef(false);
  const messageListRef = useRef<FlatList<ChatMessage>>(null);
  const messageInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const historyRetryRef = useRef<(() => void) | null>(null);
  const pendingPvDeleteRef = useRef(false);
  const pvDeleteTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userId = userQuery.data?.id;
  const isDeletedByMe =
    Boolean(deleteInfo?.isDeletedByMe) || Boolean(pvHeader?.isDeletedByMe);
  const isDeletedByPeer = deleteInfo?.isDeletedByPeer ?? false;
  const isConversationDeleted = isDeletedByMe || isDeletedByPeer;

  useEffect(() => {
    if (status !== 'authenticated' || userId == null) return;
    isConversationDeletedRef.current = false;
    let active = true;
    let historyTimeout: ReturnType<typeof setTimeout> | undefined;

    void readAuthSession()
      .then((session) => {
        if (!active) return;
        setPvHeader(null);
        setHeaderError('');
        setDeleteInfo(null);
        if (!session) {
          setSocketError(strings.auth.sessionExpired);
          setHistoryLoaded(true);
          return;
        }

        const applyMessageHistory = (payload: unknown) => {
          if (
            payload === null ||
            payload === undefined ||
            (Array.isArray(payload) && payload.length === 0)
          ) {
            setMessages([]);
            setDeleteInfo(null);
            setSocketError('');
            setHistoryLoaded(true);
            return;
          }

          const parsed = chatMessagesResponseSchema.safeParse(payload);
          if (!parsed.success) {
            setSocketError(strings.tabs.chatMessageLoadingError);
            setHistoryLoaded(true);
            return;
          }
          setMessages(parsed.data.messages.slice().reverse());
          setDeleteInfo(parsed.data.deleteInfo ?? null);
          isConversationDeletedRef.current =
            isConversationDeletedRef.current ||
            Boolean(parsed.data.deleteInfo?.isDeletedByMe) ||
            Boolean(parsed.data.deleteInfo?.isDeletedByPeer);
          setSocketError('');
          setHistoryLoaded(true);
        };

        const socket = createChatSocket('chat-message', session.accessToken, userId);
        socketRef.current = socket;
        const requestMessageHistory = () => {
          setHistoryLoaded(false);
          if (historyTimeout) clearTimeout(historyTimeout);
          historyTimeout = setTimeout(() => {
            setSocketError(strings.tabs.chatMessageLoadingError);
            setHistoryLoaded(true);
          }, 10_000);
          socket.emit(
            'getPvMessages',
            { adShortLink: pvId ?? adShortLink },
            (response: unknown) => {
              if (historyTimeout) clearTimeout(historyTimeout);
              applyMessageHistory(response);
            },
          );
          if (pvId) {
            socket.emit('openPv', { pvId }, (response: unknown) => {
              if (response !== null && response !== undefined) {
                if (historyTimeout) clearTimeout(historyTimeout);
                applyMessageHistory(response);
              }
            });
          }
        };
        historyRetryRef.current = requestMessageHistory;
        if (pvId) {
          const pvSocket = createChatSocket('chat-pv', session.accessToken, userId);
          pvSocketRef.current = pvSocket;
          pvSocket.on('connect', () => pvSocket.emit('getPvHeader', pvId));
          pvSocket.on('getPvHeader', (payload: unknown) => {
            const parsed = chatPvHeaderSchema.safeParse(payload);
            if (!parsed.success || parsed.data.pvId !== pvId) {
              setHeaderError(strings.tabs.chatHeaderLoadingError);
              return;
            }
            setPvHeader(parsed.data);
            isConversationDeletedRef.current =
              isConversationDeletedRef.current || parsed.data.isDeletedByMe;
            setHeaderError('');
          });
          pvSocket.on('pvDeletedByPeer', (payload: unknown) => {
            if (typeof payload !== 'object' || payload === null) return;
            const deletedPvId = (payload as { pvId?: unknown }).pvId;
            if (deletedPvId === pvId) {
              isConversationDeletedRef.current = true;
              setDeleteInfo((current) => ({
                isDeletedByMe: current?.isDeletedByMe ?? false,
                deletedByMeAt: current?.deletedByMeAt ?? null,
                isDeletedByPeer: true,
                deletedByPeerAt: current?.deletedByPeerAt ?? new Date().toISOString(),
              }));
            }
          });
          pvSocket.on('pvDeleted', (payload: unknown) => {
            if (typeof payload !== 'object' || payload === null) return;
            const result = payload as { pvId?: unknown; success?: unknown };
            if (result.pvId !== pvId || !pendingPvDeleteRef.current) return;
            pendingPvDeleteRef.current = false;
            if (pvDeleteTimeoutRef.current) clearTimeout(pvDeleteTimeoutRef.current);
            pvDeleteTimeoutRef.current = null;
            setIsDeletingPv(false);
            if (result.success === true) {
              const deletedAt = new Date().toISOString();
              isConversationDeletedRef.current = true;
              setDeleteInfo((current) => ({
                isDeletedByMe: true,
                deletedByMeAt: current?.deletedByMeAt ?? deletedAt,
                isDeletedByPeer: current?.isDeletedByPeer ?? false,
                deletedByPeerAt: current?.deletedByPeerAt ?? null,
              }));
              setPvHeader((current) =>
                current ? { ...current, isDeletedByMe: true } : current,
              );
              setDraft('');
              setReplyingTo(null);
              setSelectedMessage(null);
              setSendError('');
              setActionNotice('');
              setIsDeletePvConfirmationVisible(false);
            } else {
              setPvDeleteError(strings.tabs.chatDeletePvError);
            }
          });
          pvSocket.on('error', () => setHeaderError(strings.tabs.chatHeaderLoadingError));
          pvSocket.on('connect_error', () =>
            setHeaderError(strings.tabs.chatHeaderLoadingError),
          );
          pvSocket.connect();
        }
        socket.on('connect', () => {
          setIsConnected(true);
          setMessages([]);
          setSocketError('');
          requestMessageHistory();
        });
        socket.on('disconnect', (reason: string) => {
          if (historyTimeout) clearTimeout(historyTimeout);
          setIsConnected(false);
          setSocketError(
            reason === 'io server disconnect'
              ? strings.tabs.chatAuthError
              : strings.tabs.chatConnectionError,
          );
          setHistoryLoaded(true);
        });
        socket.on('getPvMessages', (payload: unknown) => {
          if (historyTimeout) clearTimeout(historyTimeout);
          applyMessageHistory(payload);
        });
        socket.on('newMessage', (payload: unknown) => {
          const parsed = chatMessageSchema.safeParse(payload);
          if (!parsed.success) {
            setSendError(strings.tabs.chatSendError);
            return;
          }
          setMessages((current) => [
            parsed.data,
            ...current.filter((message) => message._id !== parsed.data._id),
          ]);
          if (String(parsed.data.senderId) === String(userId)) {
            requestAnimationFrame(() => {
              messageListRef.current?.scrollToOffset({ offset: 0, animated: true });
            });
          }
          if (pvId && String(parsed.data.senderId) !== String(userId)) {
            socket.emit('markMessagesAsSeen', {
              pvId,
              messageIds: [parsed.data._id],
            });
          }
          setSendError('');
        });
        socket.on(
          'messagesSeen',
          (payload: unknown) => {
            if (typeof payload !== 'object' || payload === null) return;
            const { pvId: seenPvId, messageIds, seenBy } = payload as {
              pvId?: string;
              messageIds?: string[];
              seenBy?: { userId: string | number; seenAt?: string };
            };
            if (seenPvId && seenPvId !== pvId) return;
            if (!Array.isArray(messageIds)) return;
            const idSet = new Set(messageIds.map(String));
            setMessages((current) =>
              current.map((message) =>
                idSet.has(String(message._id))
                  ? {
                    ...message,
                    isRead: true,
                    seenBy: [
                      ...(message.seenBy ?? []),
                      ...(seenBy ? [seenBy] : []),
                    ],
                  }
                  : message,
              ),
            );
          },
        );
        socket.on('exception', () => setSendError(strings.tabs.chatSendError));
        socket.on('connect_error', (error: Error) => {
          if (historyTimeout) clearTimeout(historyTimeout);
          setSocketError(
            /unauthorized|authentication|token/i.test(error.message)
              ? strings.tabs.chatAuthError
              : strings.tabs.chatConnectionError,
          );
          setIsConnected(false);
          setHistoryLoaded(true);
        });
        socket.connect();
      })
      .catch((error: unknown) => {
        if (!active) return;
        setSocketError(getAuthErrorMessage(error, strings.tabs.chatConnectionError));
        setHistoryLoaded(true);
      });

    return () => {
      active = false;
      if (historyTimeout) clearTimeout(historyTimeout);
      historyRetryRef.current = null;
      if (pvDeleteTimeoutRef.current) clearTimeout(pvDeleteTimeoutRef.current);
      pvDeleteTimeoutRef.current = null;
      pendingPvDeleteRef.current = false;
      socketRef.current?.removeAllListeners();
      socketRef.current?.disconnect();
      socketRef.current = null;
      pvSocketRef.current?.removeAllListeners();
      pvSocketRef.current?.disconnect();
      pvSocketRef.current = null;
    };
  }, [adShortLink, pvId, status, userId]);

  if (status === 'unauthenticated') {
    return (
      <Redirect
        href={{
          pathname: '/(auth)/login',
          params: {
            returnTo: pvId ? 'chat-thread' : 'chat',
            ...(pvId ? { pvId } : {}),
            adShortLink,
          },
        }}
      />
    );
  }

  const sendMessage = () => {
    const text = draft.trim();
    const socket = socketRef.current;
    if (!text || !socket?.connected || userId == null || isConversationDeletedRef.current) return;
    socket.emit('createMessage', {
      text,
      adShortLink: pvId ?? adShortLink,
      messageType: 'text',
      senderId: userId,
      ...(replyingTo ? { repliedTo: createReplySnapshot(replyingTo) } : {}),
    });
    setDraft('');
    setReplyingTo(null);
    setSelectedMessage(null);
    setSendError('');
    setActionNotice('');
    requestAnimationFrame(() => {
      messageInputRef.current?.focus();
      messageListRef.current?.scrollToOffset({ offset: 0, animated: true });
    });
  };

  const pickAndUploadMedia = async () => {
    if (
      pickerLock.current ||
      isUploadingMedia ||
      !isConnected ||
      userId == null ||
      isConversationDeletedRef.current
    ) {
      return;
    }
    pickerLock.current = true;
    setIsUploadingMedia(true);
    setSendError('');
    setActionNotice('');

    let storedMedia: Awaited<ReturnType<typeof savePickedMedia>> | null = null;
    try {
      const permission = await ImagePicker.requestMediaLibraryPermissionsAsync();
      if (!permission.granted) {
        setSendError(strings.tabs.mediaPermissionDenied);
        return;
      }

      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images', 'videos'],
        allowsEditing: false,
        allowsMultipleSelection: false,
      });
      if (result.canceled) return;

      const asset = result.assets[0];
      if (!asset) throw new Error(strings.auth.invalidResponse);
      const mediaType =
        asset.type === 'video' || asset.mimeType?.startsWith('video/') ? 'video' : 'image';
      setPendingUpload({ uri: asset.uri, type: mediaType });
      storedMedia = await savePickedMedia(asset, createMediaKey());
      setPendingUpload({ uri: storedMedia.previewUri, type: mediaType });

      const controller = new AbortController();
      const uploaded = await uploadChatMedia(
        storedMedia.key,
        storedMedia.uri,
        storedMedia.fileName,
        mediaType,
        controller.signal,
      );
      const socket = socketRef.current;
      if (isConversationDeletedRef.current) return;
      if (!socket?.connected) throw new Error(strings.tabs.chatConnectionError);

      socket.emit('createMessage', {
        adShortLink: pvId ?? adShortLink,
        messageType: mediaType,
        senderId: userId,
        media: {
          url: uploaded.fullUrl,
          size: uploaded.size,
          format: asset.mimeType?.split('/')[1] ?? mediaType,
        },
        ...(replyingTo ? { repliedTo: createReplySnapshot(replyingTo) } : {}),
      });
      setReplyingTo(null);
      setSelectedMessage(null);
    } catch (error) {
      setSendError(getAuthErrorMessage(error, strings.tabs.chatSendError));
    } finally {
      if (storedMedia) {
        try {
          await deleteStoredMedia(storedMedia.key, storedMedia.uri);
        } catch (error) {
          setSendError(getAuthErrorMessage(error, strings.tabs.chatSendError));
        }
      }
      setPendingUpload(null);
      setIsUploadingMedia(false);
      pickerLock.current = false;
    }
  };

  const copyMessage = async (message: ChatMessage) => {
    const text = message.content.text ?? message.content.media?.url;
    if (!text) return;
    try {
      await Clipboard.setStringAsync(text);
      setSelectedMessage(null);
      setActionNotice(strings.tabs.chatCopied);
      setSendError('');
    } catch (error) {
      setSendError(getAuthErrorMessage(error, strings.tabs.chatSendError));
    }
  };

  const confirmLocalDelete = () => {
    if (!deleteTarget || String(deleteTarget.senderId) !== String(userId)) return;
    setMessages((current) => current.filter((message) => message._id !== deleteTarget._id));
    setDeleteTarget(null);
  };

  const confirmPvDelete = () => {
    if (!pvId || isDeletingPv) return;
    const socket = pvSocketRef.current;
    if (!socket?.connected) {
      setPvDeleteError(strings.tabs.chatConnectionError);
      return;
    }

    pendingPvDeleteRef.current = true;
    setIsDeletingPv(true);
    setPvDeleteError('');
    pvDeleteTimeoutRef.current = setTimeout(() => {
      if (!pendingPvDeleteRef.current) return;
      pendingPvDeleteRef.current = false;
      pvDeleteTimeoutRef.current = null;
      setIsDeletingPv(false);
      setPvDeleteError(strings.tabs.chatDeletePvError);
    }, 10_000);
    socket.emit('deletePv', pvId);
  };

  const jumpToMessage = (messageId: string) => {
    const index = messages.findIndex((message) => message._id === messageId);
    if (index < 0) return;
    messageListRef.current?.scrollToIndex({
      index,
      animated: true,
      viewPosition: 0.5,
    });
  };

  const imageUri =
    pvHeader?.ad?.image ??
    pvHeader?.image ??
    adQuery.data?.mainImage?.url ??
    adQuery.data?.files?.find(
      (file) =>
        file.url && !/\.(mp4|mov|m4v|webm)(?:[?#]|$)/i.test(file.storedName ?? file.url),
    )?.url;
  const adTitle = pvHeader?.ad?.title ?? pvHeader?.title ?? adQuery.data?.title;
  const peerName = pvHeader
    ? [pvHeader.peer.name, pvHeader.peer.family].filter(Boolean).join(' ')
    : '';

  return (
    <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel={strings.common.back}
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}>
          <SymbolView
            name={{ ios: 'chevron.right', android: 'arrow_forward', web: 'arrow_forward' }}
            size={22}
            tintColor={colors.text}
          />
        </Pressable>
        <View style={styles.headerText}>
          <Text numberOfLines={1} style={[styles.headerTitle, { color: colors.text }]}>
            {peerName || strings.tabs.chatConversationTitle}
          </Text>
          {peerName ? (
            <Text numberOfLines={1} style={[styles.headerSubtitle, { color: colors.textSecondary }]}>
              {strings.tabs.chatConversationTitle}
            </Text>
          ) : null}
        </View>
        {pvId ? (
          <Pressable
            accessibilityLabel={strings.tabs.chatMoreOptions}
            accessibilityRole="button"
            hitSlop={8}
            onPress={() => setIsConversationMenuVisible(true)}
            style={({ pressed }) => [
              styles.headerMenuButton,
              pressed ? styles.pressed : null,
            ]}>
            <View style={styles.verticalMenuDots}>
              <View style={[styles.verticalMenuDot, { backgroundColor: colors.text }]} />
              <View style={[styles.verticalMenuDot, { backgroundColor: colors.text }]} />
              <View style={[styles.verticalMenuDot, { backgroundColor: colors.text }]} />
            </View>
          </Pressable>
        ) : null}
      </View>
      {headerError ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
          {headerError}
        </Text>
      ) : null}

      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.flex}>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={adTitle ?? strings.tabs.chatAdLabel}
          onPress={() =>
            router.push({
              pathname: '/ad/[shortLink]',
              params: { shortLink: adShortLink },
            })
          }
          style={({ pressed }) => [
            styles.adCard,
            { borderBottomColor: colors.border, backgroundColor: colors.backgroundElement },
            pressed ? styles.pressed : null,
          ]}>
          {imageUri ? (
            <Image contentFit="cover" source={{ uri: imageUri }} style={styles.adImage} />
          ) : (
            <View style={[styles.adImage, styles.imagePlaceholder, { backgroundColor: colors.backgroundElement }]}>
              <Text style={[styles.imagePlaceholderText, { color: colors.textSubtle }]}>
                {strings.tabs.chatNoImagePlaceholder}
              </Text>
            </View>
          )}
          <View style={styles.adDetails}>
            <Text numberOfLines={2} style={[styles.adTitle, { color: colors.textSecondary }]}>
              {adTitle ?? (adQuery.isError ? strings.tabs.chatAdLoadingError : strings.common.loading)}
            </Text>
          </View>
        </Pressable>

        {userQuery.isError ? (
          <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
            {getAuthErrorMessage(userQuery.error, strings.tabs.chatLoadingError)}
          </Text>
        ) : null}
        {socketError ? (
          <View style={styles.historyError}>
            <Text
              accessibilityRole="alert"
              style={[styles.error, styles.historyErrorText, { color: colors.error }]}>
              {socketError}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const socket = socketRef.current;
                if (!socket) {
                  setSocketError(strings.tabs.chatConnectionError);
                  return;
                }
                setSocketError('');
                if (socket.connected) {
                  historyRetryRef.current?.();
                } else {
                  socket.connect();
                }
              }}
              style={({ pressed }) => [pressed ? styles.pressed : null]}>
              <Text style={{ color: colors.primary }}>
                {strings.tabs.chatMessageLoadingRetry}
              </Text>
            </Pressable>
          </View>
        ) : historyLoaded ? (
          <FlatList
            ref={messageListRef}
            data={messages}
            inverted
            keyExtractor={(item) => item._id}
            contentContainerStyle={
              messages.length || isConversationDeleted
                ? styles.messageList
                : styles.emptyMessages
            }
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              isConversationDeleted ? (
                <ChatDeletionNotice
                  colors={colors}
                  deletedAt={
                    isDeletedByMe
                      ? deleteInfo?.deletedByMeAt
                      : deleteInfo?.deletedByPeerAt
                  }
                  isDeletedByMe={isDeletedByMe}
                />
              ) : undefined
            }
            onScrollToIndexFailed={({ index, averageItemLength }) => {
              const list = messageListRef.current;
              if (!list) return;
              list.scrollToOffset({ offset: averageItemLength * index, animated: true });
              setTimeout(
                () => list.scrollToIndex({ index, animated: true, viewPosition: 0.5 }),
                100,
              );
            }}
            ListEmptyComponent={
              isConversationDeleted ? undefined : (
                <Text style={[styles.emptyText, { color: colors.textSecondary }]}>
                  {strings.tabs.chatNoMessages}
                </Text>
              )
            }
            renderItem={({ item }) => (
              <MessageBubble
                message={item}
                isMine={String(item.senderId) === String(userId)}
                colors={colors}
                onPress={setSelectedMessage}
                onRepliedToPress={jumpToMessage}
              />
            )}
          />
        ) : (
          <View style={styles.loading}>
            <ActivityIndicator color={colors.primary} />
            <Text style={{ color: colors.textSecondary }}>{strings.common.loading}</Text>
          </View>
        )}

        {sendError ? (
          <Text accessibilityRole="alert" style={[styles.sendError, { color: colors.error }]}>
            {sendError}
          </Text>
        ) : null}
        {actionNotice ? (
          <Text style={[styles.actionNotice, { color: colors.primary }]}>{actionNotice}</Text>
        ) : null}
        <View style={[styles.composer, { borderTopColor: colors.border }]}>
          {replyingTo ? (
            <View style={[styles.replyPreview, { backgroundColor: colors.backgroundElement }]}>
              <View style={styles.replyPreviewText}>
                <Text style={[styles.replyPreviewLabel, { color: colors.primary }]}>
                  {strings.tabs.chatReplyingTo}
                </Text>
                <Text numberOfLines={1} style={{ color: colors.textSecondary }}>
                  {createReplySnapshot(replyingTo).content}
                </Text>
              </View>
              <Pressable
                accessibilityLabel={strings.tabs.chatCancel}
                accessibilityRole="button"
                hitSlop={8}
                onPress={() => setReplyingTo(null)}>
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={18}
                  tintColor={colors.textSecondary}
                />
              </Pressable>
            </View>
          ) : null}
          {pendingUpload ? (
            <View style={styles.uploadPreview}>
              {pendingUpload.type === 'image' ? (
                <Image contentFit="cover" source={{ uri: pendingUpload.uri }} style={styles.uploadPreviewMedia} />
              ) : (
                <ChatVideo uri={pendingUpload.uri} preview />
              )}
              <View style={[styles.uploadOverlay, { backgroundColor: colors.overlay }]}>
                <ActivityIndicator color={colors.onPrimary} />
                <Text style={{ color: colors.onPrimary }}>{strings.tabs.chatUploadingMedia}</Text>
              </View>
            </View>
          ) : null}
          <View style={styles.composerRow}>
            <Pressable
              accessibilityLabel={strings.tabs.chatSendAction}
              accessibilityRole="button"
              accessibilityState={{
                disabled: !isConnected || !draft.trim() || isConversationDeleted,
              }}
              disabled={!isConnected || !draft.trim() || isConversationDeleted}
              onPress={sendMessage}
              style={({ pressed }) => [
                styles.sendButton,
                { backgroundColor: colors.primary },
                !isConnected || !draft.trim() || isConversationDeleted
                  ? styles.disabled
                  : null,
                pressed ? styles.pressed : null,
              ]}>
              <SymbolView
                name={{ ios: 'arrow.up', android: 'send', web: 'send' }}
                size={20}
                tintColor={colors.onPrimary}
              />
            </Pressable>
            <Pressable
              accessibilityLabel={strings.tabs.chatPickMedia}
              accessibilityRole="button"
              accessibilityState={{
                disabled: !isConnected || isUploadingMedia || isConversationDeleted,
              }}
              disabled={!isConnected || isUploadingMedia || isConversationDeleted}
              onPress={() => void pickAndUploadMedia()}
              style={({ pressed }) => [
                styles.mediaButton,
                isConversationDeleted ? styles.disabled : null,
                pressed ? styles.pressed : null,
              ]}>
              <SymbolView
                name={{ ios: 'paperclip', android: 'attach_file', web: 'attach_file' }}
                size={21}
                tintColor={colors.primary}
              />
            </Pressable>
            <TextInput
              accessibilityLabel={strings.tabs.chatMessagePlaceholder}
              editable={isConnected && !isConversationDeleted}
              maxLength={2000}
              multiline
              onChangeText={setDraft}
              onSubmitEditing={sendMessage}
              placeholder={strings.tabs.chatMessagePlaceholder}
              placeholderTextColor={colors.textSubtle}
              ref={messageInputRef}
              returnKeyType="send"
              style={[
                styles.input,
                { backgroundColor: colors.backgroundElement, color: colors.text },
                isConversationDeleted ? styles.disabled : null,
              ]}
              textAlign="right"
              textAlignVertical="center"
              value={draft}
            />
          </View>
        </View>
      </KeyboardAvoidingView>
      <Modal
        animationType="fade"
        transparent
        visible={selectedMessage !== null}
        onRequestClose={() => setSelectedMessage(null)}>
        <View style={styles.bottomSheetOverlay}>
          <Pressable
            accessibilityRole="button"
            onPress={() => setSelectedMessage(null)}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.overlay, opacity: 0.45 },
            ]}
          />
          {selectedMessage ? (
            <View style={[styles.bottomSheet, { backgroundColor: colors.background }]}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  const message = selectedMessage;
                  setSelectedMessage(null);
                  void copyMessage(message);
                }}
                style={styles.messageAction}>
                <Text style={{ color: colors.text }}>{strings.tabs.chatCopy}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setReplyingTo(selectedMessage);
                  setSelectedMessage(null);
                  setActionNotice('');
                }}
                style={styles.messageAction}>
                <Text style={{ color: colors.text }}>{strings.tabs.chatReply}</Text>
              </Pressable>
              {String(selectedMessage.senderId) === String(userId) ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setDeleteTarget(selectedMessage);
                    setSelectedMessage(null);
                  }}
                  style={styles.messageAction}>
                  <Text style={{ color: colors.error }}>{strings.tabs.chatDelete}</Text>
                </Pressable>
              ) : null}
            </View>
          ) : null}
        </View>
      </Modal>
      <Modal
        animationType="fade"
        transparent
        visible={deleteTarget !== null}
        onRequestClose={() => setDeleteTarget(null)}>
        <View style={styles.bottomSheetOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.common.back}
            onPress={() => setDeleteTarget(null)}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.overlay, opacity: 0.45 },
            ]}
          />
          <View style={[styles.bottomSheet, { backgroundColor: colors.background }]}>
            <Text style={[styles.deleteTitle, { color: colors.text }]}>
              {strings.tabs.chatDeleteLocalTitle}
            </Text>
            <Text style={[styles.deleteDescription, { color: colors.textSecondary }]}>
              {strings.tabs.chatDeleteLocalDescription}
            </Text>
            <View style={styles.deleteActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => setDeleteTarget(null)}
                style={[styles.sheetButton, { borderColor: colors.border }]}>
                <Text style={{ color: colors.textSecondary }}>{strings.tabs.chatCancel}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                onPress={confirmLocalDelete}
                style={[styles.sheetButton, { backgroundColor: colors.error }]}>
                <Text style={{ color: colors.onPrimary }}>{strings.tabs.chatDeleteLocalConfirm}</Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        animationType="fade"
        transparent
        visible={isConversationMenuVisible}
        onRequestClose={() => setIsConversationMenuVisible(false)}>
        <View style={styles.bottomSheetOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.common.back}
            onPress={() => setIsConversationMenuVisible(false)}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.overlay, opacity: 0.45 },
            ]}
          />
          <View style={[styles.bottomSheet, { backgroundColor: colors.background }]}>
            <Text style={[styles.deleteTitle, { color: colors.text }]}>
              {strings.tabs.chatMoreOptions}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setIsConversationMenuVisible(false);
                setIsReportModalVisible(true);
              }}
              style={[
                styles.conversationMenuAction,
                styles.conversationMenuActionSeparator,
                { borderBottomColor: colors.border },
              ]}>
              <SymbolView
                name={{ ios: 'exclamationmark.bubble', android: 'report', web: 'report' }}
                size={20}
                tintColor={colors.textSecondary}
              />
              <Text style={[styles.conversationMenuActionText, { color: colors.text }]}>
                {strings.tabs.chatReportUser}
              </Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setIsConversationMenuVisible(false);
                setPvDeleteError('');
                setIsDeletePvConfirmationVisible(true);
              }}
              style={styles.conversationMenuAction}>
              <SymbolView
                name={{ ios: 'trash', android: 'delete', web: 'delete' }}
                size={20}
                tintColor={colors.error}
              />
              <Text style={[styles.conversationMenuActionText, { color: colors.error }]}>
                {strings.tabs.chatDelete}
              </Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      {pvId && isReportModalVisible ? (
        <ChatReportModal
          colors={colors}
          onClose={() => setIsReportModalVisible(false)}
          pvId={pvId}
          socketRef={pvSocketRef}
          visible
        />
      ) : null}
      <Modal
        animationType="fade"
        transparent
        visible={isDeletePvConfirmationVisible}
        onRequestClose={() => {
          if (!isDeletingPv) setIsDeletePvConfirmationVisible(false);
        }}>
        <View style={styles.bottomSheetOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.common.back}
            disabled={isDeletingPv}
            onPress={() => setIsDeletePvConfirmationVisible(false)}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.overlay, opacity: 0.45 },
            ]}
          />
          <View style={[styles.bottomSheet, { backgroundColor: colors.background }]}>
            <Text style={[styles.deleteTitle, styles.deletePvTitle, { color: colors.text }]}>
              {strings.tabs.chatDeletePvTitle}
            </Text>
            <Text style={[styles.deleteDescription, { color: colors.textSecondary }]}>
              {strings.tabs.chatDeletePvDescription}
            </Text>
            {pvDeleteError ? (
              <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
                {pvDeleteError}
              </Text>
            ) : null}
            <View style={styles.deleteActions}>
              <Pressable
                accessibilityRole="button"
                disabled={isDeletingPv}
                onPress={() => setIsDeletePvConfirmationVisible(false)}
                style={[
                  styles.sheetButton,
                  { borderColor: colors.border },
                  isDeletingPv ? styles.disabled : null,
                ]}>
                <Text style={{ color: colors.textSecondary }}>{strings.common.back}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={isDeletingPv}
                onPress={confirmPvDelete}
                style={[
                  styles.sheetButton,
                  styles.deletePvButton,
                  { backgroundColor: colors.error },
                  isDeletingPv ? styles.disabled : null,
                ]}>
                <Text style={{ color: colors.onPrimary }}>
                  {isDeletingPv ? strings.common.loading : strings.tabs.chatDeletePvConfirm}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function ChatDeletionNotice({
  colors,
  deletedAt,
  isDeletedByMe,
}: {
  colors: (typeof Colors)[keyof typeof Colors];
  deletedAt?: string | null;
  isDeletedByMe: boolean;
}) {
  const relativeTime = formatRelativeChatTime(deletedAt);

  return (
    <View style={[styles.messageRow, styles.otherMessage]}>
      <View
        style={[
          styles.messageBubble,
          styles.deletionMessage,
          { backgroundColor: colors.backgroundElement },
        ]}>
        <Text style={{ color: colors.text, textAlign: 'right' }}>
          {isDeletedByMe ? strings.tabs.chatDeletedByMe : strings.tabs.chatDeletedByPeer}
        </Text>
        {relativeTime ? (
          <Text style={[styles.messageTime, { color: colors.textSubtle }]}>
            {relativeTime}
          </Text>
        ) : null}
        <Text style={[styles.deletionRetentionText, { color: colors.textSecondary }]}>
          {strings.tabs.chatDeletedByPeerNotice}
        </Text>
      </View>
    </View>
  );
}

function MessageBubble({
  message,
  isMine,
  colors,
  onPress,
  onRepliedToPress,
}: {
  message: ChatMessage;
  isMine: boolean;
  colors: (typeof Colors)[keyof typeof Colors];
  onPress: (message: ChatMessage) => void;
  onRepliedToPress: (messageId: string) => void;
}) {
  const repliedTo = message.repliedTo;

  return (
    <View
      style={[
        styles.messageRow,
        isMine ? styles.ownMessage : styles.otherMessage,
      ]}>
      <View
        style={[
          styles.messageBubble,
          { backgroundColor: isMine ? colors.lightBlue : colors.backgroundElement },
        ]}>
        {repliedTo ? (
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.tabs.chatReplyingTo}
            onPress={() => onRepliedToPress(repliedTo.messageId)}
            style={[
              styles.messageReplyQuote,
              { borderRightColor: isMine ? colors.onPrimary : colors.primary },
            ]}>
            <Text
              numberOfLines={2}
              style={{
                color: isMine ? colors.text : colors.textSecondary,
                fontSize: 11,
                textAlign: 'right',
              }}>
              {repliedTo.content}
            </Text>
          </Pressable>
        ) : null}
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={message.content.text ?? strings.tabs.chatReplyingTo}
          onPress={() => onPress(message)}
          style={styles.messageContentAction}>
          {message.content.text ? (
            <Text style={{ color: isMine ? colors.text : colors.text, textAlign: 'right' }}>
              {message.content.text}
            </Text>
          ) : null}
          {message.content.media ? (
            message.type === 'video' ? (
              <ChatVideo uri={message.content.media.url} />
            ) : (
              <Image
                contentFit="cover"
                source={{ uri: message.content.media.url }}
                style={styles.messageMedia}
              />
            )
          ) : null}
          <View style={styles.messageMeta}>
            {isMine ? (
              <Text
                accessibilityLabel={message.isRead ? 'پیام خوانده شد' : 'پیام خوانده نشد'}
                style={[
                  styles.readStatus,
                  { color: message.isRead ? colors.textSubtle : colors.textSubtle },
                ]}>
                {message.isRead ? '✓✓' : '✓'}
              </Text>
            ) : null}
            <Text style={[styles.messageTime, { color: isMine ? colors.textSubtle : colors.textSubtle }]}>
              {formatChatTime(message.createdAt)}
            </Text>
          </View>
        </Pressable>
      </View>
    </View>
  );
}

function ChatVideo({ uri, preview = false }: { uri: string; preview?: boolean }) {
  const player = useVideoPlayer(uri, (videoPlayer) => {
    videoPlayer.loop = preview;
    videoPlayer.muted = preview;
    if (preview) videoPlayer.play();
  });

  return (
    <VideoView
      contentFit="cover"
      nativeControls={!preview}
      player={player}
      style={preview ? styles.uploadPreviewMedia : styles.messageMedia}
    />
  );
}

const styles = StyleSheet.create({
  safeArea: { flex: 1 },
  flex: { flex: 1 },
  header: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    minHeight: 52,
    paddingHorizontal: Spacing.three,
  },
  backButton: { alignItems: 'center', height: 44, justifyContent: 'center', width: 40 },
  headerMenuButton: { alignItems: 'center', height: 44, justifyContent: 'center', width: 40 },
  verticalMenuDots: { alignItems: 'center', gap: 3 },
  verticalMenuDot: { borderRadius: 2, height: 4, width: 4 },
  headerText: { flex: 1, gap: Spacing.half },
  headerTitle: { fontSize: 16, fontWeight: '400', textAlign: 'right' },
  headerSubtitle: { fontSize: 11, textAlign: 'right' },
  adCard: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    padding: Spacing.two,
  },
  adImage: { borderRadius: 10, height: 40, width: 40 },
  imagePlaceholder: { alignItems: 'center', justifyContent: 'center' },
  imagePlaceholderText: { fontSize: 9, lineHeight: 11, textAlign: 'center' },
  adDetails: { flex: 1, gap: Spacing.one },
  adTitle: { fontSize: 12, fontWeight: '500', textAlign: 'right' },
  error: { paddingHorizontal: Spacing.three, paddingTop: Spacing.two, textAlign: 'right' },
  historyError: {
    alignItems: 'center',
    flex: 1,
    gap: Spacing.two,
    justifyContent: 'center',
    padding: Spacing.three,
  },
  historyErrorText: { textAlign: 'center' },
  loading: { alignItems: 'center', flex: 1, gap: Spacing.two, justifyContent: 'center' },
  messageList: { gap: Spacing.two, padding: Spacing.three },
  emptyMessages: { flexGrow: 1, justifyContent: 'center', padding: Spacing.three },
  emptyText: { fontSize: 14, textAlign: 'center' },
  messageRow: { maxWidth: '88%', position: 'relative' },
  ownMessage: { alignSelf: 'flex-end', alignItems: 'flex-end' },
  otherMessage: { alignSelf: 'flex-start', alignItems: 'flex-start' },
  messageBubble: { borderRadius: 14, gap: Spacing.one, maxWidth: '100%', padding: Spacing.two },
  deletionMessage: { minWidth: 180 },
  deletionRetentionText: { fontSize: 11, lineHeight: 17, textAlign: 'right' },
  messageContentAction: { alignSelf: 'stretch', gap: Spacing.one },
  messageMedia: { borderRadius: 10, height: 190, width: 240 },
  messageReplyQuote: { borderRightWidth: 2, paddingEnd: Spacing.two },
  messageAction: { alignItems: 'center', paddingVertical: Spacing.two, width: '100%' },
  conversationMenuAction: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    minHeight: 48,
    paddingVertical: Spacing.two,
  },
  conversationMenuActionText: { flex: 1, fontSize: 14, textAlign: 'right' },
  conversationMenuActionSeparator: { borderBottomWidth: StyleSheet.hairlineWidth },
  messageMeta: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    gap: Spacing.one,
    justifyContent: 'flex-start',
    width: '100%',
  },
  messageTime: { fontSize: 10, textAlign: 'right' },
  readStatus: { fontSize: 11, letterSpacing: -2 },
  sendError: { paddingHorizontal: Spacing.three, textAlign: 'right' },
  actionNotice: { paddingHorizontal: Spacing.three, textAlign: 'right' },
  composer: {
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
    padding: Spacing.two,
  },
  composerRow: { alignItems: 'center', flexDirection: 'row-reverse', gap: Spacing.one },
  input: {
    borderRadius: 20,
    flex: 1,
    fontFamily: FontFamilies.regular,
    fontSize: 14,
    maxHeight: 120,
    minHeight: 44,
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
    writingDirection: 'rtl',
  },
  mediaButton: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 36,
  },
  sendButton: { alignItems: 'center', borderRadius: 22, height: 44, justifyContent: 'center', width: 44 },
  replyPreview: {
    alignItems: 'center',
    borderRadius: 12,
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  replyPreviewText: { flex: 1, gap: Spacing.one },
  replyPreviewLabel: { fontSize: 12, fontWeight: '600', textAlign: 'right' },
  uploadPreview: {
    alignSelf: 'flex-end',
    borderRadius: 12,
    height: 132,
    overflow: 'hidden',
    width: 176,
  },
  uploadPreviewMedia: { height: '100%', width: '100%' },
  uploadOverlay: {
    alignItems: 'center',
    bottom: 0,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    justifyContent: 'center',
    left: 0,
    position: 'absolute',
    right: 0,
    top: 0,
  },
  bottomSheetOverlay: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  bottomSheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    gap: Spacing.three,
    padding: Spacing.three,
  },
  deleteTitle: { fontSize: 17, fontWeight: '600', textAlign: 'right' },
  deletePvTitle: { fontSize: 16, fontWeight: '500' },
  deleteDescription: { fontSize: 14, lineHeight: 22, textAlign: 'right' },
  deleteActions: { flexDirection: 'row-reverse', gap: Spacing.four, justifyContent: 'flex-start' },
  sheetButton: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    flex: 1,
    justifyContent: 'center',
    minHeight: 44,
  },
  deletePvButton: { borderWidth: 0 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.75 },
});
