import { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Keyboard,
  Platform,
  Pressable,
  ScrollView,
  StyleSheet,
  TextInput,
  View,
} from 'react-native';
import { router, useFocusEffect, useLocalSearchParams } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, FontFamilies, Spacing } from '@/constants/theme';
import { useAdDraftStore, type AdTag, type DraftDetails } from '@/features/ads/draftStore';
import {
  formatPriceWithCommas,
  MAX_AD_PRICE,
  priceToPersianWords,
} from '@/features/ads/priceUtils';
import { getAuthErrorMessage, normalizeDigits } from '@/features/auth/api';
import { useAppConfig } from '@/features/app-config/AppConfigGate';
import { LocationPickerModal } from '@/features/location/LocationPickerModal';
import type { LocationSelectionAction } from '@/features/location/locationApi';
import { useColorScheme } from '@/hooks/use-color-scheme';

const featuredTagLabels: Record<AdTag, string> = {
  URGENT: strings.tabs.featuredTagUrgent,
  DISCOUNTED: strings.tabs.featuredTagDiscounted,
  HAS_VIDEO: strings.tabs.featuredTagHasVideo,
  NEGOTIABLE: strings.tabs.featuredTagNegotiable,
};

export default function AdStageTwoScreen() {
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
  const draftStatus = useAdDraftStore((state) => state.status);
  const isFeatured = useAdDraftStore((state) => state.isFeatured);
  const tags = useAdDraftStore((state) => state.tags);
  const details = useAdDraftStore((state) => state.details);
  const hydrate = useAdDraftStore((state) => state.hydrate);
  const setDetails = useAdDraftStore((state) => state.setDetails);
  const setTags = useAdDraftStore((state) => state.setTags);
  const [errorMessage, setErrorMessage] = useState('');
  const [priceLimitError, setPriceLimitError] = useState(false);
  const [didAttemptContinue, setDidAttemptContinue] = useState(false);
  const [showLocationPicker, setShowLocationPicker] = useState(false);
  const [locationPickerSelection, setLocationPickerSelection] = useState<
    LocationSelectionAction[]
  >([]);
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const titleLength = details.title.trim().length;
  const priceAmount = Number(details.price);
  const priceType = details.priceType ?? null;
  const descriptionLength = details.description.trim().length;
  const isTitleValid = titleLength >= 3 && titleLength <= 100;
  const isPriceValid =
    priceType !== null ||
    (/^[0-9]+$/.test(details.price) &&
      priceAmount > 0 &&
      priceAmount <= MAX_AD_PRICE &&
      !priceLimitError);
  const isFormValid =
    details.locationId != null &&
    isTitleValid &&
    isPriceValid &&
    descriptionLength >= 10 &&
    descriptionLength <= 1000;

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

  const updateDetails = (changes: Partial<DraftDetails>) => {
    setErrorMessage('');
    void setDetails(changes).catch((error: unknown) =>
      setErrorMessage(getAuthErrorMessage(error, strings.tabs.adDetailsSaveError)),
    );
  };

  const openLocationPicker = () => {
    Keyboard.dismiss();
    const savedSelection = details.locationSelection;
    setLocationPickerSelection(
      savedSelection?.locationId != null
        ? [
            {
              ...savedSelection,
              key: `location:${savedSelection.locationId}`,
              whole: false,
              pathIds: savedSelection.pathIds.length
                ? savedSelection.pathIds
                : [savedSelection.locationId],
              selected: true,
            },
          ]
        : [],
    );
    setShowLocationPicker(true);
  };

  const confirmLocation = (_locationIds: number[], selectedLocation?: LocationSelectionAction) => {
    if (!selectedLocation && details.locationId != null && !details.locationSelection) {
      setShowLocationPicker(false);
      return;
    }
    const locationChanged = selectedLocation?.locationId !== details.locationId;
    updateDetails({
      locationId: selectedLocation?.locationId ?? null,
      locationTitle: selectedLocation?.title ?? null,
      locationSelection: selectedLocation ?? null,
      ...(locationChanged ? { latitude: null, longitude: null } : {}),
    });
    setShowLocationPicker(false);
  };

  const priceInWords = priceToPersianWords(details.price);
  const locationDisplay =
    details.locationTitle ??
    details.locationSelection?.title ??
    (details.locationId != null
      ? strings.tabs.adLocationSelected
      : strings.tabs.adLocationPlaceholder);

  const handlePriceChange = (value: string) => {
    const digits = normalizeDigits(value).replace(/\D/g, '').replace(/^0+(?=\d)/, '');
    if (digits && Number(digits) > MAX_AD_PRICE) {
      setPriceLimitError(true);
      updateDetails({ priceType: null });
      return;
    }

    setPriceLimitError(false);
    updateDetails({ price: digits, priceType: null });
  };

  const togglePriceType = (nextType: 'free' | 'contract') => {
    setPriceLimitError(false);
    updateDetails({ priceType: priceType === nextType ? null : nextType });
  };

  const toggleFeaturedTag = (tag: AdTag) => {
    if (tag === 'HAS_VIDEO') return;
    setErrorMessage('');
    const currentTags = useAdDraftStore.getState().tags;
    const nextTags = currentTags.includes(tag)
      ? currentTags.filter((currentTag) => currentTag !== tag)
      : [...currentTags, tag];
    void setTags(nextTags).catch((error: unknown) =>
      setErrorMessage(getAuthErrorMessage(error, strings.tabs.featuredTagLimit)),
    );
  };

  const continueToMap = () => {
    if (!requestFeature(requiredFeature)) return;
    setDidAttemptContinue(true);
    if (!isFormValid || errorMessage) return;
    router.push(
      shortLink
        ? {
            pathname: '/ad-stage-three',
            params: { shortLink, featured: isFeatured ? 'true' : 'false' },
          }
        : {
            pathname: '/ad-stage-three',
            params: { shortLink: '', featured: isFeatured ? 'true' : 'false' },
          },
    );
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
      <KeyboardAvoidingView
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'}
        style={styles.keyboardAvoidingView}>
        <ScrollView
          contentContainerStyle={styles.scrollContent}
          keyboardShouldPersistTaps="handled">
          <Text style={[styles.title, { color: colors.text }]}>
            {shortLink ? strings.tabs.editAdDetailsTitle : strings.tabs.adDetailsTitle}
          </Text>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>
              {strings.tabs.adLocationLabel}
            </Text>
            <Pressable
              accessibilityLabel={strings.tabs.adLocationLabel}
              accessibilityRole="button"
              onPress={openLocationPicker}
              style={({ pressed }) => [
                styles.locationField,
                { backgroundColor: colors.backgroundElement },
                pressed ? styles.pressed : null,
              ]}>
              <Text
                style={[
                  styles.locationFieldText,
                  {
                    color:
                      details.locationId != null ? colors.text : colors.textSecondary,
                  },
                ]}>
                {locationDisplay}
              </Text>
              <Text style={[styles.locationArrow, { color: colors.textSecondary }]}>‹</Text>
            </Pressable>
            {didAttemptContinue && details.locationId == null ? (
              <Text style={[styles.fieldError, { color: colors.error }]}>
                {strings.tabs.adLocationRequired}
              </Text>
            ) : null}
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>{strings.tabs.adTitleLabel}</Text>
            <TextInput
              accessibilityLabel={strings.tabs.adTitleLabel}
              autoCapitalize="sentences"
              maxLength={100}
              onChangeText={(title) => updateDetails({ title })}
              placeholder={strings.tabs.adTitlePlaceholder}
              placeholderTextColor={colors.textSecondary}
              style={[styles.input, { backgroundColor: colors.backgroundElement, color: colors.text }]}
              textAlign="right"
              value={details.title}
            />
            {didAttemptContinue && !isTitleValid ? (
              <Text style={[styles.fieldError, { color: colors.error }]}>
                {titleLength === 0
                  ? strings.tabs.adTitleRequired
                  : strings.tabs.adTitleLengthError}
              </Text>
            ) : null}
          </View>

          <View style={styles.field}>
            <Text style={[styles.label, { color: colors.text }]}>{strings.tabs.adPriceLabel}</Text>
            <TextInput
              accessibilityLabel={strings.tabs.adPriceLabel}
              maxLength={15}
              keyboardType="number-pad"
              onChangeText={handlePriceChange}
              placeholder={
                priceType === 'free'
                  ? strings.tabs.adPriceFree
                  : priceType === 'contract'
                    ? strings.tabs.adPriceContract
                    : strings.tabs.adPricePlaceholder
              }
              placeholderTextColor={colors.textSecondary}
              style={[
                styles.input,
                { backgroundColor: colors.backgroundElement, color: colors.text },
              ]}
              textAlign="right"
              value={priceType === null ? formatPriceWithCommas(details.price) : ''}
            />
            <View style={styles.priceOptions}>
              {([
                ['free', strings.tabs.adPriceFree],
                ['contract', strings.tabs.adPriceContract],
              ] as const).map(([type, label]) => {
                const selected = priceType === type;
                return (
                  <Pressable
                    key={type}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected }}
                    onPress={() => togglePriceType(type)}
                    style={({ pressed }) => [
                      styles.priceOption,
                      { backgroundColor: colors.backgroundElement },
                      pressed ? styles.pressed : null,
                    ]}>
                    <Text style={[styles.priceOptionLabel, { color: colors.text }]}>{label}</Text>
                    <View
                      style={[
                        styles.checkbox,
                        {
                          borderColor: selected ? colors.primary : colors.textSecondary,
                          backgroundColor: selected ? colors.primary : 'transparent',
                        },
                      ]}>
                      {selected ? <Text style={{ color: colors.onPrimary }}>✓</Text> : null}
                    </View>
                  </Pressable>
                );
              })}
            </View>
            {priceInWords && priceType === null ? (
              <Text style={[styles.priceInWords, { color: colors.textSecondary }]}>
                {priceInWords}
              </Text>
            ) : null}
            {priceType === null && (priceLimitError || (didAttemptContinue && !isPriceValid)) ? (
              <Text style={[styles.fieldError, { color: colors.error }]}>
                {priceLimitError || priceAmount > MAX_AD_PRICE
                  ? strings.tabs.adPriceMaximumHint
                  : !details.price
                    ? strings.tabs.adPriceRequired
                    : strings.tabs.adPriceInvalid}
              </Text>
            ) : null}
          </View>

          {isFeatured ? (
            <View style={styles.tagSection}>
              <Text style={[styles.label, { color: colors.text }]}>
                {strings.tabs.featuredTagsTitle}
              </Text>
              {(['URGENT', 'DISCOUNTED', 'HAS_VIDEO', 'NEGOTIABLE'] as const).map((tag) => {
                const isVideoTag = tag === 'HAS_VIDEO';
                const selected = tags.includes(tag);
                return (
                  <Pressable
                    key={tag}
                    accessibilityRole="checkbox"
                    accessibilityState={{ checked: selected, disabled: isVideoTag }}
                    disabled={isVideoTag}
                    onPress={() => toggleFeaturedTag(tag)}
                    style={({ pressed }) => [
                      styles.tagOption,
                      { backgroundColor: colors.backgroundElement },
                      isVideoTag ? styles.disabled : null,
                      pressed && !isVideoTag ? styles.pressed : null,
                    ]}>
                    <Text style={[styles.tagLabel, { color: colors.text }]}>
                      {featuredTagLabels[tag]}
                    </Text>
                    <View
                      style={[
                        styles.checkbox,
                        {
                          borderColor: selected ? colors.primary : colors.textSecondary,
                          backgroundColor: selected ? colors.primary : 'transparent',
                        },
                      ]}>
                      {selected ? <Text style={{ color: colors.onPrimary }}>✓</Text> : null}
                    </View>
                  </Pressable>
                );
              })}
              <Text style={[styles.tagHint, { color: colors.textSecondary }]}>
                {strings.tabs.featuredTagVideoHint}
              </Text>
            </View>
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
            onPress={() =>
              router.replace(
                shortLink
                  ? {
                      pathname: '/(tabs)/ads',
                      params: { shortLink, featured: isFeatured ? 'true' : 'false' },
                    }
                  : isFeatured
                    ? '/featured-ad'
                  : {
                      pathname: '/(tabs)/ads',
                      params: { shortLink: '', featured: isFeatured ? 'true' : 'false' },
                    },
              )
            }
            style={({ pressed }) => [
              styles.footerButton,
              styles.secondaryButton,
              { borderColor: colors.backgroundSelected },
              pressed ? styles.pressed : null,
            ]}>
            <Text style={{ color: colors.text }}>{strings.tabs.previousAd}</Text>
          </Pressable>
          <Pressable
            accessibilityRole="button"
            accessibilityState={{ disabled: Boolean(errorMessage) }}
            disabled={Boolean(errorMessage)}
            onPress={continueToMap}
            style={({ pressed }) => [
              styles.footerButton,
              styles.primaryButton,
              { backgroundColor: colors.primary },
              pressed && !errorMessage ? styles.pressed : null,
              errorMessage ? styles.disabled : null,
            ]}>
            <Text style={{ color: colors.onPrimary }}>{strings.tabs.continueAd}</Text>
          </Pressable>
        </View>
      </KeyboardAvoidingView>
      <LocationPickerModal
        key={
          details.locationSelection
            ? `${details.locationSelection.locationId}:${details.locationSelection.title}:${details.locationSelection.type}:${details.locationSelection.whole}`
            : 'no-location'
        }
        initialLocation={details.locationSelection ?? undefined}
        onClose={() => setShowLocationPicker(false)}
        onConfirm={confirmLocation}
        onSelectionChange={setLocationPickerSelection}
        selection={locationPickerSelection}
        selectionMode="single"
        maxDepth={2}
        allowWholeSelection={false}
        visible={showLocationPicker}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  keyboardAvoidingView: { flex: 1 },
  centered: {
    alignItems: 'center',
    flex: 1,
    gap: Spacing.three,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  scrollContent: { flexGrow: 1, gap: Spacing.four, padding: Spacing.four },
  title: { fontSize: 16, fontWeight: '700', textAlign: 'right' },
  field: { gap: Spacing.two },
  priceOptions: { gap: Spacing.two },
  priceOption: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 48,
    paddingHorizontal: Spacing.three,
  },
  priceOptionLabel: { fontSize: 14, textAlign: 'right' },
  tagSection: { gap: Spacing.two },
  tagOption: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 50,
    paddingHorizontal: Spacing.three,
  },
  tagLabel: { fontSize: 14, textAlign: 'right' },
  tagHint: { fontSize: 12, textAlign: 'right' },
  checkbox: {
    alignItems: 'center',
    borderRadius: 5,
    borderWidth: 1,
    height: 22,
    justifyContent: 'center',
    width: 22,
  },
  label: { fontSize: 14, fontWeight: '500', textAlign: 'right' },
  input: {
    borderRadius: 10,
    fontFamily: FontFamilies.regular,
    fontSize: 14,
    minHeight: 50,
    paddingHorizontal: Spacing.three,
    textAlign: 'right',
    writingDirection: 'rtl',
  },
  locationField: {
    alignItems: 'center',
    borderRadius: 10,
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 50,
    paddingHorizontal: Spacing.three,
  },
  locationFieldText: { flex: 1, fontSize: 14, textAlign: 'right' },
  locationArrow: { fontSize: 24, marginStart: Spacing.two },
  priceInWords: { fontSize: 12, lineHeight: 20, textAlign: 'right' },
  fieldError: { fontSize: 12, lineHeight: 20, textAlign: 'right' },
  // hint: { fontSize: 12, lineHeight: 20, textAlign: 'right' },
  footer: {
    flexDirection: 'row',
    gap: Spacing.two,
    borderTopColor: Colors.light.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: 8,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
  },
  footerButton: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 48,
  },
  secondaryButton: { flex: 1 },
  primaryButton: { flex: 1 },
  disabled: { opacity: 0.55 },
  retryButton: {
    alignItems: 'center',
    borderRadius: 10,
    justifyContent: 'center',
    minHeight: 44,
    paddingHorizontal: Spacing.four,
  },
  pressed: { opacity: 0.75 },
  error: { lineHeight: 22, textAlign: 'right' },
});
