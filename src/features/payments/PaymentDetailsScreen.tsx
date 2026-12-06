import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, Pressable, ScrollView, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, Spacing } from '@/constants/theme';
import { getAuthErrorMessage } from '@/features/auth/api';
import { useColorScheme } from '@/hooks/use-color-scheme';

import { getPayment } from './api';

export function PaymentDetailsScreen({ paymentId }: { paymentId: number | null }) {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const paymentQuery = useQuery({
    queryKey: ['payment', paymentId],
    queryFn: () => {
      if (paymentId === null) throw new Error(strings.auth.invalidResponse);
      return getPayment(paymentId);
    },
    enabled: paymentId !== null,
    retry: false,
  });

  const statusLabel =
    paymentQuery.data?.status === 'paid'
      ? strings.tabs.paymentStatusPaid
      : paymentQuery.data?.status === 'failed'
        ? strings.tabs.paymentStatusFailed
        : strings.tabs.paymentStatusPending;
  const adShortLink = paymentQuery.data?.ad?.shortLink;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <View style={[styles.header, { borderBottomColor: colors.border }]}>
        <Pressable
          accessibilityLabel={strings.common.back}
          accessibilityRole="button"
          onPress={() => router.back()}
          style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}>
          <SymbolView
            name={{ ios: 'chevron.right', android: 'arrow_forward', web: 'arrow_forward' }}
            size={22}
            tintColor={colors.icon}
          />
        </Pressable>
        <Text style={[styles.headerTitle, { color: colors.text }]}>
          {strings.tabs.paymentDetailTitle}
        </Text>
      </View>
      <ScrollView contentContainerStyle={styles.content}>
        <Text style={[styles.description, { color: colors.textSecondary }]}>
          {strings.tabs.paymentVerifyDescription}
        </Text>
        {paymentId === null ? (
          <Text accessibilityRole="alert" style={[styles.message, { color: colors.error }]}>
            {strings.tabs.paymentVerifyError}
          </Text>
        ) : paymentQuery.isPending ? (
          <ActivityIndicator color={colors.primary} />
        ) : paymentQuery.isError ? (
          <View style={styles.messageGroup}>
            <Text accessibilityRole="alert" style={[styles.message, { color: colors.error }]}>
              {getAuthErrorMessage(paymentQuery.error, strings.tabs.paymentVerifyError)}
            </Text>
            <Pressable
              accessibilityRole="button"
              onPress={() => void paymentQuery.refetch()}
              style={({ pressed }) => [styles.textButton, pressed ? styles.pressed : null]}>
              <Text style={{ color: colors.primary }}>{strings.common.retry}</Text>
            </Pressable>
          </View>
        ) : (
          <View style={[styles.paymentCard, { backgroundColor: colors.backgroundElement }]}>
            <Text style={[styles.paymentStatus, { color: paymentQuery.data.status === 'paid' ? colors.success : paymentQuery.data.status === 'failed' ? colors.error : colors.textSecondary }]}>
              {statusLabel}
            </Text>
            {paymentQuery.data.ad ? (
              <Text style={[styles.value, { color: colors.text }]}>
                {paymentQuery.data.ad.title}
              </Text>
            ) : null}
            <DetailRow
              label={strings.tabs.paymentIdLabel}
              value={new Intl.NumberFormat('fa-IR').format(paymentQuery.data.id)}
              colors={colors}
            />
            <DetailRow
              label={strings.tabs.paymentAmountLabel}
              value={strings.tabs.paymentAmount(paymentQuery.data.amountToman)}
              colors={colors}
            />
            <DetailRow
              label={strings.tabs.paymentReferenceLabel}
              value={paymentQuery.data.referenceId ?? '—'}
              colors={colors}
            />
            {paymentQuery.data.paidAt ? (
              <Text style={[styles.date, { color: colors.textSecondary }]}>
                {new Date(paymentQuery.data.paidAt).toLocaleString('fa-IR')}
              </Text>
            ) : null}
          </View>
        )}
        {adShortLink ? (
          <ActionButton
            colors={colors}
            label={strings.tabs.showAd}
            onPress={() =>
              router.push({
                pathname: '/my-ads/[shortLink]',
                params: { shortLink: adShortLink },
              })
            }
          />
        ) : null}
        <ActionButton
          colors={colors}
          label={strings.tabs.myPaymentsMenu}
          onPress={() => router.replace('/payments')}
        />
      </ScrollView>
    </SafeAreaView>
  );
}

function DetailRow({
  colors,
  label,
  value,
}: {
  colors: (typeof Colors)[keyof typeof Colors];
  label: string;
  value: string;
}) {
  return (
    <View style={styles.detailRow}>
      <Text style={[styles.detailLabel, { color: colors.textSecondary }]}>{label}</Text>
      {value ? <Text style={[styles.detailValue, { color: colors.text }]}>{value}</Text> : null}
    </View>
  );
}

function ActionButton({
  colors,
  label,
  onPress,
}: {
  colors: (typeof Colors)[keyof typeof Colors];
  label: string;
  onPress: () => void;
}) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.actionButton,
        { borderColor: colors.backgroundSelected },
        pressed ? styles.pressed : null,
      ]}>
      <Text style={{ color: colors.primary }}>{label}</Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    minHeight: 56,
    paddingHorizontal: Spacing.four,
  },
  backButton: { alignItems: 'center', height: 44, justifyContent: 'center', width: 40 },
  headerTitle: { fontSize: 16, fontWeight: '500', textAlign: 'right' },
  content: { flexGrow: 1, gap: Spacing.three, padding: Spacing.four },
  description: { fontSize: 14, lineHeight: 24, textAlign: 'right' },
  message: { fontSize: 14, lineHeight: 24, textAlign: 'center' },
  messageGroup: { alignItems: 'center', gap: Spacing.two },
  textButton: { padding: Spacing.two },
  paymentCard: { borderRadius: 14, gap: Spacing.three, padding: Spacing.three },
  paymentStatus: { fontSize: 16, fontWeight: '700', textAlign: 'right' },
  value: { fontSize: 15, fontWeight: '500', textAlign: 'right' },
  detailRow: { alignItems: 'center', flexDirection: 'row-reverse', justifyContent: 'space-between' },
  detailLabel: { fontSize: 13, textAlign: 'right' },
  detailValue: { fontSize: 13, textAlign: 'left' },
  date: { fontSize: 12, textAlign: 'right' },
  actionButton: {
    alignItems: 'center',
    borderRadius: 10,
    borderWidth: 1,
    justifyContent: 'center',
    minHeight: 48,
  },
  pressed: { opacity: 0.7 },
});
