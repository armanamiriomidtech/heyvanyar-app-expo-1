import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { Redirect, router, useFocusEffect } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { VideoView, useVideoPlayer } from 'expo-video';
import { useCallback, useEffect, useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  FlatList,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  TextInput,
  useWindowDimensions,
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
import { useAppConfig } from '@/features/app-config/AppConfigGate';
import { ChatReportModal } from '@/features/chat/ChatReportModal';
import {
  formatChatDateTime,
  formatChatTime,
  formatRelativeChatTime,
} from '@/features/chat/format';
import { createChatSocket } from '@/features/chat/socket';
import {
  chatBlockStatusSchema,
  chatMessageSchema,
  chatMessagesResponseSchema,
  chatPvHeaderSchema,
  type ChatBlockStatus,
  type ChatDeleteInfo,
  type ChatMessage,
  type ChatPvHeader,
} from '@/features/chat/types';
import {
  abortChatMediaController,
  clearChatMediaController,
  registerChatMediaController,
  useChatMediaUploadStore,
  type ChatMediaUpload,
} from '@/features/chat/chatMediaUploadStore';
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

async function sendUploadedMediaMessage(
  adShortLink: string,
  pvId: string | undefined,
  userId: number,
  type: 'image',
  uploaded: Awaited<ReturnType<typeof uploadChatMedia>>,
  format: string,
  replyingTo: ChatMessage | null,
  signal: AbortSignal,
): Promise<void> {
  const session = await readAuthSession();
  if (!session) throw new Error(strings.auth.sessionExpired);

  const socket = createChatSocket('chat-message', session.accessToken, userId);
  try {
    await new Promise<void>((resolve, reject) => {
      let settled = false;
      let messageSent = false;
      let timeout: ReturnType<typeof setTimeout> | null = null;
      const finish = (error?: Error) => {
        if (settled) return;
        settled = true;
        if (timeout) clearTimeout(timeout);
        signal.removeEventListener('abort', handleAbort);
        if (error) reject(error);
        else resolve();
      };
      const handleAbort = () => finish(new Error(strings.tabs.chatSendError));
      const send = () => {
        if (messageSent || settled) return;
        messageSent = true;
        socket.emit(
          'createMessage',
          {
            adShortLink: pvId ?? adShortLink,
            messageType: type,
            senderId: userId,
            media: {
              url: uploaded.fullUrl,
              size: uploaded.size,
              format,
            },
            ...(replyingTo ? { repliedTo: createReplySnapshot(replyingTo) } : {}),
          },
          (response: unknown) => {
            if (typeof response === 'object' && response !== null) {
              const ack = response as { success?: unknown; message?: unknown };
              if (ack.success === false) {
                finish(
                  new Error(
                    typeof ack.message === 'string'
                      ? ack.message
                      : strings.tabs.chatSendError,
                  ),
                );
                return;
              }
            }
            finish();
          },
        );
      };
      const handleNewMessage = (payload: unknown) => {
        const parsed = chatMessageSchema.safeParse(payload);
        if (
          parsed.success &&
          String(parsed.data.senderId) === String(userId) &&
          parsed.data.content.media?.url === uploaded.fullUrl
        ) {
          finish();
        }
      };

      if (signal.aborted) {
        handleAbort();
        return;
      }
      signal.addEventListener('abort', handleAbort, { once: true });
      timeout = setTimeout(
        () => finish(new Error(strings.tabs.chatConnectionError)),
        15_000,
      );
      socket.on('connect', send);
      socket.on('newMessage', handleNewMessage);
      socket.on('exception', () => finish(new Error(strings.tabs.chatSendError)));
      socket.on('connect_error', (error: Error) => finish(error));
      socket.on('disconnect', () =>
        finish(new Error(strings.tabs.chatConnectionError)),
      );
      socket.connect();
      if (socket.connected) send();
    });
  } finally {
    socket.removeAllListeners();
    socket.disconnect();
  }
}

export default function ChatConversationScreen({
  adShortLink,
  pvId,
}: ChatConversationScreenProps) {
  const { requestFeature } = useAppConfig();
  const status = useAuthStore((state) => state.status);
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const userQuery = useQuery({
    queryKey: ['chat-user'],
    queryFn: getCurrentUser,
    enabled: status === 'authenticated',
    retry: false,
  });
  const conversationKey = pvId ?? adShortLink;
  const activeMediaUpload = useChatMediaUploadStore(
    (state) => state.uploads[conversationKey] ?? null,
  );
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
  const [chatBlockStatus, setChatBlockStatus] = useState<ChatBlockStatus | null>(null);
  const [chatBlockError, setChatBlockError] = useState('');
  const [chatBlockAction, setChatBlockAction] = useState<'block' | 'unblock' | null>(null);
  const [isChatBlockActionPending, setIsChatBlockActionPending] = useState(false);
  const [sendError, setSendError] = useState('');
  const [actionNotice, setActionNotice] = useState('');
  const [replyingTo, setReplyingTo] = useState<ChatMessage | null>(null);
  const [selectedMessage, setSelectedMessage] = useState<ChatMessage | null>(null);
  const [editTarget, setEditTarget] = useState<ChatMessage | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [deleteTarget, setDeleteTarget] = useState<ChatMessage | null>(null);
  const [isConversationMenuVisible, setIsConversationMenuVisible] = useState(false);
  const [isReportModalVisible, setIsReportModalVisible] = useState(false);
  const [isDeletePvConfirmationVisible, setIsDeletePvConfirmationVisible] = useState(false);
  const [isDeletingPv, setIsDeletingPv] = useState(false);
  const [pvDeleteError, setPvDeleteError] = useState('');
  const [fullScreenImageUri, setFullScreenImageUri] = useState<string | null>(null);
  const [fullScreenImageSourceSize, setFullScreenImageSourceSize] = useState<{
    width: number;
    height: number;
  } | null>(null);
  const [isUploadingMedia, setIsUploadingMedia] = useState(false);
  const [isEditingSelectedImage, setIsEditingSelectedImage] = useState(false);
  const [mediaPreviewError, setMediaPreviewError] = useState('');
  const { width: windowWidth, height: windowHeight } = useWindowDimensions();
  const maxImageWidth = Math.max(1, windowWidth - Spacing.four * 2);
  const maxImageHeight = Math.max(1, windowHeight - Spacing.four * 5);
  const imageScale = fullScreenImageSourceSize
    ? Math.min(
        maxImageWidth / fullScreenImageSourceSize.width,
        maxImageHeight / fullScreenImageSourceSize.height,
      )
    : null;
  const fullScreenImageSize =
    fullScreenImageSourceSize && imageScale != null && Number.isFinite(imageScale) && imageScale > 0
      ? {
          width: fullScreenImageSourceSize.width * imageScale,
          height: fullScreenImageSourceSize.height * imageScale,
        }
      : null;
  const closeFullScreenImage = () => {
    setFullScreenImageUri(null);
    setFullScreenImageSourceSize(null);
  };
  const openFullScreenImage = (uri: string) => {
    setFullScreenImageUri(uri);
    setFullScreenImageSourceSize(null);
  };
  useFocusEffect(
    useCallback(
      () => () => {
        const upload = useChatMediaUploadStore.getState().uploads[conversationKey];
        if (upload?.status !== 'uploading') return;

        abortChatMediaController(conversationKey);
        useChatMediaUploadStore.getState().removeUpload(conversationKey);
        setIsUploadingMedia(false);
      },
      [conversationKey],
    ),
  );
  const pickerLock = useRef(false);
  const socketRef = useRef<Socket | null>(null);
  const pvSocketRef = useRef<Socket | null>(null);
  const chatBlockStatusRef = useRef<ChatBlockStatus | null>(null);
  const activePvIdRef = useRef<string | undefined>(pvId);
  const isConversationDeletedRef = useRef(false);
  const messageListRef = useRef<FlatList<ChatMessage>>(null);
  const messageInputRef = useRef<ComponentRef<typeof TextInput>>(null);
  const historyRetryRef = useRef<(() => void) | null>(null);
  const pendingPvDeleteRef = useRef(false);
  const pvDeleteTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const pendingChatBlockActionRef = useRef<'block' | 'unblock' | null>(null);
  const userId = userQuery.data?.id;
  const isDeletedByMe =
    Boolean(deleteInfo?.isDeletedByMe) || Boolean(pvHeader?.isDeletedByMe);
  const isDeletedByPeer = deleteInfo?.isDeletedByPeer ?? false;
  const isConversationDeleted = isDeletedByMe || isDeletedByPeer;
  const isChatBlocked = chatBlockStatus?.isBlocked ?? false;
  const isComposerDisabled = !isConnected || isConversationDeleted || isChatBlocked;
  const isMediaPickerDisabled =
    isComposerDisabled || isUploadingMedia || activeMediaUpload !== null;

  useEffect(() => {
    if (status !== 'authenticated' || userId == null) return;
    activePvIdRef.current = pvId;
    isConversationDeletedRef.current = false;
    let active = true;
    let historyTimeout: ReturnType<typeof setTimeout> | undefined;

    void readAuthSession()
      .then((session) => {
        if (!active) return;
        setPvHeader(null);
        setHeaderError('');
        setDeleteInfo(null);
        chatBlockStatusRef.current = null;
        setChatBlockStatus(null);
        setChatBlockError('');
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
        const refreshChatBlockStatus = () => {
          if (!pvId) return;
          socket.timeout(10_000).emit(
            'getChatBlockStatus',
            { pvId },
            (timeoutError: Error | null, response: unknown) => {
              if (!active) return;
              if (timeoutError) {
                setChatBlockError(strings.tabs.chatBlockStatusError);
                return;
              }
              const parsed = chatBlockStatusSchema.safeParse(response);
              if (!parsed.success || parsed.data.pvId !== pvId) {
                setChatBlockError(strings.tabs.chatBlockStatusError);
                return;
              }
              chatBlockStatusRef.current = parsed.data;
              setChatBlockStatus(parsed.data);
              setChatBlockError('');
            },
          );
        };
        const handleChatBlockStatusChange = (payload: unknown) => {
          const parsed = chatBlockStatusSchema.safeParse(payload);
          if (parsed.success) refreshChatBlockStatus();
        };
        socket.on('chatUserBlocked', handleChatBlockStatusChange);
        socket.on('chatUserUnblocked', handleChatBlockStatusChange);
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
            setDeleteInfo(parsed.data.deleteInfo ?? null);
            isConversationDeletedRef.current =
              isConversationDeletedRef.current ||
              Boolean(parsed.data.deleteInfo?.isDeletedByMe) ||
              Boolean(parsed.data.deleteInfo?.isDeletedByPeer) ||
              Boolean(parsed.data.isDeletedByMe);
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
          refreshChatBlockStatus();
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
          if (parsed.data.pvId) activePvIdRef.current = parsed.data.pvId;
          setMessages((current) => [
            parsed.data,
            ...current.filter((message) => message._id !== parsed.data._id),
          ]);
          if (String(parsed.data.senderId) === String(userId)) {
            requestAnimationFrame(() => {
              messageListRef.current?.scrollToOffset({ offset: 0, animated: true });
            });
          }
          if (
            activePvIdRef.current &&
            String(parsed.data.senderId) !== String(userId)
          ) {
            socket.emit('markMessagesAsSeen', {
              pvId: activePvIdRef.current,
              messageIds: [parsed.data._id],
            });
          }
          setSendError('');
        });
        const applyMessageUpdate = (payload: unknown) => {
          const parsed = chatMessageSchema.safeParse(payload);
          if (!parsed.success) {
            setSendError(strings.tabs.chatMessageActionError);
            return;
          }
          setMessages((current) =>
            current.map((message) =>
              message._id === parsed.data._id ? parsed.data : message,
            ),
          );
        };
        socket.on('messageUpdated', applyMessageUpdate);
        socket.on('messageDeleted', applyMessageUpdate);
        socket.on(
          'messagesSeen',
          (payload: unknown) => {
            if (typeof payload !== 'object' || payload === null) return;
            const { pvId: seenPvId, messageIds, seenBy } = payload as {
              pvId?: string;
              messageIds?: string[];
              seenBy?: { userId: string | number; seenAt?: string };
            };
            if (seenPvId && seenPvId !== activePvIdRef.current) return;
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
        socket.on('exception', () => {
          const pendingBlockAction = pendingChatBlockActionRef.current;
          if (pendingBlockAction) {
            pendingChatBlockActionRef.current = null;
            setIsChatBlockActionPending(false);
            setChatBlockError(
              pendingBlockAction === 'block'
                ? strings.tabs.chatBlockUserError
                : strings.tabs.chatUnblockUserError,
            );
          }
          setSendError(strings.tabs.chatMessageActionError);
        });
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
      pendingChatBlockActionRef.current = null;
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
    if (
      !text ||
      !socket?.connected ||
      userId == null ||
      isConversationDeletedRef.current ||
      isChatBlocked ||
      chatBlockStatusRef.current?.isBlocked
    ) {
      return;
    }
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

  const confirmChatBlockAction = () => {
    const action = chatBlockAction;
    const socket = socketRef.current;
    if (!action || isChatBlockActionPending || !pvId) return;
    if (!socket?.connected) {
      setChatBlockError(strings.tabs.chatBlockConnectionError);
      return;
    }

    setChatBlockError('');
    setIsChatBlockActionPending(true);
    pendingChatBlockActionRef.current = action;
    socket.timeout(10_000).emit(
      action === 'block' ? 'blockChatUser' : 'unblockChatUser',
      { pvId },
      (timeoutError: Error | null, response: unknown) => {
        pendingChatBlockActionRef.current = null;
        setIsChatBlockActionPending(false);
        if (timeoutError) {
          setChatBlockError(
            action === 'block'
              ? strings.tabs.chatBlockUserError
              : strings.tabs.chatUnblockUserError,
          );
          return;
        }

        const parsed = chatBlockStatusSchema.safeParse(response);
        if (!parsed.success || parsed.data.pvId !== pvId) {
          setChatBlockError(
            action === 'block'
              ? strings.tabs.chatBlockUserError
              : strings.tabs.chatUnblockUserError,
          );
          return;
        }

        chatBlockStatusRef.current = parsed.data;
        setChatBlockStatus(parsed.data);
        setChatBlockError('');
        setActionNotice(
          action === 'block'
            ? strings.tabs.chatBlockUserSuccess
            : strings.tabs.chatUnblockUserSuccess,
        );
        setChatBlockAction(null);
      },
    );
  };

  const pickAndUploadMedia = async (type: 'image') => {
    if (!requestFeature('fileUpload')) return;
    if (
      pickerLock.current ||
      isUploadingMedia ||
      useChatMediaUploadStore.getState().uploads[conversationKey] !== undefined ||
      !isConnected ||
      userId == null ||
      isConversationDeletedRef.current ||
      isChatBlocked ||
      chatBlockStatusRef.current?.isBlocked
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
        mediaTypes: ['images'],
        allowsEditing: false,
        allowsMultipleSelection: false,
      });
      if (result.canceled) return;

      const asset = result.assets[0];
      if (!asset) throw new Error(strings.auth.invalidResponse);
      const mediaType =
        asset.type === 'video' || asset.mimeType?.startsWith('video/') ? 'video' : 'image';
      storedMedia = await savePickedMedia(asset, createMediaKey());
      const format = asset.mimeType?.split('/')[1] ?? mediaType;
      if (isConversationDeletedRef.current || chatBlockStatusRef.current?.isBlocked) return;
      setMediaPreviewError('');
      useChatMediaUploadStore.getState().setUpload(conversationKey, {
        media: storedMedia,
        type: mediaType,
        format,
        status: 'preview',
        replyingTo,
      });
      storedMedia = null;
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
      setIsUploadingMedia(false);
      pickerLock.current = false;
    }
  };

  const handleCloseSelectedMedia = async () => {
    const upload = useChatMediaUploadStore.getState().uploads[conversationKey];
    if (!upload || isEditingSelectedImage) return;
    const wasUploading = upload.status === 'uploading';
    const controllerWasAborted = wasUploading
      ? abortChatMediaController(conversationKey)
      : false;
    useChatMediaUploadStore.getState().removeUpload(conversationKey);
    setMediaPreviewError('');
    if (!wasUploading || !controllerWasAborted) {
      try {
        await deleteStoredMedia(upload.media.key, upload.media.uri);
      } catch (error) {
        setSendError(getAuthErrorMessage(error, strings.tabs.chatSendError));
      }
    }
  };

  const handleEditSelectedImage = async () => {
    const upload = useChatMediaUploadStore.getState().uploads[conversationKey];
    if (
      !upload ||
      upload.type !== 'image' ||
      upload.status === 'uploading' ||
      isUploadingMedia ||
      pickerLock.current ||
      isEditingSelectedImage ||
      Platform.OS === 'web'
    ) {
      return;
    }
    pickerLock.current = true;
    setIsEditingSelectedImage(true);
    setMediaPreviewError('');
    try {
      const hasBeenEdited = upload.hasBeenEdited === true;
      const result = await ImagePicker.launchImageLibraryAsync({
        mediaTypes: ['images'],
        allowsEditing: !hasBeenEdited,
        allowsMultipleSelection: false,
        quality: 1,
      });
      if (result.canceled) return;

      const asset = result.assets[0];
      if (!asset) throw new Error(strings.auth.invalidResponse);
      const media = await savePickedMedia(asset, createMediaKey());
      useChatMediaUploadStore.getState().updateUpload(conversationKey, {
        media,
        format: asset.mimeType?.split('/')[1] ?? 'image',
        hasBeenEdited: !hasBeenEdited,
        status: 'preview',
        error: '',
      });
      await deleteStoredMedia(upload.media.key, upload.media.uri);
    } catch (error) {
      setMediaPreviewError(getAuthErrorMessage(error, strings.tabs.chatSendError));
    } finally {
      pickerLock.current = false;
      setIsEditingSelectedImage(false);
    }
  };

  const handleSendSelectedMedia = async () => {
    if (!requestFeature('fileUpload')) return;
    const upload = useChatMediaUploadStore.getState().uploads[conversationKey];
    if (upload?.type === 'video') {
      await handleCloseSelectedMedia();
      return;
    }
    if (
      !upload ||
      upload.status === 'uploading' ||
      isEditingSelectedImage ||
      isUploadingMedia ||
      !isConnected ||
      userId == null ||
      isConversationDeletedRef.current ||
      isChatBlocked ||
      chatBlockStatusRef.current?.isBlocked
    ) {
      return;
    }
    setIsUploadingMedia(true);
    setMediaPreviewError('');
    const controller = new AbortController();
    registerChatMediaController(conversationKey, controller);
    useChatMediaUploadStore.getState().updateUpload(conversationKey, {
      status: 'uploading',
      error: '',
    });
    let shouldDeleteStoredMedia = false;
    try {
      const uploaded = await uploadChatMedia(
        upload.media.key,
        upload.media.uri,
        upload.media.fileName,
        upload.type,
        pvId,
        controller.signal,
      );
      if (controller.signal.aborted) {
        shouldDeleteStoredMedia = true;
        const currentUpload = useChatMediaUploadStore.getState().uploads[conversationKey];
        if (currentUpload?.media.key === upload.media.key) {
          useChatMediaUploadStore.getState().removeUpload(conversationKey);
        }
        return;
      }
      if (isConversationDeletedRef.current || chatBlockStatusRef.current?.isBlocked) {
        throw new Error(strings.tabs.chatSendError);
      }
      await sendUploadedMediaMessage(
        adShortLink,
        pvId,
        userId,
        upload.type,
        uploaded,
        upload.format,
        upload.replyingTo,
        controller.signal,
      );
      if (controller.signal.aborted) {
        shouldDeleteStoredMedia = true;
        const currentUpload = useChatMediaUploadStore.getState().uploads[conversationKey];
        if (currentUpload?.media.key === upload.media.key) {
          useChatMediaUploadStore.getState().removeUpload(conversationKey);
        }
        return;
      }
      shouldDeleteStoredMedia = true;
      if (socketRef.current?.connected) {
        historyRetryRef.current?.();
        setReplyingTo(null);
        setSelectedMessage(null);
      }
      const currentUpload = useChatMediaUploadStore.getState().uploads[conversationKey];
      if (currentUpload?.media.key === upload.media.key) {
        useChatMediaUploadStore.getState().removeUpload(conversationKey);
      }
    } catch (error) {
      if (controller.signal.aborted) {
        shouldDeleteStoredMedia = true;
        const currentUpload = useChatMediaUploadStore.getState().uploads[conversationKey];
        if (currentUpload?.media.key === upload.media.key) {
          useChatMediaUploadStore.getState().removeUpload(conversationKey);
        }
      } else {
        const message = getAuthErrorMessage(error, strings.tabs.chatSendError);
        const currentUpload = useChatMediaUploadStore.getState().uploads[conversationKey];
        if (currentUpload?.media.key === upload.media.key) {
          useChatMediaUploadStore.getState().updateUpload(conversationKey, {
            status: 'failed',
            error: message,
          });
          if (socketRef.current) setSendError(message);
        }
      }
    } finally {
      clearChatMediaController(conversationKey, controller);
      if (shouldDeleteStoredMedia) {
        try {
          await deleteStoredMedia(upload.media.key, upload.media.uri);
        } catch (error) {
          if (socketRef.current) {
            setSendError(getAuthErrorMessage(error, strings.tabs.chatSendError));
          }
        }
      }
      if (socketRef.current) setIsUploadingMedia(false);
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

  const confirmMessageDelete = () => {
    if (!deleteTarget || String(deleteTarget.senderId) !== String(userId)) return;
    const socket = socketRef.current;
    if (!socket?.connected) {
      setSendError(strings.tabs.chatConnectionError);
      return;
    }
    socket.emit('deleteMessage', { messageId: deleteTarget._id });
    setDeleteTarget(null);
    setSendError('');
  };

  const confirmMessageEdit = () => {
    const text = editDraft.trim();
    if (
      !editTarget ||
      editTarget.type !== 'text' ||
      String(editTarget.senderId) !== String(userId) ||
      !text
    ) {
      return;
    }
    const socket = socketRef.current;
    if (!socket?.connected) {
      setSendError(strings.tabs.chatConnectionError);
      return;
    }
    socket.emit('editMessage', { messageId: editTarget._id, text });
    setEditTarget(null);
    setEditDraft('');
    setSendError('');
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
              messages.length ||
              isConversationDeleted ||
              activeMediaUpload?.status === 'uploading'
                ? styles.messageList
                : styles.emptyMessages
            }
            keyboardShouldPersistTaps="handled"
            ListHeaderComponent={
              <>
                {activeMediaUpload?.status === 'uploading' ? (
                  <PendingChatMediaUpload
                    colors={colors}
                    onCancel={() => void handleCloseSelectedMedia()}
                    upload={activeMediaUpload}
                  />
                ) : null}
                {isConversationDeleted ? (
                  <ChatDeletionNotice
                    colors={colors}
                    deletedAt={
                      isDeletedByMe
                        ? deleteInfo?.deletedByMeAt
                        : deleteInfo?.deletedByPeerAt
                    }
                    isDeletedByMe={isDeletedByMe}
                  />
                ) : null}
              </>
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
              isConversationDeleted || activeMediaUpload?.status === 'uploading' ? undefined : (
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
                onImagePress={openFullScreenImage}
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

        {chatBlockStatus?.isBlocked ? (
          <Text style={[styles.chatBlockNotice, { color: colors.error }]}>
            {chatBlockStatus.blockedByMe
              ? strings.tabs.chatBlockedByMeNotice
              : strings.tabs.chatBlockedByPeerNotice}
          </Text>
        ) : null}
        {chatBlockError && chatBlockAction === null ? (
          <Text accessibilityRole="alert" style={[styles.sendError, { color: colors.error }]}>
            {chatBlockError}
          </Text>
        ) : null}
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
          <View style={styles.composerRow}>
            <Pressable
              accessibilityLabel={strings.tabs.chatSendAction}
              accessibilityRole="button"
              accessibilityState={{ disabled: isComposerDisabled || !draft.trim() }}
              disabled={isComposerDisabled || !draft.trim()}
              onPress={sendMessage}
              style={({ pressed }) => [
                styles.sendButton,
                { backgroundColor: colors.primary },
                isComposerDisabled || !draft.trim() ? styles.disabled : null,
                pressed ? styles.pressed : null,
              ]}>
              <SymbolView
                name={{ ios: 'arrow.up', android: 'send', web: 'send' }}
                size={20}
                tintColor={colors.onPrimary}
              />
            </Pressable>
            <Pressable
              accessibilityLabel={strings.tabs.chatPickImage}
              accessibilityRole="button"
              accessibilityState={{ disabled: isMediaPickerDisabled }}
              disabled={isMediaPickerDisabled}
              onPress={() => void pickAndUploadMedia('image')}
              style={({ pressed }) => [
                styles.mediaButton,
                isMediaPickerDisabled ? styles.disabled : null,
                pressed ? styles.pressed : null,
              ]}>
              <SymbolView
                name={{ ios: 'photo', android: 'image', web: 'image' }}
                size={21}
                tintColor={colors.primary}
              />
            </Pressable>
            <TextInput
              accessibilityLabel={strings.tabs.chatMessagePlaceholder}
              editable={!isComposerDisabled}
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
                isComposerDisabled ? styles.disabled : null,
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
              {String(selectedMessage.senderId) === String(userId) &&
              !selectedMessage.deletedByUserAt &&
              selectedMessage.type === 'text' ? (
                <Pressable
                  accessibilityRole="button"
                  onPress={() => {
                    setEditDraft(selectedMessage.content.text ?? '');
                    setEditTarget(selectedMessage);
                    setSelectedMessage(null);
                  }}
                  style={styles.messageAction}>
                  <Text style={{ color: colors.text }}>
                    {strings.tabs.chatEditMessage}
                  </Text>
                </Pressable>
              ) : null}
              {String(selectedMessage.senderId) === String(userId) &&
              !selectedMessage.deletedByUserAt ? (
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
              {strings.tabs.chatDeleteMessageTitle}
            </Text>
            <Text style={[styles.deleteDescription, { color: colors.textSecondary }]}>
              {strings.tabs.chatDeleteMessageDescription}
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
                onPress={confirmMessageDelete}
                style={[styles.sheetButton, { backgroundColor: colors.error }]}>
                <Text style={{ color: colors.onPrimary }}>
                  {strings.tabs.chatDeleteMessageConfirm}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        animationType="fade"
        transparent
        visible={editTarget !== null}
        onRequestClose={() => {
          setEditTarget(null);
          setEditDraft('');
        }}>
        <View style={styles.bottomSheetOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.tabs.chatCancel}
            onPress={() => {
              setEditTarget(null);
              setEditDraft('');
            }}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.overlay, opacity: 0.45 },
            ]}
          />
          <View style={[styles.bottomSheet, { backgroundColor: colors.background }]}>
            <Text style={[styles.deleteTitle, { color: colors.text }]}>
              {strings.tabs.chatEditMessageTitle}
            </Text>
            <TextInput
              accessibilityLabel={strings.tabs.chatEditMessageTitle}
              maxLength={2000}
              multiline
              onChangeText={setEditDraft}
              style={[
                styles.editInput,
                { backgroundColor: colors.backgroundElement, color: colors.text },
              ]}
              textAlign="right"
              textAlignVertical="top"
              value={editDraft}
            />
            <View style={styles.deleteActions}>
              <Pressable
                accessibilityRole="button"
                onPress={() => {
                  setEditTarget(null);
                  setEditDraft('');
                }}
                style={[styles.sheetButton, { borderColor: colors.border }]}>
                <Text style={{ color: colors.textSecondary }}>
                  {strings.tabs.chatCancel}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: !editDraft.trim() }}
                disabled={!editDraft.trim()}
                onPress={confirmMessageEdit}
                style={[
                  styles.sheetButton,
                  { backgroundColor: colors.primary },
                  !editDraft.trim() ? styles.disabled : null,
                ]}>
                <Text style={{ color: colors.onPrimary }}>
                  {strings.tabs.chatEditMessageConfirm}
                </Text>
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
                setChatBlockError('');
                setChatBlockAction(chatBlockStatus?.blockedByMe ? 'unblock' : 'block');
              }}
              style={[
                styles.conversationMenuAction,
                styles.conversationMenuActionSeparator,
                { borderBottomColor: colors.border },
              ]}>
              <SymbolView
                name={{ ios: 'hand.raised.fill', android: 'block', web: 'block' }}
                size={20}
                tintColor={chatBlockStatus?.blockedByMe ? colors.primary : colors.error}
              />
              <Text
                style={[
                  styles.conversationMenuActionText,
                  { color: chatBlockStatus?.blockedByMe ? colors.primary : colors.error },
                ]}>
                {chatBlockStatus?.blockedByMe
                  ? strings.tabs.chatUnblockUser
                  : strings.tabs.chatBlockUser}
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
      <Modal
        animationType="fade"
        transparent
        visible={chatBlockAction !== null}
        onRequestClose={() => {
          if (!isChatBlockActionPending) setChatBlockAction(null);
        }}>
        <View style={styles.bottomSheetOverlay}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.tabs.chatCancel}
            disabled={isChatBlockActionPending}
            onPress={() => setChatBlockAction(null)}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.overlay, opacity: 0.45 },
            ]}
          />
          <View style={[styles.bottomSheet, { backgroundColor: colors.background }]}>
            <Text style={[styles.deleteTitle, { color: colors.text }]}>
              {chatBlockAction === 'unblock'
                ? strings.tabs.chatUnblockUserTitle
                : strings.tabs.chatBlockUserTitle}
            </Text>
            <Text style={[styles.deleteDescription, { color: colors.textSecondary }]}>
              {chatBlockAction === 'unblock'
                ? strings.tabs.chatUnblockUserDescription
                : strings.tabs.chatBlockUserDescription}
            </Text>
            {chatBlockError ? (
              <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
                {chatBlockError}
              </Text>
            ) : null}
            <View style={styles.deleteActions}>
              <Pressable
                accessibilityRole="button"
                disabled={isChatBlockActionPending}
                onPress={() => setChatBlockAction(null)}
                style={[
                  styles.sheetButton,
                  { borderColor: colors.border },
                  isChatBlockActionPending ? styles.disabled : null,
                ]}>
                <Text style={{ color: colors.textSecondary }}>{strings.tabs.chatCancel}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={isChatBlockActionPending}
                onPress={confirmChatBlockAction}
                style={[
                  styles.sheetButton,
                  {
                    backgroundColor:
                      chatBlockAction === 'unblock' ? colors.primary : colors.error,
                  },
                  isChatBlockActionPending ? styles.disabled : null,
                ]}>
                <Text style={{ color: colors.onPrimary }}>
                  {isChatBlockActionPending
                    ? strings.common.loading
                    : chatBlockAction === 'unblock'
                      ? strings.tabs.chatUnblockUserConfirm
                      : strings.tabs.chatBlockUserConfirm}
                </Text>
              </Pressable>
            </View>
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
      <Modal
        animationType="fade"
        onRequestClose={() => void handleCloseSelectedMedia()}
        statusBarTranslucent
        visible={
          activeMediaUpload?.status === 'preview' ||
          activeMediaUpload?.status === 'failed'
        }>
        <SafeAreaView style={[styles.photoPreviewModal, { backgroundColor: colors.background }]}>
          <View style={styles.photoPreviewHeader}>
            <Text style={[styles.photoPreviewTitle, { color: colors.text }]}>
              {activeMediaUpload?.type === 'video'
                ? strings.tabs.videoPreviewTitle
                : strings.tabs.photoPreviewTitle}
            </Text>
            <Pressable
              accessibilityLabel={
                activeMediaUpload?.status === 'uploading'
                  ? strings.tabs.chatCancel
                  : strings.tabs.closePhotoPreview
              }
              accessibilityRole="button"
              disabled={isEditingSelectedImage}
              hitSlop={10}
              onPress={() => void handleCloseSelectedMedia()}
              style={styles.photoPreviewClose}>
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                size={22}
                tintColor={colors.text}
              />
            </Pressable>
          </View>
          {activeMediaUpload ? (
            <View
              style={[
                styles.chatMediaPreviewFrame,
                activeMediaUpload.type === 'video' ? styles.chatVideoPreviewFrame : null,
              ]}>
              {activeMediaUpload.type === 'image' ? (
                <Image
                  contentFit="contain"
                  source={{ uri: activeMediaUpload.media.previewUri }}
                  style={styles.chatMediaPreviewMedia}
                />
              ) : (
                <ChatVideo uri={activeMediaUpload.media.previewUri} preview />
              )}
              {activeMediaUpload.status === 'uploading' ? (
                <View style={[styles.uploadStatusBadge, { backgroundColor: colors.overlay }]}>
                  <ActivityIndicator color={colors.onPrimary} />
                  <Text style={{ color: colors.onPrimary }}>
                    {strings.tabs.chatUploadingMedia}
                  </Text>
                </View>
              ) : null}
            </View>
          ) : null}
          {mediaPreviewError || activeMediaUpload?.error ? (
            <Text
              accessibilityRole="alert"
              style={[styles.photoPreviewError, { color: colors.error }]}>
              {mediaPreviewError || activeMediaUpload?.error}
            </Text>
          ) : null}
          <View style={styles.photoPreviewActions}>
            {activeMediaUpload?.status === 'uploading' ? (
              <Pressable
                accessibilityRole="button"
                onPress={() => void handleCloseSelectedMedia()}
                style={({ pressed }) => [
                  styles.photoPreviewButton,
                  { backgroundColor: colors.backgroundElement },
                  pressed ? styles.pressed : null,
                ]}>
                <Text style={[styles.photoPreviewButtonText, { color: colors.text }]}>
                  {strings.tabs.chatCancel}
                </Text>
              </Pressable>
            ) : (
              <>
                {activeMediaUpload?.type === 'image' && Platform.OS !== 'web' ? (
                  <Pressable
                    accessibilityRole="button"
                    disabled={isEditingSelectedImage || isUploadingMedia}
                    onPress={() => void handleEditSelectedImage()}
                    style={({ pressed }) => [
                      styles.photoPreviewButton,
                      { backgroundColor: colors.backgroundElement },
                      isEditingSelectedImage || isUploadingMedia ? styles.disabled : null,
                      pressed ? styles.pressed : null,
                    ]}>
                    {isEditingSelectedImage ? (
                      <ActivityIndicator size="small" color={colors.text} />
                    ) : null}
                    <Text style={[styles.photoPreviewButtonText, { color: colors.text }]}>
                      {activeMediaUpload?.hasBeenEdited
                        ? strings.tabs.reselectPhoto
                        : strings.tabs.editPhoto}
                    </Text>
                  </Pressable>
                ) : null}
                <Pressable
                  accessibilityRole="button"
                  disabled={isEditingSelectedImage || isUploadingMedia}
                  onPress={() => void handleSendSelectedMedia()}
                  style={({ pressed }) => [
                    styles.photoPreviewButton,
                    { backgroundColor: colors.primary },
                    isEditingSelectedImage || isUploadingMedia ? styles.disabled : null,
                    pressed ? styles.pressed : null,
                  ]}>
                  <Text style={[styles.photoPreviewButtonText, { color: colors.onPrimary }]}>
                    {activeMediaUpload?.status === 'failed'
                      ? strings.common.retry
                      : activeMediaUpload?.type === 'video'
                        ? strings.tabs.sendVideo
                        : strings.tabs.sendPhoto}
                  </Text>
                </Pressable>
              </>
            )}
          </View>
        </SafeAreaView>
      </Modal>
      <Modal
        animationType="fade"
        onRequestClose={closeFullScreenImage}
        statusBarTranslucent
        transparent
        visible={fullScreenImageUri !== null}>
        <SafeAreaView style={styles.chatImageViewer}>
          <Pressable
            accessibilityLabel={strings.tabs.adMediaViewerClose}
            accessibilityRole="button"
            onPress={closeFullScreenImage}
            style={StyleSheet.absoluteFill}
          />
          {fullScreenImageUri ? (
            <Pressable
              accessible={false}
              onPress={(event) => event.stopPropagation()}
              style={[
                styles.chatImageViewerPhoto,
                fullScreenImageSize ?? {
                  width: maxImageWidth,
                  height: maxImageHeight,
                },
              ]}>
              <Image
                contentFit="contain"
                onLoad={({ source }) => {
                  if (source.width > 0 && source.height > 0) {
                    setFullScreenImageSourceSize({
                      width: source.width,
                      height: source.height,
                    });
                  }
                }}
                source={{ uri: fullScreenImageUri }}
                style={styles.chatImageViewerImage}
              />
            </Pressable>
          ) : null}
          <Pressable
            accessibilityLabel={strings.tabs.adMediaViewerClose}
            accessibilityRole="button"
            onPress={closeFullScreenImage}
            style={styles.chatImageViewerClose}>
            <SymbolView
              name={{ ios: 'xmark', android: 'close', web: 'close' }}
              size={22}
              tintColor="#FFFFFF"
            />
          </Pressable>
        </SafeAreaView>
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
  onImagePress,
  onRepliedToPress,
}: {
  message: ChatMessage;
  isMine: boolean;
  colors: (typeof Colors)[keyof typeof Colors];
  onPress: (message: ChatMessage) => void;
  onImagePress: (uri: string) => void;
  onRepliedToPress: (messageId: string) => void;
}) {
  const repliedTo = message.repliedTo;
  const mediaUrl = message.content.media?.url;

  if (message.deletedByUserAt) {
    return (
      <View
        style={[
          styles.messageRow,
          isMine ? styles.ownMessage : styles.otherMessage,
        ]}>
        <View
          style={[
            styles.messageBubble,
            styles.deletedMessage,
            { backgroundColor: isMine ? colors.lightBlue : colors.backgroundElement },
          ]}>
          <Text style={{ color: colors.text, textAlign: 'right' }}>
            {strings.tabs.chatMessageDeleted}
          </Text>
          <Text style={[styles.messageTime, { color: colors.textSubtle }]}>
            {formatChatDateTime(message.deletedByUserAt)}
          </Text>
        </View>
      </View>
    );
  }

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
        {message.type === 'video' && message.content.media ? (
          <View style={styles.messageContentAction}>
            {message.content.text ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={message.content.text}
                onPress={() => onPress(message)}>
                <Text style={{ color: colors.text, textAlign: 'right' }}>
                  {message.content.text}
                </Text>
                {message.isEdited ? (
                  <Text style={[styles.editedLabel, { color: colors.textSubtle }]}>
                    {strings.tabs.chatEdited}
                  </Text>
                ) : null}
              </Pressable>
            ) : null}
            <ChatVideo uri={message.content.media.url} />
            <MessageMeta
              colors={colors}
              isMine={isMine}
              message={message}
              onActionsPress={() => onPress(message)}
            />
          </View>
        ) : (
          <View style={styles.messageContentAction}>
            {message.content.text ? (
              <Pressable
                accessibilityRole="button"
                accessibilityLabel={message.content.text}
                onPress={() => onPress(message)}>
                <Text style={{ color: colors.text, textAlign: 'right' }}>
                  {message.content.text}
                </Text>
                {message.isEdited ? (
                  <Text style={[styles.editedLabel, { color: colors.textSubtle }]}>
                    {strings.tabs.chatEdited}
                  </Text>
                ) : null}
              </Pressable>
            ) : null}
            {mediaUrl ? (
              <Pressable
                accessibilityLabel={strings.tabs.adMediaViewerOpen}
                accessibilityRole="button"
                onPress={() => onImagePress(mediaUrl)}>
                <Image
                  contentFit="cover"
                  source={{ uri: mediaUrl }}
                  style={styles.messageMedia}
                />
              </Pressable>
            ) : null}
            <Pressable
              accessibilityLabel={strings.tabs.chatMessageActions}
              accessibilityRole="button"
              onPress={() => onPress(message)}>
              <MessageMeta colors={colors} isMine={isMine} message={message} />
            </Pressable>
          </View>
        )}
      </View>
    </View>
  );
}

