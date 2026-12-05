import { useQuery } from '@tanstack/react-query';
import { router } from 'expo-router';
import { ActivityIndicator, FlatList, Pressable, StyleSheet, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { SymbolView } from 'expo-symbols';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, Spacing } from '@/constants/theme';
import { AdCard } from '@/features/ads/AdCard';
import { getAdDetails, getBookmarkedAds, type Ad } from '@/features/ads/api';
import { getAuthErrorMessage } from '@/features/auth/api';
import { useColorScheme } from '@/hooks/use-color-scheme';
import { useAuthStore } from '@/store/authStore';

const page = 1;
const limit = 10;

export default function BookmarksScreen() {
  const authStatus = useAuthStore((state) => state.status);
  const scheme = useColorScheme();
  const colors = Colors[scheme === 'dark' ? 'dark' : 'light'];
  const bookmarksQuery = useQuery({
    queryKey: ['ad-bookmarks', page, limit],
    queryFn: () => getBookmarkedAds(page, limit),
    enabled: authStatus === 'authenticated',
    retry: false,
  });

  const renderAd = ({ item }: { item: Ad }) => (
    <BookmarkedAdCard
      ad={item}
      colors={colors}
      onPress={() =>
        router.push({ pathname: '/ad/[shortLink]', params: { shortLink: item.shortLink } })
      }
    />
  );

  const renderMessage = () => {
    if (authStatus === 'loading') {
      return (
        <View style={styles.message}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      );
    }

    if (authStatus !== 'authenticated') {
      return (
        <View style={styles.message}>
          <Text style={[styles.description, { color: colors.textSecondary }]}>
            {strings.tabs.adBookmarksLoginRequired}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => router.push({ pathname: '/(auth)/login', params: { returnTo: 'bookmarks' } })}
            style={({ pressed }) => pressed && styles.pressed}>
            <Text style={[styles.actionText, { color: colors.primary }]}>
              {strings.tabs.adBookmarksLoginAction}
            </Text>
          </Pressable>
        </View>
      );
    }

    if (bookmarksQuery.isPending) {
      return (
        <View style={styles.message}>
          <ActivityIndicator color={colors.textSecondary} />
        </View>
      );
    }

    if (bookmarksQuery.isError) {
      return (
        <View style={styles.message}>
          <Text style={[styles.description, { color: colors.textSecondary }]}>
            {getAuthErrorMessage(bookmarksQuery.error, strings.tabs.adBookmarksLoadingError)}
          </Text>
          <Pressable
            accessibilityRole="button"
            onPress={() => void bookmarksQuery.refetch()}
            style={({ pressed }) => pressed && styles.pressed}>
            <Text style={[styles.actionText, { color: colors.primary }]}>{strings.common.retry}</Text>
          </Pressable>
        </View>
      );
    }

    if (!bookmarksQuery.data?.length) {
      return (
        <View style={styles.message}>
          <Text style={[styles.description, { color: colors.textSecondary }]}>
            {strings.tabs.adBookmarksEmpty}
          </Text>
        </View>
      );
    }

    return null;
  };

  const isEmpty = authStatus !== 'authenticated' || !bookmarksQuery.data?.length || bookmarksQuery.isError;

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
        <Text style={[styles.title, { color: colors.text }]}>{strings.tabs.adBookmarksTitle}</Text>
      </View>
      <FlatList
        contentContainerStyle={[styles.listContent, isEmpty ? styles.emptyList : null]}
        data={bookmarksQuery.data ?? []}
        keyExtractor={(item) => String(item.id)}
        onRefresh={() => void bookmarksQuery.refetch()}
        refreshing={bookmarksQuery.isRefetching}
        renderItem={renderAd}
        ListEmptyComponent={renderMessage}
      />
    </SafeAreaView>
  );
}

function BookmarkedAdCard({
  ad,
  colors,
  onPress,
}: {
  ad: Ad;
  colors: (typeof Colors)[keyof typeof Colors];
  onPress: () => void;
}) {
  const imageQuery = useQuery({
    queryKey: ['ad-bookmark-image', ad.shortLink],
    queryFn: () => getAdDetails(ad.shortLink, false),
    enabled: Boolean(ad.mainImage?.id && !ad.mainImage.url),
    retry: false,
    staleTime: 60_000,
  });
  const mainImageId = ad.mainImage?.id;
  const imageUrl =
    mainImageId == null
      ? undefined
      : imageQuery.data?.mainImage?.id === mainImageId
        ? imageQuery.data.mainImage.url
        : imageQuery.data?.files?.find((file) => file.id === mainImageId)?.url;
  const adWithImage =
    ad.mainImage && imageUrl
      ? { ...ad, mainImage: { ...ad.mainImage, url: imageUrl } }
      : ad;

  return <AdCard ad={adWithImage} colors={colors} onPress={onPress} />;
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  header: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row-reverse',
    gap: Spacing.two,
    minHeight: 56,
    paddingHorizontal: Spacing.three,
  },
  backButton: { alignItems: 'center', height: 44, justifyContent: 'center', width: 40 },
  title: { fontSize: 16, fontWeight: '500', textAlign: 'right' },
  listContent: { flexGrow: 1, paddingHorizontal: Spacing.three, paddingBottom: Spacing.three },
  emptyList: { justifyContent: 'center' },
  message: { alignItems: 'center', flex: 1, gap: Spacing.three, justifyContent: 'center', padding: Spacing.four },
  description: { fontSize: 14, lineHeight: 26, textAlign: 'center' },
  actionText: { fontSize: 14, fontWeight: '600', textAlign: 'center' },
  pressed: { opacity: 0.7 },
});
