import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { useFonts } from 'expo-font';
import { NavigationBar } from 'expo-navigation-bar';
import {
  DarkTheme,
  DefaultTheme,
  Redirect,
  Stack,
  ThemeProvider,
  usePathname,
  useSegments,
} from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { StatusBar } from 'expo-status-bar';
import { useCallback, useEffect, useState } from 'react';
import { Pressable, StyleSheet, View, useColorScheme } from 'react-native';
import {
  SafeAreaProvider,
  SafeAreaView,
  useSafeAreaInsets,
} from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, FontFamilies, Spacing } from '@/constants/theme';
import { getOrCreateGuestId } from '@/features/ads/viewTracking';
import { AppConfigGate } from '@/features/app-config/AppConfigGate';
import { isPostLoginRouteActive } from '@/features/auth/returnRoute';
import { PushNotificationRegistration } from '@/features/notifications/PushNotificationRegistration';
import { useAuthStore } from '@/store/authStore';

SplashScreen.preventAutoHideAsync();

export default function RootLayout() {
  const colorScheme = useColorScheme();
  const status = useAuthStore((state) => state.status);
  const hydrate = useAuthStore((state) => state.hydrate);
  const [fontsLoaded, fontError] = useFonts({
    [FontFamilies.regular]: require('@/assets/fonts/iransans/IRANSans-web.ttf'),
    [FontFamilies.light]: require('@/assets/fonts/iransans/IRANSans-Light-web.ttf'),
    [FontFamilies.medium]: require('@/assets/fonts/iransans/IRANSans-Medium-web.ttf'),
    [FontFamilies.bold]: require('@/assets/fonts/iransans/IRANSans-Bold-web.ttf'),
  });
  const [queryClient] = useState(
    () => new QueryClient({ defaultOptions: { mutations: { retry: false } } }),
  );
  const [hydrationError, setHydrationError] = useState(false);
  const [isHydrated, setIsHydrated] = useState(false);

  const restoreSession = useCallback(async () => {
    setHydrationError(false);
    setIsHydrated(false);
    try {
      await hydrate();
    } catch {
      setHydrationError(true);
    } finally {
      setIsHydrated(true);
    }
  }, [hydrate]);

  useEffect(() => {
    void restoreSession();
  }, [restoreSession]);

  useEffect(() => {
    void getOrCreateGuestId().catch((error: unknown) => {
      console.error('Failed to initialize ad view guest ID', error);
    });
  }, []);

  useEffect(() => {
    if (!isHydrated || (!fontsLoaded && !fontError)) return;
    void SplashScreen.hideAsync().catch(() => setHydrationError(true));
  }, [fontError, fontsLoaded, isHydrated]);

  const theme = colorScheme === 'dark' ? DarkTheme : DefaultTheme;
  const colors = Colors[colorScheme === 'dark' ? 'dark' : 'light'];
  const isLoading = !isHydrated || status === 'loading' || (!fontsLoaded && !fontError);

  return (
    <SafeAreaProvider>
      <QueryClientProvider client={queryClient}>
        <ThemeProvider value={theme}>
          <View style={styles.root}>
            <StatusBar style="dark" />
            <NavigationBar style="dark" />
            <PushNotificationRegistration enabled={status === 'authenticated' && !isLoading} />
            {isLoading ? null : hydrationError ? (
              <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
                <View style={styles.errorContent}>
                  <Text style={[styles.errorText, { color: colors.text }]}>
                    {strings.auth.sessionRestoreError}
                  </Text>
                  <Pressable
                    accessibilityLabel={strings.common.retry}
                    accessibilityRole="button"
                    onPress={() => void restoreSession()}
                    style={[styles.retryButton, { backgroundColor: colors.primary }]}>
                    <Text style={{ color: colors.onPrimary }}>{strings.common.retry}</Text>
                  </Pressable>
                </View>
              </SafeAreaView>
            ) : fontError ? (
              <SafeAreaView style={[styles.safeArea, { backgroundColor: colors.background }]}>
                <View style={styles.errorContent}>
                  <Text style={[styles.errorText, { color: colors.text }]}>
                    {strings.common.fontLoadError}
                  </Text>
                </View>
              </SafeAreaView>
            ) : (
              <AppConfigGate>
                <AuthNavigation />
              </AppConfigGate>
            )}
            <SystemNavigationBarBackdrop />
          </View>
        </ThemeProvider>
      </QueryClientProvider>
    </SafeAreaProvider>
  );
}

