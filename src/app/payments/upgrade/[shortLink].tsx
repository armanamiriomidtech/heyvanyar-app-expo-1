import { router, useLocalSearchParams } from 'expo-router';
import * as WebBrowser from 'expo-web-browser';
import { useEffect, useState } from 'react';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, Spacing } from '@/constants/theme';
import { getAuthErrorMessage } from '@/features/auth/api';
import { useAppConfig } from '@/features/app-config/AppConfigGate';
import { startAdUpgrade } from '@/features/payments/api';
import { useColorScheme } from '@/hooks/use-color-scheme';

export default function AdUpgradeScreen() {
  const { shortLink: rawShortLink } = useLocalSearchParams<{ shortLink: string | string[] }>();
  const shortLink = Array.isArray(rawShortLink) ? rawShortLink[0] : rawShortLink;
  const { config, requestFeature } = useAppConfig();
  const paymentEnabled = config.features.payment;
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const [errorMessage, setErrorMessage] = useState('');
  const [isStarting, setIsStarting] = useState(false);

  useEffect(() => {
    if (!paymentEnabled) {
      requestFeature('payment');
      router.replace('/(tabs)');
    }
  }, [paymentEnabled, requestFeature]);

  const handlePayment = async () => {
    if (!requestFeature('payment')) return;
    if (!shortLink || isStarting) return;
    setIsStarting(true);
    setErrorMessage('');
    try {
      const payment = await startAdUpgrade(shortLink);
      await WebBrowser.openBrowserAsync(payment.paymentUrl);
    } catch (error) {
      setErrorMessage(getAuthErrorMessage(error, strings.tabs.paymentStartError));
    } finally {
      setIsStarting(false);
    }
  };

  if (!paymentEnabled) return null;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <ScrollView contentContainerStyle={styles.content}>
        <Pressable
          accessibilityRole="button"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}>
          <Text style={{ color: colors.primary }}>{strings.common.back}</Text>
        </Pressable>
        <Text style={[styles.title, { color: colors.text }]}>{strings.tabs.adUpgradeTitle}</Text>
        <Text style={[styles.description, { color: colors.textSecondary }]}>
          {strings.tabs.adUpgradeDescription}
        </Text>
        <View style={[styles.priceCard, { backgroundColor: colors.backgroundElement }]}>
          <Text style={[styles.price, { color: colors.primary }]}>{strings.tabs.featuredPrice}</Text>
          <Benefit label={strings.tabs.featuredBenefitPhotos} color={colors.text} />
          <Benefit label={strings.tabs.featuredBenefitVideo} color={colors.text} />
          <Benefit label={strings.tabs.featuredBenefitEdits} color={colors.text} />
          <Benefit label={strings.tabs.featuredBenefitTags} color={colors.text} />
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
          accessibilityState={{ disabled: isStarting || !shortLink }}
          disabled={isStarting || !shortLink}
          onPress={() => void handlePayment()}
          style={({ pressed }) => [
            styles.payButton,
            { backgroundColor: colors.primary },
            pressed && !isStarting ? styles.pressed : null,
            isStarting || !shortLink ? styles.disabled : null,
          ]}>
          {isStarting ? <ActivityIndicator color={colors.onPrimary} /> : null}
          <Text style={[styles.payButtonText, { color: colors.onPrimary }]}>
            {isStarting ? strings.tabs.paymentStarting : strings.tabs.paymentStart}
          </Text>
        </Pressable>
      </View>
    </SafeAreaView>
  );
}

function Benefit({ color, label }: { color: string; label: string }) {
  return (
    <View style={styles.benefit}>
      <Text style={[styles.check, { color }]}>✓</Text>
      <Text style={[styles.benefitLabel, { color }]}>{label}</Text>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  content: { flexGrow: 1, gap: Spacing.three, padding: Spacing.four },
  backButton: { alignSelf: 'flex-start', padding: Spacing.two },
  title: { fontSize: 18, fontWeight: '700', textAlign: 'right' },
  description: { fontSize: 14, lineHeight: 24, textAlign: 'right' },
  priceCard: { borderRadius: 14, gap: Spacing.three, padding: Spacing.four },
  price: { fontSize: 22, fontWeight: '700', textAlign: 'center' },
  benefit: { alignItems: 'center', flexDirection: 'row-reverse', gap: Spacing.two },
  check: { fontSize: 16, fontWeight: '700' },
  benefitLabel: { flex: 1, fontSize: 14, textAlign: 'right' },
  error: { fontSize: 14, lineHeight: 22, textAlign: 'right' },
  footer: {
    borderTopColor: Colors.light.border,
    borderTopWidth: StyleSheet.hairlineWidth,
    paddingBottom: 8,
    paddingHorizontal: Spacing.four,
    paddingTop: Spacing.two,
  },
  payButton: {
    alignItems: 'center',
    borderRadius: 12,
    flexDirection: 'row',
    gap: Spacing.two,
    justifyContent: 'center',
    minHeight: 52,
  },
  payButtonText: { fontSize: 15, fontWeight: '600' },
  disabled: { opacity: 0.6 },
  pressed: { opacity: 0.75 },
});
