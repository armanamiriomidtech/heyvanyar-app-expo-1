import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useEvent } from 'expo';
import * as Clipboard from 'expo-clipboard';
import { Image } from 'expo-image';
import * as Linking from 'expo-linking';
import { router, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useVideoPlayer, VideoView, type VideoPlayer } from 'expo-video';
import { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Modal,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  useWindowDimensions,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, Spacing } from '@/constants/theme';
import { adTagLabels } from '@/features/ads/adTagLabels';
import { getAdPriceLabel } from '@/features/ads/priceLabel';
import {
  getAdBookmarkStatus,
  getAdDetails,
  getMyAds,
  toggleAdBookmark,
  type AdDetails,
  type AdMedia,
  type MyAd,
} from '@/features/ads/api';
import { formatPersianRelativeTime } from '@/features/ads/relativeTime';
import { registerAdViewOnce } from '@/features/ads/viewTracking';
import { getAuthErrorMessage, HttpError } from '@/features/auth/api';
import { LoginRequiredModal } from '@/features/auth/LoginRequiredModal';
import { NeshanMap } from '@/features/location/NeshanMap';
import type { MapCoordinates } from '@/features/location/neshanMapUtils';
import { getCurrentUser } from '@/features/profile/api';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuthStore } from '@/store/authStore';

type MediaSlide = { type: 'video' | 'image'; key: string; uri: string };

