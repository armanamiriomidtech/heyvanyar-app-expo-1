import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { Redirect, router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Pressable,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { Socket } from 'socket.io-client';

import { AppText as Text } from '@/components/app-text';
import { formatNumber, strings } from '@/constants/strings';
import { Colors, Spacing } from '@/constants/theme';
import { getAuthErrorMessage } from '@/features/auth/api';
import { formatChatTime } from '@/features/chat/format';
import { createChatSocket } from '@/features/chat/socket';
import { ChatReportModal } from '@/features/chat/ChatReportModal';
import { chatPvSchema, type ChatPv } from '@/features/chat/types';
import { getCurrentUser } from '@/features/profile/api';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { readAuthSession, useAuthStore } from '@/store/authStore';

type ChatListTab = 'mine' | 'others';
const CHAT_LIST_TABS: ChatListTab[] = ['mine', 'others'];

export default function ChatListScreen() {
  const status = useAuthStore((state) => state.status);
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const userQuery = useQuery({
    queryKey: ['chat-user'],
    queryFn: getCurrentUser,
    enabled: status === 'authenticated',
    retry: false,
  });
  const [chats, setChats] = useState<ChatPv[]>([]);
  const [isConnecting, setIsConnecting] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [socketError, setSocketError] = useState('');
  const [activeTab, setActiveTab] = useState<ChatListTab>('mine');
  const [selectedChat, setSelectedChat] = useState<ChatPv | null>(null);
  const [reportPvId, setReportPvId] = useState<string | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<ChatPv | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [chatActionError, setChatActionError] = useState('');
  const { width } = useWindowDimensions();
  const socketRef = useRef<Socket | null>(null);
  const tabPagerRef = useRef<FlatList<ChatListTab>>(null);
  const pendingDeleteIdRef = useRef<string | null>(null);
  const deleteTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const userId = userQuery.data?.id;

  useEffect(() => {
    if (status !== 'authenticated' || userId == null) return;
    let active = true;
    let responseTimeout: ReturnType<typeof setTimeout> | undefined;

    void readAuthSession()
      .then((session) => {
        if (!active) return;
        if (!session) {
          setSocketError(strings.auth.sessionExpired);
          setIsConnecting(false);
          return;
        }

        setIsConnecting(true);
        const socket = createChatSocket('chat-pv', session.accessToken, userId);
        socketRef.current = socket;
        const handlePvDeleted = (payload: unknown) => {
          if (typeof payload !== 'object' || payload === null) return;
          const result = payload as { pvId?: unknown; success?: unknown };
          if (
            typeof result.pvId !== 'string' ||
            pendingDeleteIdRef.current !== result.pvId
          ) {
            return;
          }
          if (deleteTimeoutRef.current) clearTimeout(deleteTimeoutRef.current);
          deleteTimeoutRef.current = null;
          pendingDeleteIdRef.current = null;
          setIsDeleting(false);
          if (result.success === true) {
            setChats((current) => current.filter((chat) => chat._id !== result.pvId));
            setDeleteTarget(null);
            setChatActionError('');
          } else {
            setChatActionError(strings.tabs.chatDeletePvError);
          }
        };
        socket.on('pvDeleted', handlePvDeleted);
        socket.on('connect', () => {
          setSocketError('');
          if (responseTimeout) clearTimeout(responseTimeout);
          responseTimeout = setTimeout(() => {
            setSocketError(strings.tabs.chatLoadingError);
            setIsConnecting(false);
          }, 10_000);
          socket.emit('getAllPv');
        });
        socket.on('findAllPv', (payload: unknown) => {
          if (responseTimeout) clearTimeout(responseTimeout);
          const response =
            Array.isArray(payload) &&
            payload.length === 2 &&
            payload[0] === 'findAllPv'
              ? payload[1]
              : payload;
          let pvList: unknown[] | null = null;
          if (Array.isArray(response)) {
            pvList = response;
          } else if (
            typeof response === 'object' &&
            response !== null &&
            Array.isArray((response as { pvs?: unknown[] }).pvs)
          ) {
            pvList = (response as { pvs: unknown[] }).pvs;
          }
          if (!pvList) {
            setSocketError(strings.tabs.chatLoadingError);
            setIsRefreshing(false);
            setIsConnecting(false);
            return;
          }
          const parsed = pvList.map((item) => chatPvSchema.safeParse(item));
          if (parsed.some((item) => !item.success)) {
            setSocketError(strings.tabs.chatLoadingError);
          } else {
            setChats(parsed.map((item) => (item.success ? item.data : null)).filter(
              (item): item is ChatPv => item !== null,
            ));
            setSocketError('');
          }
          setIsRefreshing(false);
          setIsConnecting(false);
        });
        socket.on('updatePvWithLastMessage', (payload: unknown) => {
          const parsed = chatPvSchema.safeParse(payload);
          if (!parsed.success) {
            setSocketError(strings.tabs.chatLoadingError);
            return;
          }
          setChats((current) => [
            parsed.data,
            ...current.filter((item) => item._id !== parsed.data._id),
          ]);
        });
        socket.on(
          'updatePvLastMessageSeen',
          (payload: unknown) => {
            if (typeof payload !== 'object' || payload === null) return;
            const { pvId, unreadCount, lastMessage } = payload as {
              pvId?: string;
              unreadCount?: number;
              lastMessage?: ChatPv['lastMessage'];
            };
            if (!pvId) return;
            setChats((current) =>
              current.map((chat) =>
                chat._id === pvId
                  ? {
                    ...chat,
                    ...(lastMessage ? { lastMessage } : {}),
                    unreadCount: typeof unreadCount === 'number' ? unreadCount : chat.unreadCount,
                  }
                  : chat,
              ),
            );
          },
        );
        socket.on('connect_error', (error: Error) => {
          if (responseTimeout) clearTimeout(responseTimeout);
          setSocketError(
            /unauthorized|authentication|token/i.test(error.message)
              ? strings.tabs.chatAuthError
              : strings.tabs.chatConnectionError,
          );
          setIsConnecting(false);
          setIsRefreshing(false);
        });
        socket.on('disconnect', (reason: string) => {
          if (responseTimeout) clearTimeout(responseTimeout);
          setSocketError(
            reason === 'io server disconnect'
              ? strings.tabs.chatAuthError
              : strings.tabs.chatConnectionError,
          );
          setIsConnecting(false);
          setIsRefreshing(false);
        });
        socket.connect();
      })
      .catch((error: unknown) => {
        if (!active) return;
        setSocketError(getAuthErrorMessage(error, strings.tabs.chatConnectionError));
        setIsConnecting(false);
      });

    return () => {
      active = false;
      if (responseTimeout) clearTimeout(responseTimeout);
      if (deleteTimeoutRef.current) clearTimeout(deleteTimeoutRef.current);
      deleteTimeoutRef.current = null;
      pendingDeleteIdRef.current = null;
      socketRef.current?.removeAllListeners();
      socketRef.current?.disconnect();
      socketRef.current = null;
    };
  }, [status, userId]);

  if (status === 'unauthenticated') {
    return <Redirect href={{ pathname: '/(auth)/login', params: { returnTo: 'chat-list' } }} />;
  }

  const openConversation = (chat: ChatPv) => {
    router.push({
      pathname: '/chat/[pvId]',
      params: { pvId: chat._id, adShortLink: chat.adShortLink },
    });
  };

  const getChatsForTab = (tab: ChatListTab) =>
    chats.filter((chat) =>
      tab === 'mine'
        ? String(chat.receiver.id) === String(userId)
        : String(chat.receiver.id) !== String(userId),
    );

  const selectTab = (tab: ChatListTab) => {
    setActiveTab(tab);
    tabPagerRef.current?.scrollToIndex({
      index: tab === 'mine' ? 0 : 1,
      animated: true,
    });
  };

  const refresh = () => {
    if (!socketRef.current?.connected) {
      setSocketError(strings.tabs.chatConnectionError);
      setIsConnecting(true);
      socketRef.current?.connect();
      return;
    }
    setIsRefreshing(true);
    socketRef.current.emit('getAllPv');
  };

  const confirmDelete = () => {
    if (!deleteTarget || isDeleting) return;
    const socket = socketRef.current;
    if (!socket?.connected) {
      setChatActionError(strings.tabs.chatConnectionError);
      return;
    }

    pendingDeleteIdRef.current = deleteTarget._id;
    setIsDeleting(true);
    setChatActionError('');
    deleteTimeoutRef.current = setTimeout(() => {
      if (pendingDeleteIdRef.current !== deleteTarget._id) return;
      pendingDeleteIdRef.current = null;
      deleteTimeoutRef.current = null;
      setIsDeleting(false);
      setChatActionError(strings.tabs.chatDeletePvError);
    }, 10_000);
    socket.emit('deletePv', deleteTarget._id);
  };

  if (userQuery.isError) {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text accessibilityRole="alert" style={[styles.message, { color: colors.textSecondary }]}>
          {getAuthErrorMessage(userQuery.error, strings.tabs.chatLoadingError)}
        </Text>
        <Pressable accessibilityRole="button" onPress={() => void userQuery.refetch()}>
          <Text style={{ color: colors.primary }}>{strings.common.retry}</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
        <Pressable
          accessibilityLabel={strings.common.backToHome}
          accessibilityRole="button"
          hitSlop={8}
          onPress={() => router.replace('/(tabs)')}
          style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}>
          <SymbolView
            name={{ ios: 'chevron.right', android: 'arrow_forward', web: 'arrow_forward' }}
            size={22}
            tintColor={colors.text}
          />
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>{strings.tabs.chatTitle}</Text>
      </View>
      <View style={styles.tabs}>
        {([
          ['mine', strings.tabs.chatMyAds],
          ['others', strings.tabs.chatOthersAds],
        ] as const).map(([tab, label]) => {
          const active = activeTab === tab;
          return (
            <Pressable
              key={tab}
              accessibilityRole="tab"
              accessibilityState={{ selected: active }}
              onPress={() => selectTab(tab)}
              style={[
                styles.tab,
                {
                  borderBottomColor: active ? colors.primary : colors.border,
                  // backgroundColor: active ? colors.backgroundElement : colors.background,
                },
              ]}>
              <Text
                style={[
                  styles.tabText,
                  { color: active ? colors.primary : colors.textSecondary },
                ]}>
                {label}
              </Text>
            </Pressable>
          );
        })}
      </View>
      {socketError ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
          {socketError}
        </Text>
      ) : null}
      {chatActionError ? (
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
          {chatActionError}
        </Text>
      ) : null}
      <View style={styles.swipeArea}>
        {userQuery.isPending || isConnecting ? (
          <View style={styles.centered}>
            <ActivityIndicator color={colors.primary} />
            <Text style={{ color: colors.textSecondary }}>{strings.common.loading}</Text>
          </View>
        ) : (
          <FlatList
            data={CHAT_LIST_TABS}
            decelerationRate="fast"
            getItemLayout={(_, index) => ({
              length: width,
              offset: width * index,
              index,
            })}
            horizontal
            inverted
            initialScrollIndex={activeTab === 'mine' ? 0 : 1}
            keyExtractor={(tab) => tab}
            onMomentumScrollEnd={({ nativeEvent }) => {
              const tabIndex = Math.min(
                CHAT_LIST_TABS.length - 1,
                Math.round(Math.abs(nativeEvent.contentOffset.x) / width),
              );
              setActiveTab(CHAT_LIST_TABS[tabIndex]);
            }}
            pagingEnabled
            ref={tabPagerRef}
            renderItem={({ item: tab }) => {
              const tabChats = getChatsForTab(tab);
              return (
                <View style={[styles.chatTabPage, { width }]}>
                  <FlatList
                    contentContainerStyle={styles.listContent}
                    data={tabChats}
                    keyExtractor={(item) => item._id}
                    ListEmptyComponent={
                      socketError ? undefined : (
                        <View style={styles.centered}>
                          <Text style={[styles.message, { color: colors.textSecondary }]}>
                            {strings.tabs.chatEmpty}
                          </Text>
                        </View>
                      )
                    }
                    nestedScrollEnabled
                    onRefresh={refresh}
                    refreshing={isRefreshing}
                    style={styles.chatPageList}
                    renderItem={({ item }) => (
                      <ChatRow
                        chat={item}
                        userId={userId ?? 0}
                        colors={colors}
                        onPress={() => openConversation(item)}
                        onLongPress={() => {
                          setChatActionError('');
                          setSelectedChat(item);
                        }}
                      />
                    )}
                  />
                </View>
              );
            }}
            showsHorizontalScrollIndicator={false}
            style={styles.tabPager}
          />
        )}
      </View>
      <Modal
        animationType="fade"
        transparent
        visible={selectedChat !== null}
        onRequestClose={() => setSelectedChat(null)}>
        <View style={styles.sheetBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.common.back}
            onPress={() => setSelectedChat(null)}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.overlay, opacity: 0.45 },
            ]}
          />
          <View style={[styles.actionSheet, { backgroundColor: colors.background }]}>
            <Text style={[styles.sheetTitle, { color: colors.text }]}>
              {selectedChat?.ad.title ?? strings.tabs.chatTitle}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                const chat = selectedChat;
                setSelectedChat(null);
                if (!chat) return;
                router.push({
                  pathname: '/ad/[shortLink]',
                  params: { shortLink: chat.adShortLink },
                });
              }}
              style={({ pressed }) => [
                styles.sheetAction,
                pressed ? styles.pressed : null,
              ]}>
              <Text style={{ color: colors.text }}>{strings.tabs.chatViewAd}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                if (!selectedChat) return;
                setReportPvId(selectedChat._id);
                setSelectedChat(null);
              }}
              style={({ pressed }) => [
                styles.sheetAction,
                pressed ? styles.pressed : null,
              ]}>
              <Text style={{ color: colors.text }}>{strings.tabs.chatReportUser}</Text>
            </Pressable>
            <Pressable
              accessibilityRole="button"
              onPress={() => {
                setDeleteTarget(selectedChat);
                setSelectedChat(null);
              }}
              style={({ pressed }) => [
                styles.sheetAction,
                pressed ? styles.pressed : null,
              ]}>
              <Text style={{ color: colors.error }}>{strings.tabs.chatDelete}</Text>
            </Pressable>
          </View>
        </View>
      </Modal>
      {reportPvId ? (
        <ChatReportModal
          colors={colors}
          onClose={() => setReportPvId(null)}
          pvId={reportPvId}
          socketRef={socketRef}
          visible
        />
      ) : null}
      <Modal
        animationType="fade"
        transparent
        visible={deleteTarget !== null}
        onRequestClose={() => {
          if (!isDeleting) setDeleteTarget(null);
        }}>
        <View style={styles.sheetBackdrop}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel={strings.common.back}
            disabled={isDeleting}
            onPress={() => setDeleteTarget(null)}
            style={[
              StyleSheet.absoluteFill,
              { backgroundColor: colors.overlay, opacity: 0.45 },
            ]}
          />
          <View style={[styles.actionSheet, { backgroundColor: colors.background }]}>
            <Text style={[styles.sheetTitle, { color: colors.text }]}>
              {strings.tabs.chatDeletePvTitle}
            </Text>
            <Text style={[styles.sheetDescription, { color: colors.textSecondary }]}>
              {strings.tabs.chatDeletePvDescription}
            </Text>
            {chatActionError ? (
              <Text accessibilityRole="alert" style={{ color: colors.error, textAlign: 'right' }}>
                {chatActionError}
              </Text>
            ) : null}
            <View style={styles.sheetActions}>
              <Pressable
                accessibilityRole="button"
                disabled={isDeleting}
                onPress={() => setDeleteTarget(null)}
                style={({ pressed }) => [
                  styles.sheetButton,
                  { borderColor: colors.border },
                  pressed ? styles.pressed : null,
                  isDeleting ? styles.disabled : null,
                ]}>
                <Text style={{ color: colors.textSecondary }}>{strings.common.back}</Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                disabled={isDeleting}
                onPress={confirmDelete}
                style={({ pressed }) => [
                  styles.sheetButton,
                  styles.confirmDeleteButton,
                  { backgroundColor: colors.error },
                  pressed ? styles.pressed : null,
                  isDeleting ? styles.disabled : null,
                ]}>
                <Text style={{ color: colors.onPrimary }}>
                  {isDeleting ? strings.common.loading : strings.tabs.chatDeletePvConfirm}
                </Text>
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function ChatRow({
  chat,
  userId,
  colors,
  onPress,
  onLongPress,
}: {
  chat: ChatPv;
  userId: number;
  colors: (typeof Colors)[keyof typeof Colors];
  onPress: () => void;
  onLongPress: () => void;
}) {
  const currentUserId = String(userId);
  const participant = String(chat.sender.id) === currentUserId ? chat.receiver : chat.sender;
  const participantName =
    [participant.name, participant.family].filter(Boolean).join(' ') || strings.tabs.chatUnknownUser;

  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel={`${chat.ad.title}، ${participantName}`}
      onPress={onPress}
      onLongPress={onLongPress}
      style={({ pressed }) => [
        styles.chatRow,
        { borderBottomColor: colors.border },
        pressed ? styles.pressed : null,
      ]}>
      {chat.ad.image ? (
        <Image contentFit="cover" source={{ uri: chat.ad.image }} style={styles.adImage} />
      ) : (
        <View style={[styles.adImage, styles.imagePlaceholder, { backgroundColor: colors.backgroundElement }]}>
          <Text style={[styles.imagePlaceholderText, { color: colors.textSubtle }]}>
            {strings.tabs.chatNoImagePlaceholder}
          </Text>
        </View>
      )}
      <View style={styles.chatDetails}>
        <View style={styles.chatTitleLine}>
          <Text numberOfLines={1} style={[styles.adTitle, { color: colors.text }]}>
            {chat.ad.title}
          </Text>
          <View style={styles.titleMeta}>
            <Text style={[styles.time, { color: colors.textSubtle }]}>
              {formatChatTime(chat.lastMessage?.createdAt ?? chat.updatedAt)}
            </Text>
            {(chat.unreadCount ?? 0) > 0 ? (
              <View style={[styles.unreadBadge, { backgroundColor: colors.primary }]}>
                <Text style={[styles.unreadText, { color: colors.onPrimary }]}>
                  {formatNumber(chat.unreadCount ?? 0)}
                </Text>
              </View>
            ) : null}
          </View>
        </View>
        <Text numberOfLines={1} style={[styles.participant, { color: colors.textSecondary }]}>
          {participantName}
        </Text>
        {chat.lastMessage?.type === 'image' && chat.lastMessage.mediaUrl ? (
          <Image
            contentFit="cover"
            source={{ uri: chat.lastMessage.mediaUrl }}
            style={styles.lastMessageImage}
          />
        ) : (
          <Text numberOfLines={1} style={[styles.lastMessage, { color: colors.textSecondary }]}>
            {chat.lastMessage?.text ?? strings.tabs.chatNoMessages}
          </Text>
        )}
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  swipeArea: { flex: 1 },
  tabPager: { flex: 1 },
  chatTabPage: { flex: 1 },
  chatPageList: { flex: 1 },
  centered: {
    alignItems: 'center',
    flex: 1,
    gap: Spacing.three,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  header: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    minHeight: 56,
    paddingHorizontal: Spacing.three,
  },
  title: { flex: 1, fontSize: 16, fontWeight: '500', textAlign: 'right' },
  backButton: { alignItems: 'center', height: 44, justifyContent: 'center', width: 40 },
  tabs: {
    flexDirection: 'row-reverse',
    paddingHorizontal: Spacing.three,
  },
  tab: {
    alignItems: 'center',
    borderBottomWidth: 2,
    flex: 1,
    paddingVertical: Spacing.two,
  },
  tabText: { fontSize: 14, fontWeight: '500' },
  listContent: { flexGrow: 1, paddingHorizontal: Spacing.three },
  chatRow: {
    alignItems: 'flex-start',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    minHeight: 90,
    justifyContent: 'center',
    paddingVertical: Spacing.two,
  },
  adImage: { borderRadius: 8, height: 40, width: 40 },
  imagePlaceholder: { alignItems: 'center', justifyContent: 'center' },
  imagePlaceholderText: { fontSize: 9, lineHeight: 11, textAlign: 'center' },
  chatDetails: { flex: 1, gap: Spacing.one },
  chatTitleLine: { alignItems: 'center', flexDirection: 'row-reverse', gap: Spacing.two },
  adTitle: { flex: 1, fontSize: 14, fontWeight: '500', textAlign: 'right' },
  titleMeta: { alignItems: 'center', flexDirection: 'row', gap: Spacing.one },
  time: { fontSize: 11 },
  unreadBadge: {
    alignItems: 'center',
    borderRadius: 10,
    height: 20,
    justifyContent: 'center',
    minWidth: 20,
    paddingHorizontal: 4,
  },
  unreadText: { fontSize: 10, fontWeight: '700' },
  participant: { fontSize: 12, textAlign: 'right' },
  lastMessage: { fontSize: 13, textAlign: 'right' },
  lastMessageImage: { alignSelf: 'flex-end', borderRadius: 3, height: 20, width: 20 },
  message: { fontSize: 15, lineHeight: 24, textAlign: 'center' },
  error: { paddingHorizontal: Spacing.three, textAlign: 'right' },
  sheetBackdrop: {
    flex: 1,
    justifyContent: 'flex-end',
  },
  actionSheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    gap: Spacing.two,
    padding: Spacing.four,
  },
  sheetTitle: { fontSize: 16, fontWeight: '600', textAlign: 'right' },
  sheetDescription: { fontSize: 14, lineHeight: 22, textAlign: 'right' },
  sheetAction: { alignItems: 'flex-end', paddingVertical: Spacing.three },
  sheetActions: { flexDirection: 'row-reverse', gap: Spacing.two, justifyContent: 'flex-start' },
  sheetButton: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 44,
    minWidth: 96,
    paddingHorizontal: Spacing.three,
  },
  confirmDeleteButton: { borderWidth: 0 },
  disabled: { opacity: 0.5 },
  pressed: { opacity: 0.7 },
});