function SystemNavigationBarBackdrop() {
  const insets = useSafeAreaInsets();
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];

  if (insets.bottom <= 0) return null;

  return (
    <View
      pointerEvents="none"
      style={[
        styles.navigationBarBackdrop,
        { backgroundColor: colors.backgroundElement, height: insets.bottom },
      ]}
    />
  );
}

function AuthNavigation() {
  const status = useAuthStore((state) => state.status);
  const postLoginRoute = useAuthStore((state) => state.postLoginRoute);
  const clearPostLoginRoute = useAuthStore((state) => state.clearPostLoginRoute);
  const pathname = usePathname();
  const segments = useSegments();
  const rootSegment = segments[0];

  useEffect(() => {
    if (
      status === 'authenticated' &&
      postLoginRoute &&
      isPostLoginRouteActive(pathname, postLoginRoute)
    ) {
      clearPostLoginRoute();
    }
  }, [clearPostLoginRoute, pathname, postLoginRoute, status]);

  if (status === 'unauthenticated') {
    if (rootSegment === 'ad-stage-three') {
      return <Redirect href={{ pathname: '/(auth)/login', params: { returnTo: 'ad-stage-three' } }} />;
    }
    if (rootSegment === 'my-ads' || rootSegment === 'my-profile') {
      return <Redirect href="/(auth)/login" />;
    }
    if (rootSegment === 'payments' || rootSegment === 'payment') {
      return <Redirect href="/(auth)/login" />;
    }
    if (
      rootSegment !== '(auth)' &&
      rootSegment !== '(tabs)' &&
      rootSegment !== 'ad' &&
      rootSegment !== 'chat' &&
      rootSegment !== 'featured-ad'
    ) {
      return <Redirect href="/(tabs)" />;
    }
  } else if (status === 'authenticated') {
    if (postLoginRoute) {
      return <Redirect href={postLoginRoute} />;
    }
    if (rootSegment === '(auth)') {
      return <Redirect href="/(tabs)/profile" />;
    }
    if (
      rootSegment !== '(tabs)' &&
      rootSegment !== 'ad-stage-two' &&
      rootSegment !== 'ad-stage-three' &&
      rootSegment !== 'my-ads' &&
      rootSegment !== 'my-profile' &&
      rootSegment !== 'payments' &&
      rootSegment !== 'payment' &&
      rootSegment !== 'ad' &&
      rootSegment !== 'chat' &&
      rootSegment !== 'featured-ad'
    ) {
      return <Redirect href="/(tabs)/profile" />;
    }
  }

  return (
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(auth)" />
      <Stack.Screen name="(tabs)" />
      <Stack.Screen name="featured-ad" />
      <Stack.Screen name="ad-stage-two" />
      <Stack.Screen name="ad-stage-three" />
      <Stack.Screen name="my-ads" />
      <Stack.Screen name="payments" />
      <Stack.Screen name="payment" />
      <Stack.Screen name="ad" />
      <Stack.Screen name="chat" />
    </Stack>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1 },
  navigationBarBackdrop: {
    bottom: 0,
    left: 0,
    position: 'absolute',
    right: 0,
  },
  safeArea: { flex: 1 },
  errorContent: {
    flex: 1,
    gap: Spacing.three,
    justifyContent: 'center',
    padding: Spacing.four,
  },
  errorText: { fontSize: 16, textAlign: 'right' },
  retryButton: {
    alignItems: 'center',
    borderRadius: 12,
    minHeight: 48,
    justifyContent: 'center',
  },
});