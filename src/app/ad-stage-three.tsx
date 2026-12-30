import { useQueryClient } from '@tanstack/react-query';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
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
import { createAd, updateAd } from '@/features/ads/createAdApi';
import { useAdDraftStore } from '@/features/ads/draftStore';
import { deleteStoredMedia } from '@/features/ads/mediaStorage';
import { MAX_AD_PRICE } from '@/features/ads/priceUtils';
import { getAuthErrorMessage } from '@/features/auth/api';
import { useAppConfig } from '@/features/app-config/AppConfigGate';
import type { MapCoordinates } from '@/features/location/neshanMapUtils';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { HttpError } from '@/services/http';
import { NeshanMap } from '../features/location/NeshanMap';

export default function AdStageThreeScreen() {
  const {
    shortLink: rawShortLink,
    featured: rawFeatured,
  } = useLocalSearchParams<{ shortLink?: string | string[]; featured?: string | string[] }>();
  const shortLink = Array.isArray(rawShortLink) ? rawShortLink[0] : rawShortLink;
  const featuredParam = Array.isArray(rawFeatured) ? rawFeatured[0] : rawFeatured;
  const requestedFeatured = !shortLink && featuredParam === 'true';
  const { config, requestFeature } = useAppConfig();
  const requiredFeature = shortLink
    ? 'adEditing'
    : requestedFeatured
      ? 'premiumAdCreation'
      : 'adCreation';
  const canUseAdFlow = config.features[requiredFeature];
  const queryClient = useQueryClient();
  const draftStatus = useAdDraftStore((state) => state.status);
  const category = useAdDraftStore((state) => state.category);
  const details = useAdDraftStore((state) => state.details);
  const photos = useAdDraftStore((state) => state.photos);
  const video = useAdDraftStore((state) => state.video);
  const isFeatured = useAdDraftStore((state) => state.isFeatured);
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
  const { height } = useWindowDimensions();
  const [isMapFullscreenVisible, setIsMapFullscreenVisible] = useState(false);
  const [mapPickerSession, setMapPickerSession] = useState(0);
  const [selectedMapCoordinate, setSelectedMapCoordinate] = useState<MapCoordinates | null>(null);
  const [mapPickerError, setMapPickerError] = useState('');
  const [isSavingMapCoordinate, setIsSavingMapCoordinate] = useState(false);

  useEffect(() => {
    if (!canUseAdFlow) {
      requestFeature(requiredFeature);
      router.replace('/(tabs)');
    }
  }, [canUseAdFlow, requestFeature, requiredFeature]);

  useFocusEffect(
    useCallback(() => {
      if (!canUseAdFlow) return;
      let isFocused = true;
      let controller: AbortController | null = null;
      const checkHydration = () => {
        const draft = useAdDraftStore.getState();
        const needsHydration =
          draft.status === 'idle' ||
          (draft.status === 'ready' &&
            (shortLink
              ? draft.editShortLink !== shortLink
              : draft.editShortLink !== null || draft.isFeatured !== requestedFeatured));
        if (!needsHydration || controller) return;

        const requestController = new AbortController();
        controller = requestController;
        void hydrate(shortLink, requestController.signal, requestedFeatured)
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
    }, [canUseAdFlow, hydrate, requestedFeatured, shortLink]),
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
  const openMapPicker = () => {
    setMapPickerError('');
    setSelectedMapCoordinate(
      hasCoordinates(details)
        ? { latitude: details.latitude, longitude: details.longitude }
        : null,
    );
    setMapPickerSession((session) => session + 1);
    setIsMapFullscreenVisible(true);
  };
  const confirmMapCoordinate = async () => {
    if (!selectedMapCoordinate || isSavingMapCoordinate) return;
    setIsSavingMapCoordinate(true);
    setMapPickerError('');
    try {
      await setDetails(selectedMapCoordinate);
      setIsMapFullscreenVisible(false);
    } catch {
      setMapPickerError(strings.tabs.adCoordinatesSaveError);
    } finally {
      setIsSavingMapCoordinate(false);
    }
  };
  const titleLength = details.title.trim().length;
  const descriptionLength = details.description.trim().length;
  const price = Number(details.price);
  const isSpecialPrice = details.priceType === 'free' || details.priceType === 'contract';
  const isDetailsValid =
    details.locationId != null &&
    titleLength >= 3 &&
    titleLength <= 100 &&
    (isSpecialPrice ||
      (/^[0-9]+$/.test(details.price) && price > 0 && price <= MAX_AD_PRICE)) &&
    descriptionLength >= 10 &&
    descriptionLength <= 1000;
  const isPublishReady =
    Boolean(category) &&
    isDetailsValid &&
    hasCoordinates(details) &&
    isMediaReady &&
    hasContactOption;

  const updateContactOptions = (changes: { activeChat?: boolean; showMobile?: boolean }) => {
    setErrorMessage('');
    void setAdOptions(changes).catch((error: unknown) =>
      setErrorMessage(getAuthErrorMessage(error, strings.tabs.adDetailsSaveError)),
    );
  };

  const handlePublish = async () => {
    if (publishLock.current || isPublishing) return;
    if (!requestFeature(requiredFeature)) return;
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
      draft.photos.length > (draft.isFeatured ? 10 : 5) ||
      (!draft.isFeatured && (draft.video !== null || draft.tags.length > 0)) ||
      draft.tags.length > 2 ||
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
        price: draft.details.priceType ? '0' : draft.details.price,
        ...(draft.details.priceType ? { priceType: draft.details.priceType } : {}),
        description: draft.details.description,
        locationId: draft.details.locationId,
        latitude: draft.details.latitude,
        longitude: draft.details.longitude,
        categoryId: draft.category.categoryId,
        images,
        ...(images.length > 0 ? { mainImageId: images[0] } : {}),
        ...(draft.video?.storedName ? { videoStoredName: draft.video.storedName } : {}),
        ...(draft.isFeatured ? { tags: draft.tags, isPremium: true } : {}),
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

  if (!canUseAdFlow) return null;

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
            void hydrate(shortLink, undefined, requestedFeatured).catch((error: unknown) =>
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

        <Pressable
          accessibilityLabel={strings.tabs.activeChatLabel}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: activeChat, disabled: isPublishing }}
          disabled={isPublishing}
          onPress={() => updateContactOptions({ activeChat: !activeChat })}
          style={({ pressed }) => [
            styles.optionRow,
            { backgroundColor: colors.backgroundElement },
            pressed && !isPublishing ? styles.pressed : null,
            isPublishing ? styles.disabled : null,
          ]}>
          <Text style={[styles.optionLabel, { color: colors.text }]}>
            {strings.tabs.activeChatLabel}
          </Text>
          <View
            style={[
              styles.optionCheckbox,
              {
                borderColor: activeChat ? colors.primary : colors.textSecondary,
                backgroundColor: activeChat ? colors.primary : 'transparent',
              },
            ]}>
            {activeChat ? <Text style={{ color: colors.onPrimary }}>✓</Text> : null}
          </View>
        </Pressable>

        <Pressable
          accessibilityLabel={strings.tabs.showMobileLabel}
          accessibilityRole="checkbox"
          accessibilityState={{ checked: showMobile, disabled: isPublishing }}
          disabled={isPublishing}
          onPress={() => updateContactOptions({ showMobile: !showMobile })}
          style={({ pressed }) => [
            styles.optionRow,
            { backgroundColor: colors.backgroundElement },
            pressed && !isPublishing ? styles.pressed : null,
            isPublishing ? styles.disabled : null,
          ]}>
          <Text style={[styles.optionLabel, { color: colors.text }]}>
            {strings.tabs.showMobileLabel}
          </Text>
          <View
            style={[
              styles.optionCheckbox,
              {
                borderColor: showMobile ? colors.primary : colors.textSecondary,
                backgroundColor: showMobile ? colors.primary : 'transparent',
              },
            ]}>
            {showMobile ? <Text style={{ color: colors.onPrimary }}>✓</Text> : null}
          </View>
        </Pressable>

        {didAttemptPublish && !hasContactOption ? (
          <Text style={[styles.error, { color: colors.error }]}>{strings.tabs.contactOptionRequired}</Text>
        ) : null}

        <Text style={[styles.sectionLabel, { color: colors.text }]}>
          {strings.tabs.adCoordinateLabel}
        </Text>
        <View style={styles.mapPreview}>
          <NeshanMap
            backgroundColor={colors.backgroundElement}
            coordinate={hasCoordinates(details) ? details : null}
            editable
            errorColor={colors.error}
            height={380}
            initialCenter={initialMapCenter}
            onError={() => setErrorMessage(strings.tabs.neshanMapLoadError)}
            textColor={colors.text}
          />
          <Pressable
            accessibilityLabel={strings.tabs.adMapExpand}
            accessibilityRole="button"
            disabled={isPublishing}
            onPress={openMapPicker}
            style={StyleSheet.absoluteFill}
          />
        </View>
        {didAttemptPublish && !hasCoordinates(details) ? (
          <Text style={[styles.error, { color: colors.error }]}>
            {strings.tabs.adCoordinatesRequired}
          </Text>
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
                ? {
                    pathname: '/ad-stage-two',
                    params: { shortLink, featured: isFeatured ? 'true' : 'false' },
                  }
                : {
                    pathname: '/ad-stage-two',
                    params: { shortLink: '', featured: isFeatured ? 'true' : 'false' },
                  },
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
      <Modal
        animationType="fade"
        onRequestClose={() => {
          if (!isSavingMapCoordinate) setIsMapFullscreenVisible(false);
        }}
        statusBarTranslucent
        visible={isMapFullscreenVisible}>
        <View style={[styles.fullscreenMap, { backgroundColor: colors.background }]}>
          <View style={StyleSheet.absoluteFill}>
            <NeshanMap
              key={mapPickerSession}
              backgroundColor={colors.backgroundElement}
              coordinate={selectedMapCoordinate}
              editable
              errorColor={colors.error}
              height={height}
              initialCenter={selectedMapCoordinate ?? initialMapCenter}
              onCoordinateSelect={setSelectedMapCoordinate}
              onError={() => setMapPickerError(strings.tabs.neshanMapLoadError)}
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
              disabled={isSavingMapCoordinate}
              onPress={() => setIsMapFullscreenVisible(false)}
              style={({ pressed }) => [
                styles.mapCloseButton,
                { backgroundColor: colors.background },
                pressed && !isSavingMapCoordinate ? styles.pressed : null,
                isSavingMapCoordinate ? styles.disabled : null,
              ]}>
              <SymbolView
                name={{ ios: 'xmark', android: 'close', web: 'close' }}
                size={20}
                tintColor={colors.text}
              />
            </Pressable>
            <View style={styles.mapConfirmGroup}>
              {mapPickerError ? (
                <Text
                  accessibilityRole="alert"
                  style={[
                    styles.mapPickerError,
                    { color: colors.error, backgroundColor: colors.background },
                  ]}>
                  {mapPickerError}
                </Text>
              ) : null}
              <Pressable
                accessibilityRole="button"
                accessibilityState={{
                  disabled: !selectedMapCoordinate || isSavingMapCoordinate,
                }}
                disabled={!selectedMapCoordinate || isSavingMapCoordinate}
                onPress={() => void confirmMapCoordinate()}
                style={({ pressed }) => [
                  styles.mapConfirmButton,
                  { backgroundColor: colors.primary },
                  pressed && !isSavingMapCoordinate ? styles.pressed : null,
                  !selectedMapCoordinate || isSavingMapCoordinate ? styles.disabled : null,
                ]}>
                {isSavingMapCoordinate ? (
                  <ActivityIndicator color={colors.onPrimary} />
                ) : (
                  <Text style={{ color: colors.onPrimary }}>{strings.tabs.locationConfirm}</Text>
                )}
              </Pressable>
            </View>
          </SafeAreaView>
        </View>
      </Modal>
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
  mapPreview: { position: 'relative' },
  optionRow: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 64,
    paddingHorizontal: Spacing.three,
  },
  optionLabel: { flex: 1, fontSize: 14, textAlign: 'right' },
  optionCheckbox: {
    alignItems: 'center',
    borderRadius: 5,
    borderWidth: 1,
    height: 22,
    justifyContent: 'center',
    width: 22,
  },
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
  mapConfirmGroup: { gap: Spacing.two },
  mapConfirmButton: {
    alignItems: 'center',
    borderRadius: 10,
    justifyContent: 'center',
    marginBottom: Spacing.three + Spacing.one,
    minHeight: 48,
  },
  mapPickerError: {
    borderRadius: 10,
    lineHeight: 22,
    padding: Spacing.two,
    textAlign: 'center',
  },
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
