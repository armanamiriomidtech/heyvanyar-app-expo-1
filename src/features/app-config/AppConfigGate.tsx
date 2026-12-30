import { useQuery } from '@tanstack/react-query';
import Constants from 'expo-constants';
import { createContext, useCallback, useContext, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  AppState,
  Linking,
  Modal,
  Platform,
  Pressable,
  StyleSheet,
  View,
  useColorScheme,
} from 'react-native';
import { SafeAreaView, useSafeAreaInsets } from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, Spacing } from '@/constants/theme';
import { HttpError } from '@/services/http';

import {
  appConfigQueryKey,
  formatPersianDateTime,
  getPublicAppConfig,
  isOlderVersion,
  type AppConfigFeature,
  type PublicAppConfig,
} from './api';

interface AppConfigContextValue {
  config: PublicAppConfig;
  requestFeature: (feature: AppConfigFeature) => boolean;
}

const AppConfigContext = createContext<AppConfigContextValue | null>(null);

function isNetworkError(error: unknown): boolean {
  if (error instanceof HttpError) return false;
  if (error instanceof TypeError) return true;
  return (
    error instanceof Error &&
    /failed to fetch|network request failed|networkerror|load failed|connection (?:refused|failed|timed out)|timed out/i.test(
      error.message,
    )
  );
}

export function useAppConfig(): AppConfigContextValue {
  const value = useContext(AppConfigContext);
  if (!value) throw new Error('useAppConfig must be used inside AppConfigGate');
  return value;
}

export function AppConfigGate({ children }: { children: React.ReactNode }) {
  const query = useQuery({
    queryKey: appConfigQueryKey,
    queryFn: getPublicAppConfig,
    retry: false,
    staleTime: 60_000,
  });
  const [blockedFeature, setBlockedFeature] = useState<AppConfigFeature | null>(null);
  const [storeError, setStoreError] = useState('');
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const appConfig = query.data;
  const refetchConfig = query.refetch;

  useEffect(() => {
    if (query.isError) {
      console.error('Failed to load public app configuration', query.error);
    }
  }, [query.error, query.isError]);

  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active' && appConfig) {
        setBlockedFeature(null);
        void refetchConfig();
      }
    });
    return () => subscription.remove();
  }, [appConfig, refetchConfig]);

  const requestFeature = useCallback(
    (feature: AppConfigFeature) => {
      if (query.data?.features[feature] !== false) return true;
      setBlockedFeature(feature);
      return false;
    },
    [query.data],
  );

  if (query.isError || !query.data) {
    return (
      <SafeAreaView style={[styles.centered, { backgroundColor: colors.background }]}>
        {query.isError ? (
          <>
            <Text accessibilityRole="alert" style={[styles.message, { color: colors.text }]}>
              {isNetworkError(query.error)
                ? strings.appConfig.connectionError
                : strings.appConfig.loadError}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void query.refetch()}
              style={[styles.retryButton, { backgroundColor: colors.primary }]}>
              <Text style={{ color: colors.onPrimary }}>{strings.appConfig.retry}</Text>
            </Pressable>
          </>
        ) : (
          <>
            <ActivityIndicator color={colors.primary} />
            <Text style={[styles.message, { color: colors.textSecondary }]}>
              {strings.appConfig.loading}
            </Text>
          </>
        )}
      </SafeAreaView>
    );
  }

  const appVersion = Constants.expoConfig?.version ?? '0.0.0';
  const isUpdateRequired =
    query.data.forceUpdateEnabled &&
    query.data.latestVersion !== null &&
    isOlderVersion(appVersion, query.data.latestVersion);
  const globalBlock = !query.data.appEnabled
    ? 'appDisabled'
    : isUpdateRequired
      ? 'forceUpdate'
      : null;
  const storeUrl = getStoreUrl();

  const openStore = async () => {
    if (!storeUrl) return;
    setStoreError('');
    try {
      await Linking.openURL(storeUrl);
    } catch {
      setStoreError(strings.appConfig.storeOpenError);
    }
  };

  const featureTitle = blockedFeature
    ? strings.appConfig.featureDisabledTitle(strings.appConfig.featureNames[blockedFeature])
    : '';
  const featureScheduleEnd = blockedFeature
    ? query.data.schedules?.[blockedFeature]?.endsAt
    : null;
  const featureUntil = formatPersianDateTime(featureScheduleEnd);
  const featureMessage =
    blockedFeature && featureUntil
      ? strings.appConfig.featureDisabledUntil(
          strings.appConfig.featureNames[blockedFeature],
          featureUntil,
        )
      : blockedFeature
        ? strings.appConfig.featureDisabled(
            strings.appConfig.featureNames[blockedFeature],
          )
        : '';

  return (
    <AppConfigContext.Provider value={{ config: query.data, requestFeature }}>
      <View style={styles.flex}>
        {globalBlock ? null : children}
        <SettingsBottomSheet
          visible={Boolean(globalBlock || blockedFeature)}
          title={
            globalBlock === 'appDisabled'
              ? strings.appConfig.appDisabledTitle
              : globalBlock === 'forceUpdate'
                ? strings.appConfig.forceUpdateTitle
                : featureTitle
          }
          message={
            globalBlock === 'appDisabled'
              ? strings.appConfig.appDisabledMessage
              : globalBlock === 'forceUpdate'
                ? strings.appConfig.forceUpdateMessage(
                    appVersion,
                    query.data.latestVersion ?? '',
                  )
                : featureMessage
          }
          colors={colors}
          dismissible={!globalBlock}
          closeLabel={strings.appConfig.close}
          primaryLabel={
            !globalBlock
              ? strings.appConfig.close
              : globalBlock === 'appDisabled' || !storeUrl
                ? strings.appConfig.checkAgain
                : strings.appConfig.updateApp
          }
          onClose={() => setBlockedFeature(null)}
          onPrimary={() => {
            if (!globalBlock) {
              setBlockedFeature(null);
              return;
            }
            if (globalBlock === 'appDisabled' || !storeUrl) {
              void query.refetch();
              return;
            }
            void openStore();
          }}
          secondaryLabel={
            globalBlock === 'forceUpdate' && storeUrl
              ? strings.appConfig.checkAgain
              : undefined
          }
          onSecondary={() => void query.refetch()}
          errorMessage={storeError}
        />
      </View>
    </AppConfigContext.Provider>
  );
}

