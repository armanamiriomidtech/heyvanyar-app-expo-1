import { useQuery } from '@tanstack/react-query';
import { Image } from 'expo-image';
import { router } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, FontFamilies, Spacing } from '@/constants/theme';
import { getMyAds, type MyAd } from '@/features/ads/api';
import { adTagLabels } from '@/features/ads/adTagLabels';
import { getAdPriceLabel } from '@/features/ads/priceLabel';
import { formatPersianRelativeTime } from '@/features/ads/relativeTime';
import { getAdStatusDisplay } from '@/features/ads/status';
import { getAuthErrorMessage } from '@/features/auth/api';
import { useColorScheme } from '@/hooks/use-color-scheme';

export default function MyAdsScreen() {
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const adsQuery = useQuery({
    queryKey: ['my-ads', 1],
    queryFn: () => getMyAds(1),
    retry: false,
  });
  const ads = adsQuery.data ?? [];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: colors.background }]}>
      <FlatList
        contentContainerStyle={styles.listContent}
        data={ads}
        keyExtractor={(item) => String(item.id)}
        onRefresh={() => void adsQuery.refetch()}
        refreshing={adsQuery.isRefetching}
        renderItem={({ item }) => <MyAdRow ad={item} colors={colors} />}
        ListEmptyComponent={
          adsQuery.isPending ? (
            <View style={styles.message}>
              <ActivityIndicator color={colors.textSecondary} />
            </View>
          ) : adsQuery.isError ? (
            <View style={styles.message}>
              <Text style={[styles.messageText, { color: colors.textSecondary }]}>
                {getAuthErrorMessage(adsQuery.error, strings.tabs.myAdsLoadingError)}
              </Text>
              <Pressable
                accessibilityRole="button"
                onPress={() => void adsQuery.refetch()}
                style={({ pressed }) => pressed && styles.pressed}>
                <Text style={[styles.retryText, { color: colors.primary }]}>
                  {strings.common.retry}
                </Text>
              </Pressable>
            </View>
          ) : (
            <View style={styles.message}>
              <Text style={[styles.messageText, { color: colors.textSecondary }]}>
                {strings.tabs.myAdsEmpty}
              </Text>
            </View>
          )
        }
        ListHeaderComponent={
          <View style={[styles.header, { borderBottomColor: colors.border }]}>
            <Pressable
              accessibilityLabel={strings.common.back}
              accessibilityRole="button"
              onPress={() => router.push('/(tabs)/profile')}
              style={({ pressed }) => [styles.backButton, pressed ? styles.pressed : null]}>
              <SymbolView
                name={{ ios: 'chevron.right', android: 'arrow_forward', web: 'arrow_forward' }}
                size={22}
                tintColor={colors.icon}
              />
            </Pressable>
            <Text style={[styles.title, { color: colors.text }]}>{strings.tabs.myAdsMenu}</Text>
          </View>
        }
        ItemSeparatorComponent={() => <View style={styles.separator} />}
      />
    </SafeAreaView>
  );
}