export default function MyAdPreviewScreen({
  showDisabledContactActions = false,
}: {
  showDisabledContactActions?: boolean;
}) {
  const { shortLink: rawShortLink } = useLocalSearchParams<{ shortLink: string | string[] }>();
  const shortLink = Array.isArray(rawShortLink) ? rawShortLink[0] : rawShortLink;
  const authStatus = useAuthStore((state) => state.status);
  const queryClient = useQueryClient();
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const { width, height } = useWindowDimensions();
  const mediaHeight = Math.round(height * 0.3);
  const adQuery = useQuery({
    queryKey: ['my-ad', shortLink],
    queryFn: () => getAdDetails(shortLink ?? '', !showDisabledContactActions),
    enabled: Boolean(shortLink),
    retry: false,
  });
  const currentUserQuery = useQuery({
    queryKey: ['profile', 'me'],
    queryFn: getCurrentUser,
    enabled: showDisabledContactActions && authStatus === 'authenticated',
    retry: false,
  });
  const [viewTrackingError, setViewTrackingError] = useState('');
  const [mapError, setMapError] = useState('');
  const [isMapFullscreenVisible, setIsMapFullscreenVisible] = useState(false);
  const [isNavigationOptionsVisible, setIsNavigationOptionsVisible] = useState(false);
  const [navigationError, setNavigationError] = useState('');
  const [isContactModalVisible, setIsContactModalVisible] = useState(false);
  const [isPhoneCopied, setIsPhoneCopied] = useState(false);
  const [contactError, setContactError] = useState('');
  const [selectedMediaIndex, setSelectedMediaIndex] = useState<number | null>(null);
  const [loginPrompt, setLoginPrompt] = useState<'bookmark' | 'report' | null>(null);
  const [bookmarkError, setBookmarkError] = useState('');
  const adId = adQuery.data?.id;
  const bookmarkStatusQuery = useQuery({
    queryKey: ['ad-bookmark-status', adId],
    queryFn: () => {
      if (adId == null) throw new Error(strings.auth.invalidResponse);
      return getAdBookmarkStatus(adId);
    },
    enabled: showDisabledContactActions && authStatus === 'authenticated' && adId != null,
    retry: false,
  });
  const toggleBookmarkMutation = useMutation({
    mutationFn: toggleAdBookmark,
    onError: (error) => {
      setBookmarkError(getAuthErrorMessage(error, strings.tabs.adBookmarkToggleError));
    },
    onSuccess: (isBookmarked, id) => {
      setBookmarkError('');
      queryClient.setQueryData(['ad-bookmark-status', id], isBookmarked);
      void queryClient.invalidateQueries({ queryKey: ['ad-bookmarks'] });
    },
  });

  const openChat = () => {
    if (!shortLink || isContactActionsDisabled) return;
    if (authStatus === 'authenticated') {
      router.push({
        pathname: '/chat/new/[shortLink]',
        params: { shortLink },
      });
      return;
    }
    router.push({
      pathname: '/(auth)/login',
      params: { returnTo: 'chat', adShortLink: shortLink },
    });
  };

  const openReport = () => {
    if (!shortLink) return;
    if (authStatus === 'authenticated') {
      router.push({
        pathname: '/ad/report/[shortLink]',
        params: { shortLink },
      });
      return;
    }
    setLoginPrompt('report');
  };

  const openLoginForPrompt = () => {
    if (!shortLink) return;
    const prompt = loginPrompt;
    setLoginPrompt(null);
    router.push({
      pathname: '/(auth)/login',
      params: {
        returnTo: prompt === 'bookmark' ? 'ad-bookmark' : 'ad-report',
        adShortLink: shortLink,
      },
    });
  };

  const handleBookmarkPress = () => {
    if (authStatus === 'loading') return;
    if (authStatus !== 'authenticated') {
      setLoginPrompt('bookmark');
      return;
    }
    if (adId == null || toggleBookmarkMutation.isPending) return;
    setBookmarkError('');
    toggleBookmarkMutation.mutate(adId);
  };

  useEffect(() => {
    if (adId == null) return;
    let isMounted = true;
    void registerAdViewOnce(adId).catch((error: unknown) => {
      if (isMounted) {
        setViewTrackingError(
          getAuthErrorMessage(error, strings.tabs.adViewTrackingError),
        );
      }
    });
    return () => {
      isMounted = false;
    };
  }, [adId]);

  const needsMediaLookup =
    !showDisabledContactActions && adQuery.isSuccess && hasMissingMediaUrl(adQuery.data);
  const mediaQuery = useQuery({
    queryKey: ['my-ads', 1],
    queryFn: () => getMyAds(1),
    enabled: Boolean(shortLink) && needsMediaLookup,
    retry: false,
    staleTime: 60_000,
  });

  if (!shortLink) {
    return (
      <ScreenMessage
        colors={colors}
        message={strings.tabs.adDetailsLoadingError}
        onBack={() => router.back()}
        title={strings.tabs.myAdDetailsTitle}
      />
    );
  }

  if (adQuery.isPending) {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.textSecondary} />
        <Text style={{ color: colors.textSecondary }}>{strings.common.loading}</Text>
      </SafeAreaView>
    );
  }

  if (adQuery.isError) {
    if (adQuery.error instanceof HttpError && adQuery.error.status === 404) {
      return <AdNotFoundScreen colors={colors} onBack={() => router.back()} />;
    }

    return (
      <ScreenMessage
        colors={colors}
        message={getAuthErrorMessage(adQuery.error, strings.tabs.adDetailsLoadingError)}
        onBack={() => router.back()}
        onRetry={() => void adQuery.refetch()}
        title={strings.tabs.myAdDetailsTitle}
      />
    );
  }

  const ad = adQuery.data;
  const adOwnerId = ad.user?.id ?? ad.creatorId;
  const isAdOwner =
    adOwnerId != null &&
    currentUserQuery.data != null &&
    String(adOwnerId) === String(currentUserQuery.data.id);
  const shouldShowChatAction = ad.activeChat !== false || isAdOwner;
  const shouldShowCallAction = ad.showMobile !== false;
  const isContactActionsDisabled =
    isAdOwner ||
    (authStatus === 'authenticated' &&
      (currentUserQuery.isPending || currentUserQuery.isError));
  const contactPhone = ad.showMobile === false ? null : ad.user?.mobile?.trim() || null;
  const isCallActionDisabled = isContactActionsDisabled || contactPhone == null;
  const listAd = mediaQuery.data?.find((item) => item.shortLink === shortLink);
  const slides = getMediaSlides(ad, listAd);
  const imageCount = slides.filter((slide) => slide.type === 'image').length;
  const priceLabel = getAdPriceLabel(ad.price, ad.priceType);
  const localizedTags = ad.tags?.map((tag) => adTagLabels[tag]) ?? [];
  const relativeTime = formatPersianRelativeTime(ad.publishAt);
  const locationLabel = ad.location
    ? [ad.location.parentLocation?.title, ad.location.title].filter(Boolean).join('/')
    : '';
  const coordinate: MapCoordinates | null =
    typeof ad.latitude === 'number' && typeof ad.longitude === 'number'
      ? { latitude: ad.latitude, longitude: ad.longitude }
      : null;

  const openContactModal = () => {
    if (isCallActionDisabled) return;
    setContactError('');
    setIsPhoneCopied(false);
    setIsContactModalVisible(true);
  };

  const callAdOwner = async () => {
    if (!contactPhone) return;
    setContactError('');
    try {
      await Linking.openURL(`tel:${contactPhone}`);
      setIsContactModalVisible(false);
    } catch (error) {
      setContactError(getAuthErrorMessage(error, strings.tabs.adContactCallError));
    }
  };

  const copyContactPhone = async () => {
    if (!contactPhone) return;
    setContactError('');
    try {
      await Clipboard.setStringAsync(contactPhone, {
        android: { isSensitive: true },
      });
      setIsPhoneCopied(true);
    } catch (error) {
      setContactError(getAuthErrorMessage(error, strings.tabs.adContactCopyError));
    }
  };
  const navigationDestination = coordinate
    ? encodeURIComponent(`${coordinate.latitude},${coordinate.longitude}`)
    : '';
  const navigationOptions = coordinate
    ? [
        {
          key: 'google-maps',
          label: strings.tabs.adNavigationGoogleMaps,
          icon: { ios: 'map.fill', android: 'map', web: 'map' } as const,
          url: `https://www.google.com/maps/dir/?api=1&destination=${navigationDestination}`,
        },
        {
          key: 'waze',
          label: strings.tabs.adNavigationWaze,
          icon: { ios: 'car.fill', android: 'directions_car', web: 'directions_car' } as const,
          url: `https://waze.com/ul?ll=${navigationDestination}&navigate=yes`,
        },
        ...(Platform.OS === 'ios'
          ? [
              {
                key: 'apple-maps',
                label: strings.tabs.adNavigationAppleMaps,
                icon: { ios: 'map', android: 'map', web: 'map' } as const,
                url: `https://maps.apple.com/?daddr=${navigationDestination}&dirflg=d`,
              },
            ]
          : []),
        ...(Platform.OS === 'android'
          ? [
              {
                key: 'other-maps',
                label: strings.tabs.adNavigationOtherMaps,
                icon: { ios: 'location', android: 'location_on', web: 'location_on' } as const,
                url: `geo:${coordinate.latitude},${coordinate.longitude}?q=${coordinate.latitude},${coordinate.longitude}`,
              },
            ]
          : []),
      ]
    : [];

  const openNavigationOption = async (url: string) => {
    setNavigationError('');
    try {
      const targetUrl =
        Platform.OS === 'android' && coordinate
          ? `geo:${coordinate.latitude},${coordinate.longitude}?q=${navigationDestination}`
          : url;
      await Linking.openURL(targetUrl);
      setIsNavigationOptionsVisible(false);
    } catch (error) {
      setNavigationError(
        getAuthErrorMessage(error, strings.tabs.adNavigationOpenError),
      );
    }
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={styles.header}>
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
        {showDisabledContactActions ? (
          <Pressable
            accessibilityLabel={strings.tabs.adBookmarkAction}
            accessibilityRole="button"
            accessibilityState={{
              disabled: toggleBookmarkMutation.isPending,
              selected: bookmarkStatusQuery.data === true,
            }}
            disabled={toggleBookmarkMutation.isPending}
            onPress={handleBookmarkPress}
            style={({ pressed }) => [styles.bookmarkButton, pressed ? styles.pressed : null]}>
            {bookmarkStatusQuery.data ? (
              <View style={styles.bookmarkFill}>
                <View style={[styles.bookmarkFillBody, { backgroundColor: colors.primary }]}>
                  <View
                    style={[
                      styles.bookmarkCutout,
                      { borderBottomColor: colors.background },
                    ]}
                  />
                </View>
              </View>
            ) : (
              <SymbolView
                name={{ ios: 'bookmark', android: 'bookmark_border', web: 'bookmark_border' }}
                size={22}
                tintColor={colors.text}
              />
            )}
          </Pressable>
        ) : null}
      </View>
      {showDisabledContactActions && (bookmarkError || bookmarkStatusQuery.isError) ? (
        <Text style={[styles.bookmarkError, { color: colors.error }]}>
          {bookmarkError ||
            getAuthErrorMessage(bookmarkStatusQuery.error, strings.tabs.adBookmarkToggleError)}
        </Text>
      ) : null}
      <ScrollView contentContainerStyle={styles.scrollContent} style={styles.scrollView}>
        <View style={[styles.gallery, { height: mediaHeight }]}>
          {slides.length > 0 ? (
            <FlatList
              data={slides}
              getItemLayout={(_, index) => ({
                length: width,
                offset: width * index,
                index,
              })}
              inverted
              horizontal
              initialNumToRender={2}
              keyExtractor={(item) => item.key}
              pagingEnabled
              renderItem={({ item, index }) => (
                <Pressable
                  accessibilityLabel={strings.tabs.adMediaViewerOpen}
                  accessibilityRole="button"
                  onPress={() => setSelectedMediaIndex(index)}
                  style={[styles.slide, { height: mediaHeight, width }]}>
                  {item.type === 'video' ? (
                    <AdVideoSlide height={mediaHeight} uri={item.uri} />
                  ) : (
                    <Image
                      accessibilityLabel={ad.title}
                      contentFit="cover"
                      source={{ uri: item.uri }}
                      style={{ height: mediaHeight, width }}
                    />
                  )}
                </Pressable>
              )}
              showsHorizontalScrollIndicator={false}
            />
          ) : needsMediaLookup && mediaQuery.isPending ? (
            <View style={[styles.mediaPlaceholder, { height: mediaHeight }]}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : needsMediaLookup ? (
            <View style={[styles.mediaPlaceholder, { height: mediaHeight }]}>
              <Text style={[styles.placeholderText, { color: colors.textSubtle }]}>
                {mediaQuery.isError
                  ? getAuthErrorMessage(mediaQuery.error, strings.tabs.adMediaLoadingError)
                  : strings.tabs.adMediaLoadingError}
              </Text>
            </View>
          ) : (
            <View style={[styles.mediaPlaceholder, { height: mediaHeight }]}>
              <Text style={[styles.placeholderText, { color: colors.textSubtle }]}>
                {strings.tabs.adImageUnavailable}
              </Text>
            </View>
          )}
        </View>

        {imageCount > 0 ? (
          <View style={styles.galleryPhotoCount}>
            <SymbolView
              name={{ ios: 'photo', android: 'image', web: 'image' }}
              size={12}
              tintColor={colors.textSecondary}
            />
            <Text style={[styles.galleryPhotoCountText, { color: colors.textSecondary }]}>
              {new Intl.NumberFormat('fa-IR').format(imageCount)}
            </Text>
          </View>
        ) : null}

        <View style={styles.details}>
          <Text style={[styles.title, { color: colors.text }]}>{ad.title}</Text>
          {relativeTime ? (
            <Text style={[styles.publishedAt, { color: colors.textSecondary }]}>
              {strings.tabs.adPublishedAt(relativeTime)}
              {locationLabel ? ` در ${locationLabel}` : ''}
            </Text>
          ) : null}
          <Pressable
            accessibilityLabel={strings.tabs.adSafetyLink}
            accessibilityRole="button"
            onPress={() => router.push('/ad/safety')}
            style={({ pressed }) => [
              styles.safetyLink,
              { backgroundColor: colors.backgroundElement },
              pressed ? styles.pressed : null,
            ]}>
            <SymbolView
              name={{
                ios: 'exclamationmark.triangle.fill',
                android: 'warning',
                web: 'warning',
              }}
              size={18}
              tintColor={colors.primary}
            />
            <Text style={[styles.safetyLinkText, { color: colors.text }]}>
              {strings.tabs.adSafetyLink}
            </Text>
            <SymbolView
              name={{ ios: 'chevron.left', android: 'arrow_back', web: 'arrow_back' }}
              size={18}
              tintColor={colors.textSecondary}
            />
          </Pressable>
          <View style={[{ borderColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth }]}>
            <AdDetailRow
              colors={colors}
              divider
              label={strings.tabs.adPriceDisplayLabel}
              value={priceLabel}
            />
            {ad.category?.parent?.title ? (
              <AdDetailRow
                colors={colors}
                divider
                label={strings.tabs.adTypeDisplayLabel}
                value={ad.category.parent.title}
              />
            ) : null}
            {ad.category?.title ? (
              <AdDetailRow
                colors={colors}
                label={strings.tabs.adBreedDisplayLabel}
                value={ad.category.title}
              />
            ) : null}
          </View>
          {localizedTags.length > 0 ? (
            <View style={styles.adTags}>
              {localizedTags.map((tag, index) => (
                <Text
                  key={`${tag}-${index}`}
                  style={[
                    styles.adTag,
                    { backgroundColor: colors.backgroundElement, color: colors.textSecondary },
                  ]}>
                  {tag}
                </Text>
              ))}
            </View>
          ) : null}
          <Text style={[styles.descriptionTitle, { color: colors.text }]}>{strings.tabs.adReportDescriptionLabel}</Text>
          <Text style={[styles.description, { color: colors.text }]}>{ad.description}</Text>
          <View style={styles.mapSection}>
            {coordinate ? (
              <Pressable
                accessibilityLabel={strings.tabs.adMapExpand}
                accessibilityRole="button"
                onPress={() => setIsMapFullscreenVisible(true)}
                style={styles.mapPreviewTouchable}>
                <View pointerEvents="none">
                  <NeshanMap
                    backgroundColor={colors.backgroundElement}
                    coordinate={coordinate}
                    editable={false}
                    errorColor={colors.error}
                    height={220}
                    onError={() => setMapError(strings.tabs.neshanMapLoadError)}
                    textColor={colors.text}
                  />
                </View>
              </Pressable>
            ) : (
              <Text style={[styles.mapCoordinates, { color: colors.textSecondary }]}>
                {strings.tabs.adCoordinatesUnavailable}
              </Text>
            )}
            {mapError ? (
              <Text accessibilityRole="alert" style={[styles.mapCoordinates, { color: colors.error }]}>
                {mapError}
              </Text>
            ) : null}
            {showDisabledContactActions ? (
              <Pressable
                accessibilityLabel={strings.tabs.adReportButton}
                accessibilityRole="button"
                onPress={openReport}
                style={({ pressed }) => [
                  styles.reportButton,
                  { borderColor: colors.border },
                  pressed ? styles.pressed : null,
                ]}>
                <SymbolView
                  name={{ ios: 'flag', android: 'report', web: 'report' }}
                  size={18}
                  tintColor={colors.textSecondary}
                />
                <Text style={[styles.reportButtonText, { color: colors.text }]}>
                  {strings.tabs.adReportButton}
                </Text>
              </Pressable>
            ) : null}
          </View>
          {viewTrackingError ? (
            <Text accessibilityRole="alert" style={[styles.viewTrackingError, { color: colors.error }]}>
              {viewTrackingError}
            </Text>
          ) : null}
        </View>
      </ScrollView>
      {showDisabledContactActions &&
        authStatus === 'authenticated' &&
        currentUserQuery.isError ? (
        <Text style={[styles.contactIdentityError, { color: colors.error }]}>
          {getAuthErrorMessage(currentUserQuery.error, strings.tabs.profileLoadingError)}
        </Text>
      ) : null}
      {showDisabledContactActions && (shouldShowChatAction || shouldShowCallAction) ? (
        <View style={[styles.contactActions, { backgroundColor: colors.background }]}>
          <View style={styles.contactButtonsRow}>
            {shouldShowChatAction ? (
              <Pressable
                accessibilityLabel={strings.tabs.chatAction}
                accessibilityRole="button"
                accessibilityState={{ disabled: isContactActionsDisabled }}
                disabled={isContactActionsDisabled}
                onPress={openChat}
                style={({ pressed }) => [
                  styles.contactButton,
                  {
                    backgroundColor: isContactActionsDisabled
                      ? colors.backgroundElement
                      : colors.primary,
                  },
                  pressed && !isContactActionsDisabled ? styles.pressed : null,
                ]}>
                <SymbolView
                  name={{ ios: 'bubble.left.fill', android: 'chat', web: 'chat' }}
                  size={20}
                  tintColor={isContactActionsDisabled ? colors.textSecondary : colors.onPrimary}
                />
                <Text
                  style={[
                    styles.contactButtonText,
                    {
                      color: isContactActionsDisabled
                        ? colors.textSecondary
                        : colors.onPrimary,
                    },
                  ]}>
                  {strings.tabs.chatAction}
                </Text>
              </Pressable>
            ) : null}
            {shouldShowCallAction ? (
              <Pressable
                accessibilityLabel={strings.tabs.callAction}
                accessibilityRole="button"
                accessibilityState={{ disabled: isCallActionDisabled }}
                disabled={isCallActionDisabled}
                onPress={openContactModal}
                style={({ pressed }) => [
                  styles.contactButton,
                  {
                    backgroundColor: isCallActionDisabled
                      ? colors.backgroundElement
                      : colors.primary,
                  },
                  pressed && !isCallActionDisabled ? styles.pressed : null,
                ]}>
                <SymbolView
                  name={{ ios: 'phone.fill', android: 'call', web: 'call' }}
                  size={20}
                  tintColor={isCallActionDisabled ? colors.textSecondary : colors.onPrimary}
                />
                <Text
                  style={[
                    styles.contactButtonText,
                    { color: isCallActionDisabled ? colors.textSecondary : colors.onPrimary },
                  ]}>
                  {strings.tabs.callAction}
                </Text>
              </Pressable>
            ) : null}
          </View>
        </View>
      ) : null}
      <Modal
        animationType="fade"
        onRequestClose={() => setIsContactModalVisible(false)}
        statusBarTranslucent
        transparent
        visible={isContactModalVisible}>
        <View style={styles.contactModalOverlay}>
          <Pressable
            accessibilityLabel={strings.tabs.adContactClose}
            accessibilityRole="button"
            onPress={() => setIsContactModalVisible(false)}
            style={[StyleSheet.absoluteFill, { backgroundColor: colors.overlay, opacity: 0.45 }]}
          />
          <SafeAreaView
            edges={['bottom']}
            style={[styles.contactSheet, { backgroundColor: colors.background }]}>
            <View style={styles.contactSheetHeader}>
              <Text style={[styles.contactSheetTitle, { color: colors.text }]}>
                {strings.tabs.adContactTitle}
              </Text>
              <Pressable
                accessibilityLabel={strings.tabs.adContactClose}
                accessibilityRole="button"
                onPress={() => setIsContactModalVisible(false)}
                style={({ pressed }) => [
                  styles.navigationCloseButton,
                  pressed ? styles.pressed : null,
                ]}>
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={20}
                  tintColor={colors.textSecondary}
                />
              </Pressable>
            </View>
            <View style={[styles.contactPhoneRow, { backgroundColor: colors.backgroundElement }]}>
              <Text selectable style={[styles.contactPhone, { color: colors.text }]}>
                {contactPhone}
              </Text>
              <Pressable
                accessibilityLabel={
                  isPhoneCopied ? strings.tabs.adContactPhoneCopied : strings.tabs.adContactCopyPhone
                }
                accessibilityRole="button"
                onPress={() => void copyContactPhone()}
                style={({ pressed }) => [
                  styles.contactCopyButton,
                  pressed ? styles.pressed : null,
                ]}>
                <SymbolView
                  name={{
                    ios: isPhoneCopied ? 'checkmark' : 'doc.on.doc',
                    android: isPhoneCopied ? 'check' : 'content_copy',
                    web: isPhoneCopied ? 'check' : 'content_copy',
                  }}
                  size={20}
                  tintColor={isPhoneCopied ? colors.primary : colors.textSecondary}
                />
              </Pressable>
            </View>
            {contactError ? (
              <Text accessibilityRole="alert" style={[styles.contactError, { color: colors.error }]}>
                {contactError}
              </Text>
            ) : null}
            <Pressable
              accessibilityLabel={strings.tabs.adContactCallPhone}
              accessibilityRole="button"
              onPress={() => void callAdOwner()}
              style={({ pressed }) => [
                styles.contactCallAction,
                { backgroundColor: colors.primary },
                pressed ? styles.pressed : null,
              ]}>
              <SymbolView
                name={{ ios: 'phone.fill', android: 'call', web: 'call' }}
                size={20}
                tintColor={colors.onPrimary}
              />
              <Text style={[styles.contactButtonText, { color: colors.onPrimary }]}>
                {strings.tabs.callAction}
              </Text>
            </Pressable>
          </SafeAreaView>
        </View>
      </Modal>
      <FullscreenMediaModal
        height={height}
        initialIndex={selectedMediaIndex}
        media={slides}
        onClose={() => setSelectedMediaIndex(null)}
        width={width}
      />
      {coordinate ? (
        <Modal
          animationType="fade"
          onRequestClose={() => setIsMapFullscreenVisible(false)}
          statusBarTranslucent
          visible={isMapFullscreenVisible}>
          <View style={[styles.fullscreenMap, { backgroundColor: colors.background }]}>
            <View style={StyleSheet.absoluteFill}>
              <NeshanMap
                backgroundColor={colors.backgroundElement}
                coordinate={coordinate}
                editable={false}
                errorColor={colors.error}
                height={height}
                onError={() => setMapError(strings.tabs.neshanMapLoadError)}
                textColor={colors.text}
              />
            </View>
            <SafeAreaView
              edges={['top', 'bottom']}
              pointerEvents="box-none"
              style={styles.fullscreenMapControls}>
              <Pressable
                accessibilityLabel={strings.tabs.adMapClose}
                accessibilityRole="button"
                onPress={() => setIsMapFullscreenVisible(false)}
                style={({ pressed }) => [
                  styles.mapCloseButton,
                  { backgroundColor: colors.background },
                  pressed ? styles.pressed : null,
                ]}>
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={20}
                  tintColor={colors.text}
                />
              </Pressable>
              {showDisabledContactActions ? (
                <Pressable
                  accessibilityLabel={strings.tabs.adNavigationAction}
                  accessibilityRole="button"
                  onPress={() => {
                    setNavigationError('');
                    setIsNavigationOptionsVisible(true);
                  }}
                  style={({ pressed }) => [
                    styles.navigationButton,
                    { backgroundColor: colors.primary },
                    pressed ? styles.pressed : null,
                  ]}>
                  <SymbolView
                    name={{ ios: 'location.north.circle', android: 'explore', web: 'explore' }}
                    size={20}
                    tintColor={colors.onPrimary}
                  />
                  <Text style={[styles.contactButtonText, { color: colors.onPrimary }]}>
                    {strings.tabs.adNavigationAction}
                  </Text>
                </Pressable>
              ) : null}
            </SafeAreaView>
          </View>
        </Modal>
      ) : null}
      <Modal
        animationType="fade"
        onRequestClose={() => setIsNavigationOptionsVisible(false)}
        statusBarTranslucent
        transparent
        visible={isNavigationOptionsVisible}>
        <View style={styles.navigationModalOverlay}>
          <Pressable
            accessibilityElementsHidden
            onPress={() => setIsNavigationOptionsVisible(false)}
            style={StyleSheet.absoluteFill}
          />
          <SafeAreaView
            edges={['bottom']}
            style={[styles.navigationSheet, { backgroundColor: colors.background }]}>
            <View style={styles.navigationSheetHeader}>
              <Text style={[styles.navigationSheetTitle, { color: colors.text }]}>
                {strings.tabs.adNavigationTitle}
              </Text>
              <Pressable
                accessibilityLabel={strings.tabs.adNavigationClose}
                accessibilityRole="button"
                onPress={() => setIsNavigationOptionsVisible(false)}
                style={({ pressed }) => [
                  styles.navigationCloseButton,
                  pressed ? styles.pressed : null,
                ]}>
                <SymbolView
                  name={{ ios: 'xmark', android: 'close', web: 'close' }}
                  size={20}
                  tintColor={colors.textSecondary}
                />
              </Pressable>
            </View>
            {navigationError ? (
              <Text accessibilityRole="alert" style={[styles.navigationError, { color: colors.error }]}>
                {navigationError}
              </Text>
            ) : null}
            {navigationOptions.map((option) => (
              <Pressable
                accessibilityLabel={option.label}
                accessibilityRole="button"
                key={option.key}
                onPress={() => void openNavigationOption(option.url)}
                style={({ pressed }) => [
                  styles.navigationOption,
                  { backgroundColor: colors.backgroundElement },
                  pressed ? styles.pressed : null,
                ]}>
                <SymbolView
                  name={option.icon}
                  size={20}
                  tintColor={colors.primary}
                />
                <Text style={[styles.navigationOptionText, { color: colors.text }]}>
                  {option.label}
                </Text>
              </Pressable>
            ))}
          </SafeAreaView>
        </View>
      </Modal>
      {showDisabledContactActions && loginPrompt ? (
        <LoginRequiredModal
          actionLabel={
            loginPrompt === 'bookmark'
              ? strings.tabs.adBookmarkLoginAction
              : strings.tabs.adReportLoginAction
          }
          colors={colors}
          cancelLabel={
            loginPrompt === 'bookmark'
              ? strings.tabs.adBookmarkLoginCancel
              : strings.tabs.adReportLoginCancel
          }
          message={
            loginPrompt === 'bookmark'
              ? strings.tabs.adBookmarkLoginRequired
              : strings.tabs.adReportLoginRequired
          }
          onClose={() => setLoginPrompt(null)}
          onLogin={openLoginForPrompt}
          title={
            loginPrompt === 'bookmark'
              ? strings.tabs.adBookmarkLoginTitle
              : strings.tabs.adReportLoginTitle
          }
          visible
        />
      ) : null}
    </SafeAreaView>
  );
}

