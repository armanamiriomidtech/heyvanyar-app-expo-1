import { useCallback, useState } from 'react';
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
import { useAdDraftStore, type DraftDetails } from '@/features/ads/draftStore';
import {
  formatPriceWithCommas,
  MAX_AD_PRICE,
  priceToPersianWords,
} from '@/features/ads/priceUtils';
import { getAuthErrorMessage, normalizeDigits } from '@/features/auth/api';
import { LocationPickerModal } from '@/features/location/LocationPickerModal';
import type { LocationSelectionAction } from '@/features/location/locationApi';
import { useColorScheme } from '@/hooks/use-color-scheme';

export default function AdStageTwoScreen() {
  const { shortLink: rawShortLink } = useLocalSearchParams<{ shortLink?: string | string[] }>();
  const shortLink = Array.isArray(rawShortLink) ? rawShortLink[0] : rawShortLink;
  const draftStatus = useAdDraftStore((state) => state.status);
  const details = useAdDraftStore((state) => state.details);
  const hydrate = useAdDraftStore((state) => state.hydrate);
  const setDetails = useAdDraftStore((state) => state.setDetails);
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
  const descriptionLength = details.description.trim().length;
  const isTitleValid = titleLength >= 3 && titleLength <= 100;
  const isPriceValid =
    /^[0-9]+$/.test(details.price) &&
    priceAmount > 0 &&
    priceAmount <= MAX_AD_PRICE &&
    !priceLimitError;
  const isFormValid =
    details.locationId != null &&
    isTitleValid &&
    isPriceValid &&
    descriptionLength >= 10 &&
    descriptionLength <= 1000;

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
      return;
    }

    setPriceLimitError(false);
    updateDetails({ price: digits });
  };

  const continueToMap = () => {
    setDidAttemptContinue(true);
    if (!isFormValid || errorMessage) return;
    router.push(
      shortLink
        ? { pathname: '/ad-stage-three', params: { shortLink } }
        : { pathname: '/ad-stage-three', params: { shortLink: '' } },
    );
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
              placeholder={strings.tabs.adPricePlaceholder}
              placeholderTextColor={colors.textSecondary}
              style={[
                styles.input,
                { backgroundColor: colors.backgroundElement, color: colors.text },
              ]}
              textAlign="right"
              value={formatPriceWithCommas(details.price)}
            />
            {priceInWords ? (
              <Text style={[styles.priceInWords, { color: colors.textSecondary }]}>
                {priceInWords}
              </Text>
            ) : null}
            {priceLimitError || (didAttemptContinue && !isPriceValid) ? (
              <Text style={[styles.fieldError, { color: colors.error }]}>
                {priceLimitError || priceAmount > MAX_AD_PRICE
                  ? strings.tabs.adPriceMaximumHint
                  : !details.price
                    ? strings.tabs.adPriceRequired
                    : strings.tabs.adPriceInvalid}
              </Text>
            ) : null}
          </View>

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
                  ? { pathname: '/(tabs)/ads', params: { shortLink } }
                  : { pathname: '/(tabs)/ads', params: { shortLink: '' } },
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