function MessageMeta({
  colors,
  isMine,
  message,
  onActionsPress,
}: {
  colors: (typeof Colors)[keyof typeof Colors];
  isMine: boolean;
  message: ChatMessage;
  onActionsPress?: () => void;
}) {
  return (
    <View style={styles.messageMeta}>
      {onActionsPress ? (
        <Pressable
          accessibilityLabel={strings.tabs.chatMessageActions}
          accessibilityRole="button"
          hitSlop={8}
          onPress={onActionsPress}
          style={styles.messageActionButton}>
          <SymbolView
            name={{ ios: 'ellipsis', android: 'more_horiz', web: 'more_horiz' }}
            size={18}
            tintColor={colors.textSubtle}
          />
        </Pressable>
      ) : null}
      {isMine ? (
        <Text
          accessibilityLabel={message.isRead ? 'پیام خوانده شد' : 'پیام خوانده نشد'}
          style={[styles.readStatus, { color: colors.textSubtle }]}>
          {message.isRead ? '✓✓' : '✓'}
        </Text>
      ) : null}
      <Text style={[styles.messageTime, { color: colors.textSubtle }]}>
        {formatChatTime(message.createdAt)}
      </Text>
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

function PendingChatMediaUpload({
  colors,
  onCancel,
  upload,
}: {
  colors: typeof Colors.light;
  onCancel: () => void;
  upload: ChatMediaUpload;
}) {
  return (
    <View style={[styles.messageRow, styles.ownMessage]}>
      <View
        style={[
          styles.messageBubble,
          styles.pendingMediaBubble,
          { backgroundColor: colors.lightBlue },
        ]}>
        <View style={styles.uploadPreview}>
          {upload.type === 'image' ? (
            <Image
              contentFit="contain"
              source={{ uri: upload.media.previewUri }}
              style={styles.uploadPreviewMedia}
            />
          ) : (
            <ChatVideo uri={upload.media.previewUri} preview />
          )}
          <View style={[styles.uploadStatusBadge, { backgroundColor: colors.overlay }]}>
            <ActivityIndicator color={colors.onPrimary} />
            <Text style={{ color: colors.onPrimary }}>
              {strings.tabs.chatUploadingMedia}
            </Text>
          </View>
        </View>
        <Pressable
          accessibilityRole="button"
          accessibilityLabel={strings.tabs.chatCancel}
          onPress={onCancel}
          style={({ pressed }) => [
            styles.uploadCancelButton,
            pressed ? styles.pressed : null,
          ]}>
          <Text style={[styles.uploadCancelText, { color: colors.text }]}>
            {strings.tabs.chatCancel}
          </Text>
        </Pressable>
      </View>
    </View>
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
  deletedMessage: { minWidth: 180 },
  editedLabel: { fontSize: 10, textAlign: 'right' },
  deletionRetentionText: { fontSize: 11, lineHeight: 17, textAlign: 'right' },
  messageContentAction: { alignSelf: 'stretch', gap: Spacing.one },
  messageMedia: { borderRadius: 10, height: 190, width: 240 },
  chatImageViewer: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
    flex: 1,
    justifyContent: 'center',
  },
  chatImageViewerPhoto: { alignItems: 'center', justifyContent: 'center' },
  chatImageViewerImage: { height: '100%', width: '100%' },
  chatImageViewerClose: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    left: Spacing.two,
    position: 'absolute',
    top: Spacing.two,
    width: 44,
  },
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
  messageActionButton: { alignItems: 'center', height: 24, justifyContent: 'center', width: 28 },
  messageTime: { fontSize: 10, textAlign: 'right' },
  readStatus: { fontSize: 11, letterSpacing: -2 },
  sendError: { paddingHorizontal: Spacing.three, textAlign: 'right' },
  chatBlockNotice: {
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.one,
    textAlign: 'center',
  },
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
  editInput: {
    borderRadius: 12,
    fontFamily: FontFamilies.regular,
    fontSize: 14,
    minHeight: 100,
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
  pendingMediaBubble: { alignItems: 'flex-end' },
  uploadCancelButton: {
    alignItems: 'center',
    minHeight: 36,
    justifyContent: 'center',
    paddingHorizontal: Spacing.two,
  },
  uploadCancelText: { fontSize: 13 },
  uploadPreviewMedia: { height: '100%', width: '100%' },
  chatMediaPreviewFrame: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
    overflow: 'hidden',
    width: '100%',
  },
  chatVideoPreviewFrame: {
    flex: 0,
    height: 300,
    marginHorizontal: -(Spacing.four - 4),
  },
  chatMediaPreviewMedia: { height: '100%', width: '100%' },
  uploadStatusBadge: {
    alignItems: 'center',
    borderRadius: 16,
    bottom: 6,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    justifyContent: 'flex-start',
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    position: 'absolute',
    right: 6,
  },
  photoPreviewModal: { flex: 1, paddingHorizontal: Spacing.four },
  photoPreviewHeader: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 56,
  },
  photoPreviewTitle: { fontSize: 17, fontWeight: '600' },
  photoPreviewClose: {
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  photoPreviewImage: { flex: 1, width: '100%' },
  photoPreviewError: { lineHeight: 22, paddingVertical: Spacing.two, textAlign: 'right' },
  photoPreviewActions: {
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    paddingBottom: Spacing.three,
    paddingTop: Spacing.two,
  },
  photoPreviewButton: {
    alignItems: 'center',
    borderRadius: 10,
    flex: 1,
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'center',
    minHeight: 48,
  },
  photoPreviewButtonText: { fontSize: 15, fontWeight: '500' },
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