function AdVideoSlide({ height, uri }: { height: number; uri: string }) {
  const player = useVideoPlayer(uri);

  return (
    <VideoView
      contentFit="contain"
      player={player}
      style={{ height, width: '100%' }}
    />
  );
}

function FullscreenMediaModal({
  height,
  initialIndex,
  media,
  onClose,
  width,
}: {
  height: number;
  initialIndex: number | null;
  media: MediaSlide[];
  onClose: () => void;
  width: number;
}) {
  const [currentIndex, setCurrentIndex] = useState(0);
  const listRef = useRef<FlatList<MediaSlide>>(null);
  const handleShow = () => {
    if (initialIndex === null || media.length === 0) return;
    setCurrentIndex(initialIndex);
    listRef.current?.scrollToIndex({ index: initialIndex, animated: false });
  };

  return (
    <Modal
      animationType="fade"
      onRequestClose={onClose}
      onShow={handleShow}
      statusBarTranslucent
      transparent
      visible={initialIndex !== null}>
      <SafeAreaView edges={['top', 'bottom']} style={styles.viewer}>
        <View style={styles.viewerHeader}>
          <Text style={styles.viewerPageCount}>
            {`${(currentIndex + 1).toLocaleString('fa-IR')} از ${media.length.toLocaleString('fa-IR')}`}
          </Text>
          <Pressable
            accessibilityLabel={strings.tabs.adMediaViewerClose}
            accessibilityRole="button"
            onPress={onClose}
            style={styles.viewerCloseButton}>
            <SymbolView
              name={{ ios: 'xmark', android: 'close', web: 'close' }}
              size={22}
              tintColor="#FFFFFF"
            />
          </Pressable>
        </View>
        <FlatList
          data={media}
          ref={listRef}
          getItemLayout={(_, index) => ({
            length: width,
            offset: width * index,
            index,
          })}
          horizontal
          initialNumToRender={1}
          initialScrollIndex={media.length > 0 ? initialIndex ?? 0 : undefined}
          inverted
          keyExtractor={(item) => item.key}
          onMomentumScrollEnd={({ nativeEvent }) => {
            const visibleIndex = Math.min(
              media.length - 1,
              Math.round(Math.abs(nativeEvent.contentOffset.x) / width),
            );
            setCurrentIndex(Math.max(0, visibleIndex));
          }}
          pagingEnabled
          renderItem={({ item }) => (
            <View style={[styles.viewerSlide, { height: height * 0.84, width }]}>
              {item.type === 'image' ? (
                <Image
                  contentFit="contain"
                  source={{ uri: item.uri }}
                  style={styles.viewerImage}
                />
              ) : (
                <FullscreenAdVideo height={height * 0.84} uri={item.uri} width={width} />
              )}
            </View>
          )}
          showsHorizontalScrollIndicator={false}
          style={styles.viewerCarousel}
        />
      </SafeAreaView>
    </Modal>
  );
}