function MyAdRow({
  ad,
  colors,
}: {
  ad: MyAd;
  colors: (typeof Colors)[keyof typeof Colors];
}) {
  const priceLabel = getAdPriceLabel(ad.price, ad.priceType);
  const isFeatured = ad.isPremium === true || ad.isPremiumRequested === true;
  const localizedTags = ad.tags?.map((tag) => adTagLabels[tag]) ?? [];
  const status = getAdStatusDisplay(ad.status);
  const relativeTime = ad.publishAt
    ? formatPersianRelativeTime(ad.publishAt).replace(/ قبل$/, ' پیش')
    : '';
  const location = ad.location
    ? [ad.location.parentLocation?.title, ad.location.title].filter(Boolean).join('/')
    : '';
  const publishDetails = [relativeTime, location].filter(Boolean).join(' در ');

  return (
    <Pressable
      accessibilityLabel={`${ad.title}, ${priceLabel}`}
      accessibilityRole="button"
      onPress={() =>
        router.push({
          pathname: '/my-ads/[shortLink]',
          params: { shortLink: ad.shortLink },
        })
      }
      style={({ pressed }) => [styles.adRow, pressed ? styles.pressed : null]}>
      <View style={styles.imageContainer}>
        {ad.mainImage?.url ? (
          <Image
            accessibilityLabel={ad.title}
            contentFit="cover"
            source={{ uri: ad.mainImage.url }}
            style={styles.image}
          />
        ) : (
          <View style={[styles.image, styles.imagePlaceholder, { backgroundColor: colors.backgroundElement }]}>
            <Text style={[styles.placeholderText, { color: colors.textSecondary }]}>
              {strings.tabs.adImageUnavailable}
            </Text>
          </View>
        )}
        {ad.activeChat === true ? (
          <View
            style={[
              styles.contactIcon,
              ad.showMobile === true ? styles.chatBesidePhone : styles.phoneIcon,
            ]}>
            <SymbolView
              name={{ ios: 'bubble.left.fill', android: 'chat', web: 'chat' }}
              size={12}
              tintColor="#FFFFFF"
            />
          </View>
        ) : null}
        {ad.showMobile === true ? (
          <View style={[styles.contactIcon, styles.phoneIcon]}>
            <SymbolView
              name={{ ios: 'phone.fill', android: 'call', web: 'call' }}
              size={12}
              tintColor="#FFFFFF"
            />
          </View>
        ) : null}
      </View>
      <View style={styles.adDetails}>
        <Text
          accessibilityLabel={
            isFeatured ? `${ad.title} (${strings.tabs.featuredAdMenu})` : ad.title
          }
          numberOfLines={2}
          style={[styles.adTitle, { color: colors.text }]}>
          {ad.title}
          {isFeatured ? (
            <Text style={[styles.featuredLabel, { color: colors.primary }]}>
              {' '}({strings.tabs.featuredAdMenu})
            </Text>
          ) : null}
        </Text>
        <Text style={[styles.price, { color: colors.textSecondary }]}>{priceLabel}</Text>
        {status ? (
          <Text style={[styles.adStatus, { color: status.color, fontWeight: '500' }]}>
            {status.label}
          </Text>
        ) : null}
        {publishDetails ? (
          <Text numberOfLines={1} style={[styles.publishDetails, { color: colors.textSecondary }]}>
            {publishDetails}
          </Text>
        ) : null}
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
      </View>
      <SymbolView
        name={{ ios: 'chevron.left', android: 'chevron_left', web: 'chevron_left' }}
        size={18}
        tintColor={colors.textSecondary}
      />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  listContent: { flexGrow: 1, paddingHorizontal: Spacing.four, paddingBottom: Spacing.four },
  header: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row-reverse',
    minHeight: 56,
    gap: Spacing.two,
    marginHorizontal: -Spacing.four,
    paddingHorizontal: Spacing.four,
  },
  title: { fontSize: 16, fontWeight: '500', textAlign: 'right' },
  backButton: { alignItems: 'center', height: 44, justifyContent: 'center', },
  message: { alignItems: 'center', flex: 1, gap: Spacing.two, justifyContent: 'center', padding: Spacing.four },
  messageText: { fontSize: 15, lineHeight: 24, textAlign: 'center' },
  retryText: { fontSize: 15, fontWeight: '600', textAlign: 'center' },
  adRow: {
    alignItems: 'center',
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    minHeight: 120,
    paddingVertical: Spacing.two,
  },
  imageContainer: { height: 96, position: 'relative', width: 96 },
  image: { borderRadius: 10, height: 96, width: 96 },
  contactIcon: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.6)',
    borderRadius: 5,
    bottom: 4,
    position: 'absolute',
    height: 18,
    justifyContent: 'center',
    width: 18,
  },
  chatBesidePhone: { right: 26 },
  phoneIcon: { right: 4 },
  imagePlaceholder: { alignItems: 'center', justifyContent: 'center', padding: Spacing.two },
  placeholderText: { fontSize: 12, textAlign: 'center' },
  adDetails: { alignItems: 'flex-end', flex: 1, gap: Spacing.one },
  adTitle: { fontFamily: FontFamilies.light, fontSize: 14, fontWeight: '600', textAlign: 'right' },
  featuredLabel: { fontFamily: FontFamilies.light, fontSize: 10, fontWeight: '400' },
  price: { fontFamily: FontFamilies.light, fontSize: 12, fontWeight: '500', textAlign: 'right' },
  adStatus: { fontFamily: FontFamilies.light, fontSize: 12, fontWeight: '500', textAlign: 'right' },
  adTags: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 2, marginTop: 6 },
  adTag: {
    borderRadius: 4,
    fontFamily: FontFamilies.light,
    fontSize: 11,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  publishDetails: { fontFamily: FontFamilies.light, fontSize: 11, textAlign: 'right' },
  separator: { backgroundColor: Colors.light.border, height: StyleSheet.hairlineWidth },
  pressed: { opacity: 0.7 },
});
