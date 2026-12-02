import { useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { useCallback, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Pressable,
  ScrollView,
  StyleSheet,
  Switch,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, Spacing } from '@/constants/theme';
import { createAd, updateAd } from '@/features/ads/createAdApi';
import { useAdDraftStore } from '@/features/ads/draftStore';
import { deleteStoredMedia } from '@/features/ads/mediaStorage';
import { MAX_AD_PRICE } from '@/features/ads/priceUtils';
import { getAuthErrorMessage } from '@/features/auth/api';
import type { MapCoordinates } from '@/features/location/neshanMapUtils';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { HttpError } from '@/services/http';
import { NeshanMap } from '../features/location/NeshanMap';

export default function AdStageThreeScreen() {
  const { shortLink: rawShortLink } = useLocalSearchParams<{ shortLink?: string | string[] }>();
  const shortLink = Array.isArray(rawShortLink) ? rawShortLink[0] : rawShortLink;
  const queryClient = useQueryClient();
  const draftStatus = useAdDraftStore((state) => state.status);
  const category = useAdDraftStore((state) => state.category);
  const details = useAdDraftStore((state) => state.details);
  const photos = useAdDraftStore((state) => state.photos);
  const video = useAdDraftStore((state) => state.video);
  const activeChat = useAdDraftStore((state) => state.activeChat);
  const showMobile = useAdDraftStore((state) => state.showMobile);
  const hydrate = useAdDraftStore((state) => state.hydrate);
  const setAdOptions = useAdDraftStore((state) => state.setAdOptions);
  const setDetails = useAdDraftStore((state) => state.setDetails);
  const clearDraft = useAdDraftStore((state) => state.clearDraft);
  const [errorMessage, setErrorMessage] = useState('');
  const [didAttemptPublish, setDidAttemptPublish] = useState(false);
  const [isPublishing, setIsPublishing] = useState(false);
  const publishLock = useRef(false);
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];

  useFocusEffect(
    useCallback(() => {
      let isFocused = true;
      let controller: AbortController | null = null;
      const checkHydration = () => {
        const draft = useAdDraftStore.getState();
        const needsHydration =
          draft.status === 'idle' ||
          (draft.status === 'ready' &&
            (shortLink ? draft.editShortLink !== shortLink : draft.editShortLink !== null));
        if (!needsHydration || controller) return;

        const requestController = new AbortController();
        controller = requestController;
        void hydrate(shortLink, requestController.signal)
          .catch((error: unknown) => {
            if (isFocused && !requestController.signal.aborted) {
              setErrorMessage(getAuthErrorMessage(error, strings.tabs.draftRestoreError));
            }
          })
          .finally(() => {
            if (controller === requestController) controller = null;
            checkHydration();
          });
      };
      const unsubscribe = useAdDraftStore.subscribe(checkHydration);
      checkHydration();

      return () => {
        isFocused = false;
        unsubscribe();
        controller?.abort();
      };
    }, [hydrate, shortLink]),
  );

  const hasUnreadyPhoto = photos.some(
    (photo) => photo.status !== 'uploaded' || photo.id === undefined,
  );
  const hasUnreadyVideo =
    video !== null && (video.status !== 'uploaded' || !video.storedName);
  const isMediaReady = !hasUnreadyPhoto && !hasUnreadyVideo;
  const hasContactOption = activeChat || showMobile;
  const hasCoordinates = (value: {
    latitude?: number | null;
    longitude?: number | null;
  }): value is { latitude: number; longitude: number } =>
    typeof value.latitude === 'number' &&
    Number.isFinite(value.latitude) &&
    value.latitude >= -90 &&
    value.latitude <= 90 &&
    typeof value.longitude === 'number' &&
    Number.isFinite(value.longitude) &&
    value.longitude >= -180 &&
    value.longitude <= 180;
  const selectedLocation = details.locationSelection;
  const initialMapCenter =
    selectedLocation && hasCoordinates(selectedLocation) ? selectedLocation : null;
  const titleLength = details.title.trim().length;
  const descriptionLength = details.description.trim().length;
  const price = Number(details.price);
  const isDetailsValid =
    details.locationId != null &&
    titleLength >= 3 &&
    titleLength <= 100 &&
    /^[0-9]+$/.test(details.price) &&
    price > 0 &&
    price <= MAX_AD_PRICE &&
    descriptionLength >= 10 &&
    descriptionLength <= 1000;
  const isPublishReady =
    Boolean(category) &&
    isDetailsValid &&
    hasCoordinates(details) &&
    isMediaReady &&
    hasContactOption;

  const updateContactOptions = (changes: { activeChat?: boolean; showMobile?: boolean }) => {
    const current = useAdDraftStore.getState();
    const nextActiveChat = changes.activeChat ?? current.activeChat;
    const nextShowMobile = changes.showMobile ?? current.showMobile;
    if (!nextActiveChat && !nextShowMobile) return;

    setErrorMessage('');
    void setAdOptions(changes).catch((error: unknown) =>
      setErrorMessage(getAuthErrorMessage(error, strings.tabs.adDetailsSaveError)),
    );
  };

  const handlePublish = async () => {
    if (publishLock.current || isPublishing) return;
    setDidAttemptPublish(true);
    if (!isPublishReady) return;

    const draft = useAdDraftStore.getState();
    if (!hasCoordinates(draft.details)) return;
    const validPhotos = draft.photos.every(
      (photo) => photo.status === 'uploaded' && photo.id !== undefined,
    );
    const validVideo =
      !draft.video ||
      (draft.video.status === 'uploaded' && Boolean(draft.video.storedName));
    if (
      !draft.category ||
      (shortLink && draft.editShortLink !== shortLink) ||
      draft.details.locationId == null ||
      !isDetailsValid ||
      !validPhotos ||
      !validVideo ||
      (!draft.activeChat && !draft.showMobile)
    ) {
      setErrorMessage(
        !validPhotos || !validVideo
          ? strings.tabs.adMediaNotReady
          : draft.details.locationId == null
            ? strings.tabs.adLocationRequired
            : !draft.activeChat && !draft.showMobile
              ? strings.tabs.contactOptionRequired
              : strings.tabs.adPublishError,
      );
      return;
    }

    publishLock.current = true;
    setIsPublishing(true);
    setErrorMessage('');
    try {
      const images = draft.photos.flatMap((photo) =>
        photo.id === undefined ? [] : [photo.id],
      );
      const request = {
        title: draft.details.title,
        price: draft.details.price,
        description: draft.details.description,
        locationId: draft.details.locationId,
        latitude: draft.details.latitude,
        longitude: draft.details.longitude,
        categoryId: draft.category.categoryId,
        images,
        ...(images.length > 0 ? { mainImageId: images[0] } : {}),
        ...(draft.video?.storedName ? { videoStoredName: draft.video.storedName } : {}),
        activeChat: draft.activeChat,
        showMobile: draft.showMobile,
      };
      let publishedShortLink: string | null;
      if (shortLink) {
        await updateAd(shortLink, request);
        publishedShortLink = shortLink;
      } else {
        const createdAd = await createAd(request);
        publishedShortLink = createdAd.shortLink ?? null;
      }

      await queryClient.invalidateQueries({ queryKey: ['my-ads'] });
      if (publishedShortLink) {
        await queryClient.invalidateQueries({ queryKey: ['my-ad', publishedShortLink] });
      }

      try {
        const media = await clearDraft();
        const cleanupResults = await Promise.allSettled([
          ...media.photos
            .filter((photo) => !photo.remote)
            .map((photo) => deleteStoredMedia(photo.key, photo.uri)),
          ...(media.video && !media.video.remote
            ? [deleteStoredMedia(media.video.key, media.video.uri)]
            : []),
        ]);
        if (cleanupResults.some((result) => result.status === 'rejected')) {
          Alert.alert(strings.tabs.mediaCleanupError);
        }
      } catch {
        Alert.alert(strings.tabs.adPublishCleanupError);
      }

      if (publishedShortLink) {
        router.replace({
          pathname: '/my-ads/[shortLink]',
          params: { shortLink: publishedShortLink },
        });
      } else {
        router.replace('/my-ads');
      }
    } catch (error) {
      if (error instanceof HttpError && error.status === 401) {
        router.replace({
          pathname: '/(auth)/login',
          params: { returnTo: 'ad-stage-three' },
        });
        return;
      }
      setErrorMessage(
        getAuthErrorMessage(
          error,
          shortLink ? strings.tabs.adUpdateError : strings.tabs.adPublishError,
        ),
      );
    } finally {
      publishLock.current = false;
      setIsPublishing(false);
    }
  };

  if (draftStatus === 'idle' || draftStatus === 'loading') {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <ActivityIndicator color={colors.textSecondary} />
        <Text style={{ color: colors.textSecondary }}>{strings.tabs.loadingDraft}</Text>
      </SafeAreaView>
    );
  }

  if (draftStatus === 'error') {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        <Text accessibilityRole="alert" style={[styles.error, { color: colors.text }]}>
          {errorMessage || strings.tabs.draftRestoreError}
        </Text>
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            setErrorMessage('');
            void hydrate(shortLink).catch((error: unknown) =>
              setErrorMessage(getAuthErrorMessage(error, strings.tabs.draftRestoreError)),
            );
          }}
          style={[styles.retryButton, { backgroundColor: colors.primary }]}>
          <Text style={{ color: colors.onPrimary }}>{strings.common.retry}</Text>
        </Pressable>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.title, { color: colors.text }]}>
          {shortLink ? strings.tabs.editAdDetailsTitle : strings.tabs.adStageThreeTitle}
        </Text>

        {didAttemptPublish && !category ? (
          <Text style={[styles.error, { color: colors.error }]}>
            {strings.tabs.categoryRequired}
          </Text>
        ) : null}
        {didAttemptPublish && !isDetailsValid ? (
          <Text style={[styles.error, { color: colors.error }]}>
            {strings.tabs.adDetailsRequired}
          </Text>
        ) : null}
        {didAttemptPublish && details.locationId == null ? (
          <Text style={[styles.error, { color: colors.error }]}>
            {strings.tabs.adLocationRequired}
          </Text>
        ) : null}

        <Text style={[styles.sectionLabel, { color: colors.text }]}>
          {strings.tabs.adCoordinateLabel}
        </Text>
        <NeshanMap
          key={
            initialMapCenter
              ? `${details.locationId}:${initialMapCenter.latitude}:${initialMapCenter.longitude}`
              : 'default-map-center'
          }
          backgroundColor={colors.backgroundElement}
          coordinate={hasCoordinates(details) ? details : null}
          editable
          errorColor={colors.error}
          initialCenter={initialMapCenter}
          onError={() => setErrorMessage(strings.tabs.neshanMapLoadError)}
          onCoordinateSelect={(coordinate: MapCoordinates) => {
            setErrorMessage('');
            void setDetails(coordinate).catch(() =>
              setErrorMessage(strings.tabs.adCoordinatesSaveError),
            );
          }}
          textColor={colors.text}
        />
        {didAttemptPublish && !hasCoordinates(details) ? (
          <Text style={[styles.error, { color: colors.error }]}>
            {strings.tabs.adCoordinatesRequired}
          </Text>
        ) : null}

        <View style={[styles.optionRow, { backgroundColor: colors.backgroundElement }]}>
          <Text style={[styles.optionLabel, { color: colors.text }]}>
            {strings.tabs.activeChatLabel}
          </Text>
          <Switch
            accessibilityLabel={strings.tabs.activeChatLabel}
            accessibilityRole="switch"
            disabled={isPublishing}
            onValueChange={(value) => updateContactOptions({ activeChat: value })}
            trackColor={{ false: colors.backgroundSelected, true: colors.primary }}
            value={activeChat}
          />
        </View>

        <View style={[styles.optionRow, { backgroundColor: colors.backgroundElement }]}>
          <Text style={[styles.optionLabel, { color: colors.text }]}>
            {strings.tabs.showMobileLabel}
          </Text>
          <Switch
            accessibilityLabel={strings.tabs.showMobileLabel}
            accessibilityRole="switch"
            disabled={isPublishing}
            onValueChange={(value) => updateContactOptions({ showMobile: value })}
            trackColor={{ false: colors.backgroundSelected, true: colors.primary }}
            value={showMobile}
          />
        </View>

        {didAttemptPublish && !hasContactOption ? (
          <Text style={[styles.error, { color: colors.error }]}>{strings.tabs.contactOptionRequired}</Text>
        ) : null}
        {!isMediaReady ? (
          <Text style={[styles.error, { color: colors.textSecondary }]}>
            {strings.tabs.adMediaNotReady}
          </Text>
        ) : null}
        {errorMessage ? (
          <Text accessibilityRole="alert" style={[styles.error, { color: colors.error }]}>
            {errorMessage}
          </Text>
        ) : null}
      </ScrollView>

      <View style={[styles.footer, { backgroundColor: colors.background }]}>
        <Pressable
          accessibilityRole="button"
          disabled={isPublishing}
          onPress={() =>
            router.replace(
              shortLink
                ? { pathname: '/ad-stage-two', params: { shortLink } }
                : { pathname: '/ad-stage-two', params: { shortLink: '' } },
            )
          }
          style={({ pressed }) => [
            styles.footerButton,
            styles.footerSecondaryButton,
            { borderColor: colors.backgroundSelected },
            pressed && !isPublishing ? styles.pressed : null,
            isPublishing ? styles.disabled : null,
          ]}>
          <Text style={{ color: colors.text }}>{strings.tabs.previousAd}</Text>
        </Pressable>
        <Pressable
          accessibilityRole="button"
          accessibilityState={{ disabled: isPublishing }}
          disabled={isPublishing}
          onPress={() => void handlePublish()}
          style={({ pressed }) => [
            styles.footerButton,
            styles.footerPrimaryButton,
            { backgroundColor: colors.primary },
            pressed && !isPublishing ? styles.pressed : null,
            isPublishing ? styles.disabled : null,
          ]}>
          {isPublishing ? (
            <ActivityIndicator color={colors.onPrimary} />
          ) : (
            <Text style={{ color: colors.onPrimary }}>
              {shortLink ? strings.tabs.editAdPublish : strings.tabs.publishAd}
            </Text>
          )}
        </Pressable>
      </View>
    </SafeAreaView>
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
  content: { flexGrow: 1, gap: Spacing.three, padding: Spacing.four },
  title: { fontSize: 16, fontWeight: '700', textAlign: 'right' },
  sectionLabel: { fontSize: 14, fontWeight: '500', textAlign: 'right' , marginTop: Spacing.two},
  coordinateValue: { fontSize: 12, textAlign: 'right' },
  optionRow: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 64,
    paddingHorizontal: Spacing.three,
  },
  optionLabel: { flex: 1, fontSize: 14, textAlign: 'right' },
  footer: {
    borderTopColor: Colors.light.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: Spacing.two,
    paddingBottom: 8,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
  },
  footerButton: {
    alignItems: 'center',
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 48,
  },
  footerSecondaryButton: { borderWidth: 1, flex: 1 },
  footerPrimaryButton: { flex: 1 },
  retryButton: {
    alignItems: 'center',
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: Spacing.four,
  },
  disabled: { opacity: 0.55 },
  pressed: { opacity: 0.75 },
  error: { lineHeight: 22, textAlign: 'right' },
});
