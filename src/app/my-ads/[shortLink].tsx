import { useQuery, useQueryClient } from '@tanstack/react-query';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useRef, useState, type ComponentRef } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  Pressable,
  RefreshControl,
  ScrollView,
  StyleSheet,
  View,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { formatNumber, strings } from '@/constants/strings';
import { Colors, Spacing } from '@/constants/theme';
import { deleteMyAd, getAdDetails, getAdViewStats } from '@/features/ads/api';
import { useAdDraftStore } from '@/features/ads/draftStore';
import { deleteStoredMedia } from '@/features/ads/mediaStorage';
import { getAdStatusDisplay } from '@/features/ads/status';
import MyAdPreviewScreen from '@/features/ads/MyAdPreview';
import { getAuthErrorMessage } from '@/features/auth/api';
import { useColorScheme } from '@/hooks/use-color-scheme';

export default function MyAdManagementScreen() {
  const { shortLink: rawShortLink, view: rawView } = useLocalSearchParams<{
    shortLink: string | string[];
    view?: string;
  }>();
  const shortLink = Array.isArray(rawShortLink) ? rawShortLink[0] : rawShortLink;
  const isPreview = rawView === 'true';
  const queryClient = useQueryClient();
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const insets = useSafeAreaInsets();
  const [actionError, setActionError] = useState('');
  const [isDeleting, setIsDeleting] = useState(false);
  const [showDeleteConfirmation, setShowDeleteConfirmation] = useState(false);
  const [showDraftConfirmation, setShowDraftConfirmation] = useState(false);
  const [isCheckingDraft, setIsCheckingDraft] = useState(false);
  const [isDiscardingDraft, setIsDiscardingDraft] = useState(false);
  const [draftActionError, setDraftActionError] = useState('');
  const chartScrollRef = useRef<ComponentRef<typeof ScrollView>>(null);
  const adQuery = useQuery({
    queryKey: ['my-ad', shortLink],
    queryFn: () => getAdDetails(shortLink ?? ''),
    enabled: Boolean(shortLink) && !isPreview,
    retry: false,
  });
  const adId = adQuery.data?.id;
  const isDeleted = adQuery.data?.status === 'deleted';
  const isPaid = adQuery.data?.status === 'paid' || adQuery.data?.isPaid === true;
  const adStatus = getAdStatusDisplay(adQuery.data?.status);
  const rejectionReason =
    adQuery.data?.status === 'rejected'
      ? adQuery.data.history
          ?.slice()
          .reverse()
          .find((entry) => entry.newStatus === 'rejected')
          ?.reason?.trim()
      : undefined;
  const viewStatsQuery = useQuery({
    queryKey: ['ad-view-stats', adId],
    queryFn: () => {
      if (adId == null) throw new Error(strings.auth.invalidResponse);
      return getAdViewStats(adId);
    },
    enabled: adId != null && !isPreview && !isDeleted,
    retry: false,
  });
  const maxViewCount = Math.max(
    1,
    ...(viewStatsQuery.data?.series.map((item) => item.value) ?? []),
  );
  const chartWidth = Math.max(
    280,
    (viewStatsQuery.data?.series.length ?? 0) * 44 +
      Math.max(0, (viewStatsQuery.data?.series.length ?? 0) - 1) * Spacing.two,
  );

  if (isPreview) return <MyAdPreviewScreen />;

  const handleDelete = () => {
    if (adId == null || isDeleting) return;
    setActionError('');
    setShowDeleteConfirmation(true);
  };

  const navigateToEditAd = () => {
    if (!shortLink) return;
    router.push({
      pathname: '/(tabs)/ads',
      params: { shortLink },
    });
  };

  const handleEditAd = async () => {
    if (!shortLink || isCheckingDraft || isDiscardingDraft) return;
    setIsCheckingDraft(true);
    setActionError('');
    try {
      if (await useAdDraftStore.getState().hasCreationDraft()) {
        setDraftActionError('');
        setShowDraftConfirmation(true);
      } else {
        navigateToEditAd();
      }
    } catch (error) {
      setActionError(getAuthErrorMessage(error, strings.tabs.draftCheckError));
    } finally {
      setIsCheckingDraft(false);
    }
  };

  const confirmDiscardDraftAndEdit = async () => {
    if (!shortLink || isDiscardingDraft) return;
    setIsDiscardingDraft(true);
    setDraftActionError('');
    try {
      const media = await useAdDraftStore.getState().discardCreationDrafts();
      const cleanupResults = await Promise.allSettled(
        media.filter((item) => !item.remote).map((item) => deleteStoredMedia(item.key, item.uri)),
      );
      if (cleanupResults.some((result) => result.status === 'rejected')) {
        Alert.alert(strings.tabs.mediaCleanupError);
      }
      setShowDraftConfirmation(false);
      navigateToEditAd();
    } catch (error) {
      setDraftActionError(getAuthErrorMessage(error, strings.tabs.draftDiscardError));
    } finally {
      setIsDiscardingDraft(false);
    }
  };

  const confirmDelete = async () => {
    if (adId == null || isDeleting) return;
    setIsDeleting(true);
    setActionError('');
    try {
      await deleteMyAd(adId);
      await queryClient.invalidateQueries({ queryKey: ['my-ads'] });
      setShowDeleteConfirmation(false);
      router.replace('/my-ads');
    } catch (error) {
      setActionError(getAuthErrorMessage(error, strings.tabs.adDeleteError));
      setShowDeleteConfirmation(false);
    } finally {
      setIsDeleting(false);
    }
  };

  const handleRefresh = () => {
    void Promise.all([
      adQuery.refetch(),
      ...(adId != null && !isDeleted ? [viewStatsQuery.refetch()] : []),
    ]);
  };

  if (!shortLink) {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text style={{ color: colors.textSecondary }}>{strings.tabs.adDetailsLoadingError}</Text>
      </SafeAreaView>
    );
  }

  if (adQuery.isPending) {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.textSecondary} />
      </SafeAreaView>
    );
  }

  if (adQuery.isError) {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text accessibilityRole="alert" style={[styles.message, { color: colors.textSecondary }]}>
          {getAuthErrorMessage(adQuery.error, strings.tabs.adDetailsLoadingError)}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => void adQuery.refetch()}
          style={({ pressed }) => [styles.retryButton, pressed ? styles.pressed : null]}>
          <Text style={{ color: colors.primary }}>{strings.common.retry}</Text>
        </Pressable>
        <BackButton colors={colors} />
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <BackToMyAdsButton colors={colors} />
        <Text style={[styles.title, { color: colors.text }]}>{strings.tabs.adManagementTitle}</Text>
      </View>
      <ScrollView
        contentContainerStyle={styles.content}
        refreshControl={
          <RefreshControl
            colors={[colors.primary]}
            onRefresh={handleRefresh}
            refreshing={adQuery.isRefetching || viewStatsQuery.isRefetching}
            tintColor={colors.primary}
          />
        }>
        <View style={[styles.adHeading, { backgroundColor: colors.backgroundElement }]}>
          <Text style={[styles.adTitle, { color: colors.text }]}>
            {adQuery.data.title}
            {adQuery.data.isPremium === true || adQuery.data.isPremiumRequested === true ? (
              <Text style={{ color: colors.primary, fontSize: 12 }}>
                {' '}({strings.tabs.featuredAdMenu})
              </Text>
            ) : null}
          </Text>
          {adStatus ? (
            <Text
              style={[
                styles.adStatus,
                rejectionReason
                  ? styles.rejectionReason
                  : { color: adStatus.color },
              ]}>
              {rejectionReason
                ? `${adStatus.label} ${strings.tabs.myAdStatusRejectedReasonPrefix} ${rejectionReason}`
                : adStatus.label}
            </Text>
          ) : null}
        </View>
        {isDeleted ? null : (
          <View style={[styles.chartCard, { backgroundColor: colors.backgroundElement }]}>
            <Text style={[styles.sectionTitle, { color: colors.text }]}>
              {strings.tabs.adViewsTitle}
            </Text>
            {viewStatsQuery.isPending ? (
              <ActivityIndicator color={colors.textSecondary} />
            ) : viewStatsQuery.isError ? (
              <Text accessibilityRole="alert" style={[styles.message, { color: colors.error }]}>
                {getAuthErrorMessage(viewStatsQuery.error, strings.tabs.adViewStatsError)}
              </Text>
            ) : (
              <>
                <Text style={[styles.totalViews, { color: colors.text }]}>
                  {formatNumber(viewStatsQuery.data.total)}
                </Text>
                <Text style={[styles.chartCaption, { color: colors.textSecondary }]}>
                  {viewStatsQuery.data.granularity === 'hour'
                    ? strings.tabs.adViewsHourCaption
                    : strings.tabs.adViewsDayCaption}
                </Text>
                <ScrollView
                  ref={chartScrollRef}
                  horizontal
                  contentOffset={{ x: 0, y: 0 }}
                  onContentSizeChange={() =>
                    chartScrollRef.current?.scrollTo({ x: 0, animated: false })
                  }
                  showsHorizontalScrollIndicator={false}
                  contentContainerStyle={styles.chartScrollContent}
                  style={styles.chartScroll}>
                  <View
                    accessibilityLabel={strings.tabs.adViewsTitle}
                    style={[styles.chart, { width: chartWidth }]}>
                    {viewStatsQuery.data.series.map((item, index) => {
                      const barHeight =
                        item.value === 0
                          ? '0%'
                          : `${Math.max(4, (item.value / maxViewCount) * 100)}%`;
                      return (
                        <View key={index} style={styles.chartColumn}>
                          <Text style={[styles.chartValue, { color: colors.textSecondary }]}>
                            {formatNumber(item.value)}
                          </Text>
                          <View style={styles.barTrack}>
                            <View
                              style={[
                                styles.bar,
                                { backgroundColor: colors.textSecondary, height: barHeight },
                              ]}
                            />
                          </View>
                          <Text style={[styles.chartDay, { color: colors.textSecondary }]}>
                            {item.label}
                          </Text>
                        </View>
                      );
                    })}
                  </View>
                </ScrollView>
              </>
            )}
          </View>
        )}

        {isDeleted ? (
          <Text style={[styles.deletedNotice, { color: colors.error }]}>
            {strings.tabs.myAdDeletedNotice}
          </Text>
        ) : null}
        <View style={[styles.menu, { backgroundColor: colors.backgroundElement }]}>
          <MenuItem
            colors={colors}
            label={strings.tabs.showAd}
            onPress={() =>
              router.push({
                pathname: '/my-ads/[shortLink]',
                params: { shortLink, view: 'true' },
              })
            }
            symbol="eye"
          />
          {isDeleted ? null : (
            <>
              {!isPaid ? (
                <MenuItem
                  colors={colors}
                  label={strings.tabs.adUpgradeMenu}
                  onPress={() =>
                    router.push({
                      pathname: '/payments/upgrade/[shortLink]',
                      params: { shortLink },
                    })
                  }
                  symbol="creditcard"
                />
              ) : null}
              <MenuItem
                colors={colors}
                label={strings.tabs.editAd}
                disabled={isCheckingDraft || isDiscardingDraft}
                onPress={() => void handleEditAd()}
                symbol="pencil"
              />
              <MenuItem
                colors={colors}
                disabled={isDeleting}
                destructive
                label={isDeleting ? strings.tabs.deletingAd : strings.tabs.deleteAd}
                onPress={handleDelete}
                symbol={isDeleting ? undefined : 'trash'}
              />
            </>
          )}
        </View>
        {actionError ? (
          <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
            {actionError}
          </Text>
        ) : null}
      </ScrollView>
      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!isDiscardingDraft) setShowDraftConfirmation(false);
        }}
        transparent
        visible={showDraftConfirmation}>
        <View style={styles.draftModalOverlay}>
          <Pressable
            accessibilityLabel={strings.tabs.draftBeforeEditClose}
            accessibilityRole="button"
            disabled={isDiscardingDraft}
            onPress={() => setShowDraftConfirmation(false)}
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay, opacity: 0.45 }]}
          />
          <View
            style={[
              styles.draftConfirmSheet,
              {
                backgroundColor: colors.background,
                paddingBottom: Math.max(Spacing.three, insets.bottom + Spacing.two),
              },
            ]}>
            <Text style={[styles.draftConfirmMessage, { color: colors.text }]}>
              {strings.tabs.draftBeforeEditMessage}
            </Text>
            {draftActionError ? (
              <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
                {draftActionError}
              </Text>
            ) : null}
            <View style={styles.draftConfirmActions}>
              <Pressable
                accessibilityRole="button"
                disabled={isDiscardingDraft}
                onPress={() => setShowDraftConfirmation(false)}
                style={({ pressed }) => [
                  styles.draftConfirmButton,
                  { borderColor: colors.primary },
                  pressed && !isDiscardingDraft ? styles.pressed : null,
                  isDiscardingDraft ? styles.disabled : null,
                ]}>
                <Text style={[styles.draftConfirmButtonText, { color: colors.primary }]}>
                  {strings.tabs.draftBeforeEditCancel}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: isDiscardingDraft }}
                disabled={isDiscardingDraft}
                onPress={() => void confirmDiscardDraftAndEdit()}
                style={({ pressed }) => [
                  styles.draftConfirmButton,
                  { borderColor: colors.error },
                  pressed && !isDiscardingDraft ? styles.pressed : null,
                  isDiscardingDraft ? styles.disabled : null,
                ]}>
                {isDiscardingDraft ? (
                  <ActivityIndicator color={colors.error} />
                ) : (
                  <Text style={[styles.draftConfirmButtonText, { color: colors.error }]}>
                    {strings.tabs.draftBeforeEditConfirm}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!isDeleting) setShowDeleteConfirmation(false);
        }}
        transparent
        visible={showDeleteConfirmation}>
        <View style={styles.deleteModalOverlay}>
          <Pressable
            accessibilityLabel={strings.tabs.deleteAdCancel}
            accessibilityRole="button"
            disabled={isDeleting}
            onPress={() => setShowDeleteConfirmation(false)}
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay, opacity: 0.45 }]}
          />
          <View style={[styles.deleteConfirmSheet, { backgroundColor: colors.background }]}>
            <Text style={[styles.deleteConfirmMessage, { color: colors.text }]}>
              {strings.tabs.deleteAdConfirm}
            </Text>
            <View style={styles.deleteConfirmActions}>
              <Pressable
                accessibilityRole="button"
                disabled={isDeleting}
                onPress={() => setShowDeleteConfirmation(false)}
                style={({ pressed }) => [
                  styles.deleteConfirmButton,
                  { borderColor: colors.primary },
                  pressed && !isDeleting ? styles.pressed : null,
                  isDeleting ? styles.disabled : null,
                ]}>
                <Text style={[styles.deleteConfirmButtonText, { color: colors.primary }]}>
                  {strings.tabs.deleteAdCancel}
                </Text>
              </Pressable>
              <Pressable
                accessibilityRole="button"
                accessibilityState={{ disabled: isDeleting }}
                disabled={isDeleting}
                onPress={() => void confirmDelete()}
                style={({ pressed }) => [
                  styles.deleteConfirmButton,
                  { borderColor: colors.error },
                  pressed && !isDeleting ? styles.pressed : null,
                  isDeleting ? styles.disabled : null,
                ]}>
                {isDeleting ? (
                  <ActivityIndicator color={colors.error} />
                ) : (
                  <Text style={[styles.deleteConfirmButtonText, { color: colors.error }]}>
                    {strings.tabs.deleteAdConfirmAction}
                  </Text>
                )}
              </Pressable>
            </View>
          </View>
        </View>
      </Modal>
    </SafeAreaView>
  );
}

