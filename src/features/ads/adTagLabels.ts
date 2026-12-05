import { strings } from '@/constants/strings';
import type { Ad } from '@/features/ads/api';

export const adTagLabels: Record<NonNullable<Ad['tags']>[number], string> = {
  URGENT: strings.tabs.featuredTagUrgent,
  DISCOUNTED: strings.tabs.featuredTagDiscounted,
  HAS_VIDEO: strings.tabs.featuredTagHasVideo,
  NEGOTIABLE: strings.tabs.featuredTagNegotiable,
};