function FullscreenAdVideo({
  height,
  uri,
  width,
}: {
  height: number;
  uri: string;
  width: number;
}) {
  const player = useVideoPlayer(uri, (videoPlayer) => {
    videoPlayer.timeUpdateEventInterval = 0.25;
    videoPlayer.play();
  });
  const { isPlaying } = useEvent(player, 'playingChange', {
    isPlaying: player.playing,
  });
  const { currentTime } = useEvent(player, 'timeUpdate', {
    currentTime: player.currentTime,
    currentLiveTimestamp: null,
    currentOffsetFromLive: null,
    bufferedPosition: player.bufferedPosition,
  });
  const [isMuted, setIsMuted] = useState(player.muted);
  const [progressWidth, setProgressWidth] = useState(0);
  const duration = Number.isFinite(player.duration) ? player.duration : 0;
  const playbackTime = Number.isFinite(currentTime) ? currentTime : 0;
  const progress = duration > 0 ? Math.min(playbackTime / duration, 1) : 0;

  useEffect(() => {
    setVideoPlayerMuted(player, isMuted);
  }, [isMuted, player]);

  const formatTime = (seconds: number) => {
    const wholeSeconds = Math.max(0, Math.floor(seconds));
    const minutes = Math.floor(wholeSeconds / 60).toLocaleString('fa-IR');
    const remainingSeconds = (wholeSeconds % 60).toLocaleString('fa-IR', {
      minimumIntegerDigits: 2,
      useGrouping: false,
    });
    return `${minutes}:${remainingSeconds}`;
  };

  return (
    <View style={{ height, width }}>
      <VideoView
        contentFit="contain"
        nativeControls={false}
        player={player}
        surfaceType={Platform.OS === 'android' ? 'textureView' : undefined}
        style={{ height, width }}
      />
      <View style={styles.videoControls}>
        <View style={styles.videoControlsRow}>
          <Pressable
            accessibilityLabel={strings.tabs.adVideoMute}
            accessibilityRole="button"
            onPress={() => setIsMuted((muted) => !muted)}
            style={styles.videoControlButton}>
            <SymbolView
              name={{
                ios: isMuted ? 'speaker.slash.fill' : 'speaker.wave.2.fill',
                android: isMuted ? 'volume_off' : 'volume_up',
                web: isMuted ? 'volume_off' : 'volume_up',
              }}
              size={24}
              tintColor="#FFFFFF"
            />
          </Pressable>
          <Pressable
            accessibilityLabel={strings.tabs.adVideoSeekForward}
            accessibilityRole="button"
            onPress={() => player.seekBy(10)}
            style={styles.videoControlButton}>
            <SymbolView
              name={{ ios: 'goforward.10', android: 'forward_10', web: 'forward_10' }}
              size={28}
              tintColor="#FFFFFF"
            />
          </Pressable>
          <Pressable
            accessibilityLabel={isPlaying ? strings.tabs.adVideoPause : strings.tabs.adVideoPlay}
            accessibilityRole="button"
            onPress={() => (isPlaying ? player.pause() : player.play())}
            style={[styles.videoControlButton, styles.videoMainControlButton]}>
            <SymbolView
              name={{
                ios: isPlaying ? 'pause.fill' : 'play.fill',
                android: isPlaying ? 'pause' : 'play_arrow',
                web: isPlaying ? 'pause' : 'play_arrow',
              }}
              size={30}
              tintColor="#FFFFFF"
            />
          </Pressable>
          <Pressable
            accessibilityLabel={strings.tabs.adVideoSeekBackward}
            accessibilityRole="button"
            onPress={() => player.seekBy(-10)}
            style={styles.videoControlButton}>
            <SymbolView
              name={{ ios: 'gobackward.10', android: 'replay_10', web: 'replay_10' }}
              size={28}
              tintColor="#FFFFFF"
            />
          </Pressable>
        </View>
        <View style={styles.videoTimeline}>
          <Text style={styles.videoTime}>{formatTime(playbackTime)}</Text>
          <Pressable
            accessibilityLabel={strings.tabs.adVideoSeek}
            accessibilityRole="adjustable"
            accessibilityValue={{
              min: 0,
              max: duration,
              now: playbackTime,
            }}
            onLayout={({ nativeEvent }) => setProgressWidth(nativeEvent.layout.width)}
            onPress={({ nativeEvent }) => {
              if (duration > 0 && progressWidth > 0) {
                const targetTime =
                  duration * Math.max(0, Math.min(nativeEvent.locationX / progressWidth, 1));
                player.seekBy(targetTime - playbackTime);
              }
            }}
            style={styles.videoProgressTouchArea}>
            <View style={styles.videoProgressTrack}>
              <View
                style={[
                  styles.videoProgressFill,
                  { width: `${progress * 100}%` },
                ]}
              />
            </View>
          </Pressable>
          <Text style={styles.videoTime}>{formatTime(duration)}</Text>
        </View>
      </View>
    </View>
  );
}