function getStoreUrl(): string | null {
  const extra = Constants.expoConfig?.extra;
  const configuredUrl =
    Platform.OS === 'ios'
      ? extra?.iosStoreUrl
      : Platform.OS === 'android'
        ? extra?.androidStoreUrl
        : null;
  if (typeof configuredUrl === 'string' && /^https?:\/\//i.test(configuredUrl)) {
    return configuredUrl;
  }

  if (Platform.OS === 'android') {
    const packageName = Constants.expoConfig?.android?.package;
    if (packageName) {
      return `https://play.google.com/store/apps/details?id=${encodeURIComponent(packageName)}`;
    }
  }
  return null;
}

function SettingsBottomSheet({
  visible,
  title,
  message,
  colors,
  dismissible,
  closeLabel,
  primaryLabel,
  onClose,
  onPrimary,
  secondaryLabel,
  onSecondary,
  errorMessage,
}: {
  visible: boolean;
  title: string;
  message: string;
  colors: (typeof Colors)[keyof typeof Colors];
  dismissible: boolean;
  closeLabel: string;
  primaryLabel: string;
  onClose: () => void;
  onPrimary: () => void;
  secondaryLabel?: string;
  onSecondary?: () => void;
  errorMessage: string;
}) {
  const insets = useSafeAreaInsets();
  return (
    <Modal
      animationType="slide"
      onRequestClose={dismissible ? onClose : () => undefined}
      transparent
      visible={visible}>
      <View style={styles.modalOverlay}>
        <Pressable
          accessibilityLabel={dismissible ? closeLabel : title}
          accessibilityRole="button"
          onPress={dismissible ? onClose : undefined}
          style={StyleSheet.absoluteFill}
        />
        <View
          style={[
            styles.sheet,
            {
              backgroundColor: colors.background,
              paddingBottom: Math.max(insets.bottom, Spacing.three),
            },
          ]}>
          <Text style={[styles.sheetTitle, { color: colors.text }]}>{title}</Text>
          <Text style={[styles.sheetMessage, { color: colors.textSecondary }]}>{message}</Text>
          {errorMessage ? (
            <Text accessibilityRole="alert" style={[styles.storeError, { color: colors.error }]}>
              {errorMessage}
            </Text>
          ) : null}
          {!dismissible ? (
            <Pressable
              accessibilityRole="button"
              onPress={onPrimary}
              style={({ pressed }) => [
                styles.primaryButton,
                { backgroundColor: colors.primary },
                pressed ? styles.pressed : null,
              ]}>
              <Text style={{ color: colors.onPrimary }}>{primaryLabel}</Text>
            </Pressable>
          ) : null}
          {secondaryLabel && onSecondary ? (
            <Pressable
              accessibilityRole="button"
              onPress={onSecondary}
              style={({ pressed }) => [
                styles.secondaryButton,
                { borderColor: colors.border },
                pressed ? styles.pressed : null,
              ]}>
              <Text style={{ color: colors.primary }}>{secondaryLabel}</Text>
            </Pressable>
          ) : null}
          {dismissible ? (
            <Pressable
              accessibilityRole="button"
              onPress={onClose}
              style={({ pressed }) => [styles.closeButton, pressed ? styles.pressed : null]}>
              <Text style={{ color: colors.textSecondary }}>{closeLabel}</Text>
            </Pressable>
          ) : null}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  centered: {
    alignItems: 'center',
    flex: 1,
    gap: Spacing.three,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  message: { fontSize: 14, lineHeight: 25, textAlign: 'center' },
  retryButton: {
    alignItems: 'center',
    borderRadius: 12,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: Spacing.four,
  },
  modalOverlay: { flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0, 0, 0, 0.42)' },
  sheet: {
    borderTopLeftRadius: 24,
    borderTopRightRadius: 24,
    gap: Spacing.three,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.four,
  },
  sheetTitle: { fontSize: 17, fontWeight: '600', textAlign: 'center' },
  sheetMessage: { fontSize: 14, lineHeight: 26, textAlign: 'center' },
  storeError: { fontSize: 12, lineHeight: 20, textAlign: 'center' },
  primaryButton: {
    alignItems: 'center',
    borderRadius: 12,
    justifyContent: 'center',
    minHeight: 50,
    paddingHorizontal: Spacing.three,
  },
  secondaryButton: {
    alignItems: 'center',
    borderRadius: 12,
    borderWidth: StyleSheet.hairlineWidth,
    justifyContent: 'center',
    minHeight: 48,
    paddingHorizontal: Spacing.three,
  },
  closeButton: { alignItems: 'center', justifyContent: 'center', minHeight: 42 },
  pressed: { opacity: 0.75 },
});
