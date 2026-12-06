import { useInfiniteQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, FontFamilies, Spacing } from '@/constants/theme';
import type { Payment } from '@/features/payments/api';
import { getMyPayments } from '@/features/payments/api';
import { getAuthErrorMessage } from '@/features/auth/api';
import { useColorScheme } from '@/hooks/use-color-scheme';

export default function MyPaymentsScreen() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const paymentsQuery = useInfiniteQuery({
    queryKey: ['payments', 'mine'],
    queryFn: ({ pageParam }) => getMyPayments(pageParam, 20),
    initialPageParam: 1,
    getNextPageParam: (lastPage) =>
      lastPage.hasNextPage ? lastPage.page + 1 : undefined,
    retry: false,
  });
  const payments = paymentsQuery.data?.pages.flatMap((page) => page.items) ?? [];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        contentContainerStyle={styles.listContent}
        data={payments}
        keyExtractor={(item) => String(item.id)}
        onEndReached={() => {
          if (paymentsQuery.hasNextPage && !paymentsQuery.isFetchingNextPage) {
            void paymentsQuery.fetchNextPage();
          }
        }}
        onEndReachedThreshold={0.4}
        onRefresh={() => void paymentsQuery.refetch()}
        refreshing={paymentsQuery.isRefetching && !paymentsQuery.isFetchingNextPage}
        renderItem={({ item }) => <PaymentRow payment={item} colors={colors} />}
        ItemSeparatorComponent={() => <View style={styles.separator} />}
        ListHeaderComponent={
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
            <Text style={[styles.title, { color: colors.text }]}>{strings.tabs.paymentsTitle}</Text>
          </View>
        }
        ListEmptyComponent={
          paymentsQuery.isPending ? (
            <View style={styles.message}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : paymentsQuery.isError ? (
            <View style={styles.message}>
              <Text accessibilityRole="alert" style={[styles.messageText, { color: colors.error }]}>
                {getAuthErrorMessage(paymentsQuery.error, strings.tabs.paymentsLoadingError)}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void paymentsQuery.refetch()}
                style={({ pressed }) => pressed ? styles.pressed : null}>
                <Text style={{ color: colors.primary }}>{strings.common.retry}</Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.message}>
              <Text style={[styles.messageText, { color: colors.textSecondary }]}>
                {strings.tabs.paymentsEmpty}
              </Text>
            </View>
          )
        }
        ListFooterComponent={
          paymentsQuery.isFetchingNextPage ? (
            <View style={styles.footer}>
              <ActivityIndicator color={colors.primary} />
            </View>
          ) : undefined
        }
      />
    </SafeAreaView>
  );
}

function PaymentRow({
  colors,
  payment,
}: {
  colors: (typeof Colors)[keyof typeof Colors];
  payment: Payment;
}) {
  const status =
    payment.status === 'paid'
      ? strings.tabs.paymentStatusPaid
      : payment.status === 'failed'
        ? strings.tabs.paymentStatusFailed
        : strings.tabs.paymentStatusPending;
  const statusColor =
    payment.status === 'paid'
      ? colors.success
      : payment.status === 'failed'
        ? colors.error
        : colors.textSecondary;

  return (
    <Pressable
      accessibilityRole="button"
      onPress={() =>
        router.push({
          pathname: '/payments/[paymentId]',
          params: { paymentId: String(payment.id) },
        })
      }
      style={({ pressed }) => [styles.row, pressed ? styles.pressed : null]}>
      <View style={styles.rowDetails}>
        <Text style={[styles.adTitle, { color: colors.text }]}>
          {payment.ad?.title ?? strings.tabs.adManagementTitle}
        </Text>
        <Text style={[styles.amount, { color: colors.textSecondary }]}>
          {strings.tabs.paymentAmount(payment.amountToman)}
        </Text>
        <Text style={[styles.date, { color: colors.textSecondary }]}>
          {new Date(payment.createdAt).toLocaleString('fa-IR')}
        </Text>
      </View>
      <Text
        style={[
          styles.status,
          payment.status === 'paid' || payment.status === 'failed' ? styles.finalStatus : null,
          { color: statusColor },
        ]}>
        {status}
      </Text>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: { flexGrow: 1, paddingHorizontal: Spacing.four },
  header: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    minHeight: 56,
  },
  backButton: { alignItems: 'center', height: 44, justifyContent: 'center', width: 40 },
  title: { fontSize: 16, fontWeight: '500', textAlign: 'right' },
  row: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    justifyContent: 'space-between',
    minHeight: 82,
    paddingVertical: Spacing.two,
  },
  rowDetails: { flex: 1, gap: Spacing.one },
  adTitle: { fontSize: 14, fontWeight: '500', textAlign: 'right' },
  amount: { fontSize: 13, textAlign: 'right' },
  date: { fontSize: 11, textAlign: 'right' },
  status: { fontSize: 12, fontWeight: '600', marginStart: Spacing.two },
  finalStatus: { fontFamily: FontFamilies.light, fontSize: 14, fontWeight: '400' },
  separator: { backgroundColor: Colors.light.border, height: StyleSheet.hairlineWidth },
  message: { alignItems: 'center', flex: 1, gap: Spacing.two, justifyContent: 'center', padding: Spacing.four },
  messageText: { fontSize: 14, lineHeight: 24, textAlign: 'center' },
  footer: { alignItems: 'center', padding: Spacing.three },
  pressed: { opacity: 0.7 },
});