function setVideoPlayerMuted(player: VideoPlayer, muted: boolean) {
  player.muted = muted;
}

function AdDetailRow({
  colors,
  divider = false,
  label,
  value,
}: {
  colors: (typeof Colors)[keyof typeof Colors];
  divider?: boolean;
  label: string;
  value: string;
}) {
  return (
    <View
      style={[
        styles.adDetailRow,
        divider ? { borderBottomColor: colors.border, borderBottomWidth: StyleSheet.hairlineWidth } : null,
      ]}>
      <Text style={[styles.adDetailLabel, { color: colors.textSecondary }]}>{label}</Text>
      <Text style={[styles.adDetailValue, { color: colors.text }]}>{value}</Text>
    </View>
  );
}

function ScreenMessage({
  colors,
  message,
  onBack,
  onRetry,
  title,
}: {
  colors: (typeof Colors)[keyof typeof Colors];
  message: string;
  onBack: () => void;
  onRetry?: () => void;
  title: string;
}) {
  return (
    <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
      <View style={styles.messageHeader}>
        <Text style={[styles.headerTitle, { color: colors.text }]}>{title}</Text>
        <Pressable
          accessibilityLabel={strings.common.back}
          accessibilityRole="button"
          onPress={onBack}
          style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}>
          <SymbolView
            name={{ ios: 'chevron.right', android: 'arrow_forward', web: 'arrow_forward' }}
            size={22}
            tintColor={colors.text}
          />
        </Pressable>
      </View>
      <Text accessibilityRole="alert" style={[styles.messageText, { color: colors.textSecondary }]}>
        {message}
      </Text>
      {onRetry ? (
        <Pressable
          accessibilityRole="button"
          onPress={onRetry}
          style={({ pressed }) => (pressed ? styles.pressed : null)}>
          <Text style={[styles.retryText, { color: colors.text }]}>{strings.common.retry}</Text>
        </Pressable>
      ) : null}
    </SafeAreaView>
  );
}