function BackButton({ colors }: { colors: (typeof Colors)[keyof typeof Colors] }) {
  return (
    <Pressable
      accessibilityLabel={strings.common.back}
      accessibilityRole="button"
      onPress={() => router.back()}
      style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}>
      <SymbolView
        name={{ ios: 'chevron.right', android: 'arrow_forward', web: 'arrow_forward' }}
        size={22}
        tintColor={colors.text}
      />
    </Pressable>
  );
}

function BackToMyAdsButton({ colors }: { colors: (typeof Colors)[keyof typeof Colors] }) {
  return (
    <Pressable
      accessibilityLabel={strings.common.back}
      accessibilityRole="button"
      onPress={() => router.push('/my-ads')}
      style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}>
      <SymbolView
        name={{ ios: 'chevron.right', android: 'arrow_forward', web: 'arrow_forward' }}
        size={22}
        tintColor={colors.text}
      />
    </Pressable>
  );
}

function MenuItem({
  colors,
  destructive = false,
  disabled = false,
  label,
  onPress,
  symbol,
}: {
  colors: (typeof Colors)[keyof typeof Colors];
  destructive?: boolean;
  disabled?: boolean;
  label: string;
  onPress: () => void;
  symbol?: 'eye' | 'pencil' | 'trash' | 'creditcard';
}) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      style={({ pressed }) => [
        styles.menuItem,
        { borderBottomColor: colors.backgroundSelected },
        pressed ? styles.pressed : null,
        disabled ? styles.disabled : null,
      ]}>
      <Text style={[styles.menuLabel, { color: destructive ? colors.error : colors.text }]}>
        {label}
      </Text>
      {symbol ? (
        <SymbolView
          name={{
            ios: symbol,
            android:
              symbol === 'eye'
                ? 'visibility'
                : symbol === 'pencil'
                  ? 'edit'
                  : symbol === 'trash'
                    ? 'delete'
                    : 'credit_card',
            web:
              symbol === 'eye'
                ? 'visibility'
                : symbol === 'pencil'
                  ? 'edit'
                  : symbol === 'trash'
                    ? 'delete'
                    : 'credit_card',
          }}
          size={20}
          tintColor={destructive ? colors.error : colors.secondary}
        />
      ) : disabled ? (
        <ActivityIndicator color={colors.textSecondary} size="small" />
      ) : null}
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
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
    justifyContent: 'flex-start',
    borderBottomWidth: StyleSheet.hairlineWidth,
    minHeight: 56,
    paddingHorizontal: Spacing.three,
  },
  title: { fontSize: 16, fontWeight: '700', textAlign: 'right' },
  deletedNotice: { fontSize: 15, fontWeight: '500', textAlign: 'right' },
  backButton: { alignItems: 'center', height: 44, justifyContent: 'center', width: 44 },
  content: { flexGrow: 1, gap: Spacing.four, padding: Spacing.four },
  adHeading: { borderRadius: 14, gap: Spacing.one, padding: Spacing.three },
  adTitle: { fontSize: 16, fontWeight: '500', textAlign: 'right' },
  adStatus: { fontSize: 12, fontWeight: '400', textAlign: 'right' },
  rejectionReason: { color: '#B77900', fontSize: 14, fontWeight: '400', textAlign: 'right' },
  chartCard: { borderRadius: 14, gap: Spacing.two, padding: Spacing.three },
  sectionTitle: { fontSize: 14, fontWeight: '700', textAlign: 'right' },
  totalViews: { fontSize: 14, fontWeight: '700', textAlign: 'right' },
  chartCaption: { fontSize: 13, textAlign: 'right' },
  chartScroll: {  height: 150 },
  chartScrollContent: {  },
  chart: {
    alignItems: 'flex-end',
    // direction: 'ltr',
    flexDirection: 'row',
    gap: Spacing.two,
    height: 150,
    justifyContent: 'flex-start',
    paddingTop: Spacing.two,
  },
  chartColumn: { alignItems: 'center', gap: 5, height: '100%', width: 44 },
  chartValue: { fontSize: 10 },
  barTrack: { alignItems: 'center', flex: 1, justifyContent: 'flex-end', width: '100%' },
  bar: { borderRadius: 5, maxWidth: 22, width: '72%' },
  chartDay: { fontSize: 11 },
  menu: { borderRadius: 14, paddingHorizontal: Spacing.three },
  menuItem: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 58,
  },
  menuLabel: { fontSize: 15, textAlign: 'right' },
  message: { fontSize: 15, lineHeight: 24, textAlign: 'center' },
  retryButton: { padding: Spacing.two },
  error: { fontSize: 14, lineHeight: 22, textAlign: 'right' },
  draftModalOverlay: { flex: 1, justifyContent: 'flex-end' },
  draftConfirmSheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    gap: Spacing.four,
    padding: Spacing.three,
  },
  draftConfirmMessage: { fontSize: 14, lineHeight: 24, textAlign: 'center' },
  draftConfirmActions: { flexDirection: 'row-reverse', gap: Spacing.two },
  draftConfirmButton: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderRadius: 10,
    borderWidth: 1,
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
  },
  draftConfirmButtonText: { fontSize: 15, fontWeight: '500', textAlign: 'center' },
  deleteModalOverlay: { flex: 1, justifyContent: 'flex-end' },
  deleteConfirmSheet: {
    borderTopLeftRadius: 16,
    borderTopRightRadius: 16,
    gap: Spacing.four,
    padding: Spacing.three,
    paddingBottom: Spacing.four,
  },
  deleteConfirmMessage: { fontSize: 14, lineHeight: 24, textAlign: 'center' },
  deleteConfirmActions: { flexDirection: 'row-reverse', gap: Spacing.two },
  deleteConfirmButton: {
    alignItems: 'center',
    backgroundColor: 'transparent',
    borderRadius: 10,
    borderWidth: 1,
    flex: 1,
    justifyContent: 'center',
    minHeight: 48,
  },
  deleteConfirmButtonText: { fontSize: 15, fontWeight: '500', textAlign: 'center' },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.7 },
});
