import { Image } from 'expo-image';
import { SymbolView } from 'expo-symbols';
import { Pressable, StyleSheet, View } from 'react-native';
import Svg, { Path } from 'react-native-svg';

import { AppText as Text } from '@/components/app-text';
import { strings } from '@/constants/strings';
import { Colors, FontFamilies, Spacing } from '@/constants/theme';
import { adTagLabels } from '@/features/ads/adTagLabels';
import { getAdPriceLabel } from '@/features/ads/priceLabel';
import { formatPersianRelativeTime } from '@/features/ads/relativeTime';
import type { Ad } from '@/features/ads/api';

export function AdCard({
  ad,
  colors,
  onPress,
  showContactOptions = false,
  showTags = false,
}: {
  ad: Ad;
  colors: (typeof Colors)[keyof typeof Colors];
  onPress: () => void;
  showContactOptions?: boolean;
  showTags?: boolean;
}) {
  const priceLabel = getAdPriceLabel(ad.price, ad.priceType);
  const localizedTags = showTags ? ad.tags?.map((tag) => adTagLabels[tag]) ?? [] : [];
  const isFeatured = ad.isPremium === true || ad.isPremiumRequested === true;
  const relativeTime = ad.publishAt
    ? formatPersianRelativeTime(ad.publishAt).replace(/ قبل$/, ' پیش')
    : '';
  const locationLabel = ad.location
    ? [ad.location.parentLocation?.title, ad.location.title].filter(Boolean).join(' / ')
    : '';

  return (
    <Pressable
      accessibilityLabel={`${ad.title}, ${priceLabel}${isFeatured ? `, ${strings.tabs.featuredAdMenu}` : ''}`}
      accessibilityRole="button"
      onPress={onPress}
      style={({ pressed }) => [
        styles.adCard,
        { backgroundColor: colors.background, borderBottomColor: colors.backgroundElement },
        pressed ? styles.pressed : null,
      ]}>
      <View style={styles.mediaWithActions}>
        <View style={styles.photoContainer}>
          {ad.mainImage?.url ? (
            <Image
              accessibilityLabel={ad.title}
              contentFit="cover"
              source={{ uri: ad.mainImage.url }}
              style={styles.image}
            />
          ) : (
            <View
              style={[
                styles.image,
                styles.imagePlaceholder,
                { backgroundColor: colors.backgroundElement },
              ]}>
              <Text style={[styles.imagePlaceholderText, { color: colors.textSecondary }]}>
                {strings.tabs.adImageUnavailable}
              </Text>
            </View>
          )}
          {isFeatured ? (
            <View style={styles.featuredBadge}>
              <Text style={styles.featuredBadgeText}>{strings.tabs.featuredAdStepBadge}</Text>
              <StepsUpIcon />
            </View>
          ) : null}
        </View>
        {showContactOptions && (ad.showMobile === true || ad.activeChat === true) ? (
          <View style={styles.contactOptions}>
            {ad.activeChat === true ? (
              <View style={styles.contactOptionIcon}>
                <SymbolView
                  name={{ ios: 'bubble.left.fill', android: 'chat', web: 'chat' }}
                  size={12}
                  tintColor={colors.textSecondary}
                />
              </View>
            ) : null}
            {ad.showMobile === true ? (
              <View style={styles.contactOptionIcon}>
                <SymbolView
                  name={{ ios: 'phone.fill', android: 'call', web: 'call' }}
                  size={12}
                  tintColor={colors.textSecondary}
                />
              </View>
            ) : null}
          </View>
        ) : null}
      </View>
      <View style={styles.adDetails}>
        <Text numberOfLines={2} style={[styles.adTitle, { color: colors.text }]}>
          {ad.title}
        </Text>
        {ad.category ? (
          <Text numberOfLines={1} style={[styles.category, { color: colors.textSecondary }]}>
            {ad.category.parent?.title
              ? `${ad.category.parent.title}/${ad.category.title}`
              : ad.category.title}
          </Text>
        ) : null}
        <Text style={[styles.price, { color: colors.textSecondary }]}>{priceLabel}</Text>
        {isFeatured || relativeTime || locationLabel ? (
          <Text numberOfLines={1} style={[styles.publishDetails, { color: colors.textSecondary }]}>
            {isFeatured ? (
              <>
                <Text style={{ color: colors.primary }}>
                  {strings.tabs.featuredAdStepPublished}
                </Text>
                {locationLabel ? ` در ${locationLabel}` : ''}
              </>
            ) : (
              <>
                {relativeTime}
                {locationLabel ? `${relativeTime ? ' در ' : 'در '}${locationLabel}` : ''}
              </>
            )}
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
    </Pressable>
  );
}

function StepsUpIcon() {
  return (
    <Svg height={12} viewBox="0 0 24 24" width={12}>
      {/* Boxicons "steps-up" icon, CC BY 4.0: https://boxicons.com/icons/steps-up */}
      <Path
        d="m15,3v5h-6c-.55,0-1,.45-1,1v6H3c-.55,0-1,.45-1,1v6h2v-5h5c.55,0,1-.45,1-1v-6h6c.55,0,1-.45,1-1v-5h5v-2h-6c-.55,0-1,.45-1,1Z"
        fill="#FFFFFF"
      />
    </Svg>
  );
}

const styles = StyleSheet.create({
  adCard: {
    alignItems: 'center',
    borderBottomWidth: StyleSheet.hairlineWidth,
    flexDirection: 'row',
    gap: Spacing.three,
    minHeight: 124,
    paddingVertical: Spacing.three,
  },
  mediaWithActions: {
    alignItems: 'flex-end',
    flexDirection: 'row',
    gap: Spacing.one,
  },
  photoContainer: { height: 100, position: 'relative', width: 112 },
  image: { borderRadius: 10, height: 100, width: 112 },
  featuredBadge: {
    alignItems: 'center',
    backgroundColor: 'rgba(0, 0, 0, 0.7)',
    borderRadius: 4,
    flexDirection: 'row',
    gap: 2,
    height: 20,
    justifyContent: 'space-between',
    paddingHorizontal: 5,
    position: 'absolute',
    right: Spacing.one,
    top: Spacing.one,
  },
  featuredBadgeText: {
    color: '#FFFFFF',
    fontFamily: FontFamilies.light,
    fontSize: 10,
    fontWeight: '100',
  },
  contactOptions: { flexDirection: 'column', gap: Spacing.one, justifyContent: 'flex-end' },
  contactOptionIcon: {
    alignItems: 'center',
    height: 18,
    justifyContent: 'center',
    width: 18,
  },
  imagePlaceholder: { alignItems: 'center', justifyContent: 'center', padding: Spacing.two },
  imagePlaceholderText: { fontSize: 12, textAlign: 'center' },
  adDetails: { alignItems: 'flex-end', flex: 1, gap: Spacing.two },
  category: { fontFamily: FontFamilies.medium, fontSize: 10, textAlign: 'right' },
  adTitle: { fontSize: 14, fontWeight: '500', textAlign: 'right' },
  price: {
    fontFamily: FontFamilies.medium,
    fontSize: 10,
    fontWeight: '100',
    textAlign: 'right',
  },
  publishDetails: {
    fontFamily: FontFamilies.medium,
    fontSize: 10,
    textAlign: 'right',
  },
  adTags: { flexDirection: 'row-reverse', flexWrap: 'wrap', gap: 2 },
  adTag: {
    borderRadius: 4,
    fontFamily: FontFamilies.medium,
    fontSize: 10,
    overflow: 'hidden',
    paddingHorizontal: 6,
    paddingVertical: 2,
  },
  pressed: { opacity: 0.7 },
});