function AdNotFoundScreen({
  colors,
  onBack,
}: {
  colors: (typeof Colors)[keyof typeof Colors];
  onBack: () => void;
}) {
  return (
    <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
      <View style={styles.notFoundContent}>
        <View style={[styles.notFoundCodeContainer, { backgroundColor: colors.backgroundElement }]}>
          <Text style={[styles.notFoundCode, { color: colors.primary }]}>404</Text>
        </View>
        <Text style={[styles.notFoundTitle, { color: colors.text }]}>
          {strings.tabs.adNotFoundTitle}
        </Text>
        <Text style={[styles.notFoundMessage, { color: colors.textSecondary }]}>
          {strings.tabs.adNotFoundMessage}
        </Text>
        <Pressable
          accessibilityLabel={strings.common.back}
          accessibilityRole="button"
          onPress={onBack}
          style={({ pressed }) => [
            styles.notFoundBackButton,
            { backgroundColor: colors.primary },
            pressed ? styles.pressed : null,
          ]}>
          <SymbolView
            name={{ ios: 'chevron.right', android: 'arrow_forward', web: 'arrow_forward' }}
            size={18}
            tintColor={colors.onPrimary}
          />
          <Text style={[styles.notFoundBackText, { color: colors.onPrimary }]}>
            {strings.common.back}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function hasMissingMediaUrl(ad: AdDetails): boolean {
  return [ad.mainImage, ad.video, ...(ad.files ?? [])].some(
    (file) => file !== null && file !== undefined && !file.url,
  );
}

function getMediaSlides(ad: AdDetails, listAd?: MyAd): MediaSlide[] {
  const mediaById = new Map<number, AdMedia>();
  const fallbackFiles = [
    ...(listAd?.mainImage ? [listAd.mainImage] : []),
    ...(listAd?.files ?? []),
    ...(listAd?.video ? [listAd.video] : []),
  ];
  const detailFiles = [
    ...(ad.mainImage ? [ad.mainImage] : []),
    ...(ad.files ?? []),
    ...(ad.video ? [ad.video] : []),
  ];

  for (const file of [...fallbackFiles, ...detailFiles]) {
    const previous = mediaById.get(file.id);
    mediaById.set(file.id, {
      ...previous,
      ...file,
      url: file.url ?? previous?.url,
    });
  }

  const videoFile =
    ad.video ??
    listAd?.video ??
    [...mediaById.values()].find((file) => isVideoFile(file));
  const video = videoFile ? mediaById.get(videoFile.id) : undefined;
  const slides: MediaSlide[] =
    video?.url
      ? [{ type: 'video', key: `video-${video.id}`, uri: video.url }]
      : [];
  const orderedImages = [
    ...(ad.mainImage ? [ad.mainImage] : []),
    ...(listAd?.mainImage ? [listAd.mainImage] : []),
    ...(ad.files ?? []),
    ...(listAd?.files ?? []),
  ];
  const addedImages = new Set<number>();

  for (const file of orderedImages) {
    if (file.id === videoFile?.id || isVideoFile(file) || addedImages.has(file.id)) continue;
    const image = mediaById.get(file.id);
    if (!image?.url) continue;
    addedImages.add(file.id);
    slides.push({ type: 'image', key: `image-${image.id}`, uri: image.url });
  }

  return slides;
}

function isVideoFile(file: AdMedia): boolean {
  return /\.(mp4|mov|m4v|webm)(?:[?#]|$)/i.test(file.storedName ?? file.url ?? '');
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  scrollView: { flex: 1 },
  scrollContent: { paddingBottom: Spacing.three },
  centered: {
    alignItems: 'center',
    flex: 1,
    gap: Spacing.three,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  notFoundContent: { alignItems: 'center', flex: 1, gap: Spacing.three, justifyContent: 'center' },
  notFoundCodeContainer: {
    alignItems: 'center',
    borderRadius: 24,
    height: 112,
    justifyContent: 'center',
    width: 160,
  },
  notFoundCode: { fontSize: 42, fontWeight: '700', letterSpacing: 2 },
  notFoundTitle: { fontSize: 20, fontWeight: '600', textAlign: 'center' },
  notFoundMessage: { fontSize: 14, lineHeight: 24, textAlign: 'center' },
  notFoundBackButton: {
    alignItems: 'center',
    alignSelf: 'stretch',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    justifyContent: 'center',
    marginTop: Spacing.two,
    minHeight: 48,
    paddingHorizontal: Spacing.four,
  },
  notFoundBackText: { fontSize: 15, fontWeight: '500' },
  header: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    minHeight: 52,
  },
  headerTitle: { fontSize: 16, fontWeight: '500', textAlign: 'right' },
  backButton: { alignItems: 'center', height: 44, justifyContent: 'center' },
  bookmarkButton: { alignItems: 'center', height: 44, justifyContent: 'center', width: 44 },
  bookmarkFill: {
    alignItems: 'center',
    height: 24,
    justifyContent: 'center',
    position: 'absolute',
    width: 24,
  },
  bookmarkFillBody: {
    borderTopLeftRadius: 2,
    borderTopRightRadius: 2,
    height: 22,
    position: 'relative',
    width: 18,
  },
  bookmarkCutout: {
    alignSelf: 'center',
    borderBottomWidth: 7,
    borderLeftColor: 'transparent',
    borderLeftWidth: 9,
    borderRightColor: 'transparent',
    borderRightWidth: 9,
    bottom: 0,
    height: 0,
    position: 'absolute',
    width: 0,
  },
  bookmarkError: { fontSize: 12, paddingHorizontal: Spacing.three, textAlign: 'right' },
  gallery: { backgroundColor: Colors.light.surfaceMuted, width: '100%' },
  galleryPhotoCount: {
    alignItems: 'center',
    alignSelf: 'flex-start',
    flexDirection: 'row',
    gap: Spacing.one,
    marginTop: Spacing.one,
    paddingHorizontal: Spacing.three,
  },
  galleryPhotoCountText: { fontSize: 12 },
  slide: {
    alignItems: 'center',
    backgroundColor: Colors.light.surfaceMuted,
    justifyContent: 'center',
  },
  viewer: {
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
    flex: 1,
  },
  viewerHeader: {
    alignItems: 'center',
    height: 48,
    justifyContent: 'center',
    position: 'relative',
    width: '100%',
  },
  viewerPageCount: { color: '#FFFFFF', fontSize: 14, fontWeight: '500' },
  viewerCloseButton: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    position: 'absolute',
    right: Spacing.three,
    width: 44,
  },
  viewerCarousel: { flex: 1, width: '100%' },
  viewerSlide: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.94)',
    justifyContent: 'center',
  },
  viewerImage: { height: '100%', width: '100%' },
  videoControls: {
    backgroundColor: 'rgba(0, 0, 0, 0.64)',
    borderRadius: 12,
    bottom: Spacing.two,
    left: Spacing.two,
    paddingHorizontal: Spacing.two,
    paddingVertical: Spacing.one,
    position: 'absolute',
    right: Spacing.two,
  },
  videoControlsRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-around',
  },
  videoControlButton: {
    alignItems: 'center',
    height: 44,
    justifyContent: 'center',
    width: 48,
  },
  videoMainControlButton: {
    height: 52,
    width: 56,
  },
  videoTimeline: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: Spacing.one,
  },
  videoTime: {
    color: '#FFFFFF',
    fontSize: 11,
    minWidth: 34,
    textAlign: 'center',
  },
  videoProgressTrack: {
    backgroundColor: 'rgba(255, 255, 255, 0.42)',
    borderRadius: 2,
    flex: 1,
    height: 4,
    justifyContent: 'center',
  },
  videoProgressTouchArea: {
    alignItems: 'stretch',
    flex: 1,
    height: 28,
    justifyContent: 'center',
  },
  videoProgressFill: {
    backgroundColor: '#FFFFFF',
    borderRadius: 2,
    height: '100%',
  },
  mediaPlaceholder: { alignItems: 'center', justifyContent: 'center' },
  placeholderText: { fontSize: 14, textAlign: 'center' },
  details: { gap: Spacing.two, padding: Spacing.three },
  adTags: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 2, marginTop: 8 },
  adTag: { borderRadius: 4, fontSize: 11, overflow: 'hidden', paddingHorizontal: 6, paddingVertical: 2 },
  mapSection: { gap: Spacing.two, marginTop: Spacing.two },
  mapPreviewTouchable: { borderRadius: 12, overflow: 'hidden' },
  mapCoordinates: { fontSize: 12, textAlign: 'right' },
  reportButton: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    justifyContent: 'center',
    minHeight: 48,
    marginTop: Spacing.two,
  },
  reportButtonText: { fontSize: 14, fontWeight: '500' },
  adDetailRow: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: Spacing.one,
  },
  adDetailLabel: { fontSize: 13, textAlign: 'right' },
  adDetailValue: { fontSize: 14, fontWeight: '400', textAlign: 'left' },
  safetyLink: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    minHeight: 48,
    paddingHorizontal: Spacing.three,
  },
  safetyLinkText: { flex: 1, fontSize: 14, fontWeight: '400', textAlign: 'right' },
  contactActions: {
    borderTopColor: Colors.light.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    gap: Spacing.two,
    paddingBottom: Spacing.three,
    paddingHorizontal: Spacing.three,
    paddingTop: Spacing.three,
  },
  contactButtonsRow: {
    flexDirection: 'row-reverse',
    gap: Spacing.two,
  },
  contactIdentityError: { fontSize: 12, textAlign: 'right', width: '100%' },
  contactButton: {
    alignItems: 'center',
    borderRadius: 10,
    flex: 1,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    justifyContent: 'center',
    minHeight: 50,
  },
  contactButtonText: { fontSize: 16, fontWeight: '500' },
  navigationButton: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    justifyContent: 'center',
    marginBottom: 10,
    minHeight: 48,
  },
  fullscreenMap: { flex: 1 },
  fullscreenMapControls: {
    alignItems: 'stretch',
    flex: 1,
    justifyContent: 'space-between',
    paddingHorizontal: Spacing.three,
    paddingVertical: Spacing.two,
  },
  mapCloseButton: {
    alignItems: 'center',
    borderRadius: 22,
    height: 44,
    justifyContent: 'center',
    width: 44,
  },
  navigationModalOverlay: {
    backgroundColor: 'rgba(0, 0, 0, 0.42)',
    flex: 1,
    justifyContent: 'flex-end',
  },
  contactModalOverlay: { flex: 1, justifyContent: 'flex-end' },
  contactSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    gap: Spacing.two,
    padding: Spacing.three,
    width: '100%',
  },
  contactSheetHeader: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  contactSheetTitle: { fontSize: 16, fontWeight: '600', textAlign: 'right' },
  contactPhoneRow: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 56,
    paddingHorizontal: Spacing.two,
  },
  contactPhone: { flex: 1, fontSize: 16, fontWeight: '500', textAlign: 'center' },
  contactCopyButton: { alignItems: 'center', height: 44, justifyContent: 'center', width: 44 },
  contactError: { fontSize: 12, textAlign: 'right' },
  contactCallAction: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    justifyContent: 'center',
    minHeight: 50,
  },
  navigationSheet: {
    borderTopLeftRadius: 20,
    borderTopRightRadius: 20,
    gap: Spacing.two,
    padding: Spacing.three,
    width: '100%',
  },
  navigationSheetHeader: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 44,
  },
  navigationSheetTitle: { fontSize: 16, fontWeight: '600', textAlign: 'right' },
  navigationCloseButton: {
    alignItems: 'center',
    height: 40,
    justifyContent: 'center',
    width: 40,
  },
  navigationError: { fontSize: 12, textAlign: 'right' },
  navigationOption: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    minHeight: 48,
    paddingHorizontal: Spacing.three,
  },
  navigationOptionText: { flex: 1, fontSize: 15, textAlign: 'right' },
  title: { fontSize: 16, fontWeight: '500', lineHeight: 27, textAlign: 'right' },
  publishedAt: { fontSize: 12, textAlign: 'right' },
  descriptionTitle: { fontSize: 15, fontWeight: '500', lineHeight: 27, textAlign: 'right', marginBottom: Spacing.three, marginTop: Spacing.three },
  description: { fontSize: 14, lineHeight: 27, textAlign: 'right' },
  viewTrackingError: { fontSize: 12, textAlign: 'right' },
  messageHeader: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    width: '100%',
  },
  messageText: { fontSize: 15, lineHeight: 24, textAlign: 'center' },
  retryText: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.7 },
});
