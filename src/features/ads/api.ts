import { z } from 'zod';

import { strings } from '@/constants/strings';
import { http } from '@/services/http';

export const adTagValues = ['URGENT', 'DISCOUNTED', 'HAS_VIDEO', 'NEGOTIABLE'] as const;

// const adSchema = z
//   .object({
//     id: z.number().int(),
//     shortLink: z.string().min(1),
//     title: z.string(),
//     price: z.string().regex(/^\d+(?:\.\d+)?$/),
//     mainImage: z
//       .object({ url: z.string().url() })
//       .passthrough()
//       .nullable()
//       .optional(),
//     category: z
//       .object({ title: z.string() })
//       .passthrough()
//       .nullable()
//       .optional(),
//   })
//   .passthrough();

const adSchema = z
  .object({
    id: z.number().int(),
    shortLink: z.string().min(1),
    title: z.string(),
    price: z.string().regex(/^\d+(?:\.\d+)?$/),
    priceType: z.enum(['free', 'contract', '']).nullable().optional(),
    isPremium: z.boolean().nullable().optional(),
    isPremiumRequested: z.boolean().nullable().optional(),
    publishAt: z.string().nullable().optional(),
    location: z
      .object({
        title: z.string().optional(),
        parentLocation: z
          .object({ title: z.string() })
          .passthrough()
          .nullable()
          .optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    tags: z.array(z.enum(adTagValues)).max(2).optional(),
    showMobile: z.boolean().nullable().optional(),
    activeChat: z.boolean().nullable().optional(),
    mainImage: z
      .object({
        id: z.number().int().optional(),
        storedName: z.string().optional(),
        url: z.string().url().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    category: z
      .object({
        title: z.string(),
        parent: z
          .object({ id: z.number().int(), title: z.string() })
          .passthrough()
          .nullable()
          .optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
  })
  .passthrough();

const adsResponseSchema = z
  .object({
    statusCode: z.number(),
    message: z.string(),
    data: z
      .object({
        items: z.array(adSchema),
        pagination: z
          .object({
            page: z.number().int().positive(),
            hasNextPage: z.boolean(),
          })
          .passthrough(),
      })
      .passthrough(),
  })
  .passthrough();

const bookmarkedAdsResponseSchema = z
  .object({
    statusCode: z.number(),
    message: z.string(),
    data: z.array(adSchema),
  })
  .passthrough();

const adBookmarkStatusResponseSchema = z
  .object({
    statusCode: z.number(),
    message: z.string(),
    data: z.object({ isBookmarked: z.boolean() }),
  })
  .passthrough();

const adCategorySuggestionSchema = z
  .object({
    categoryId: z.number().int(),
    categoryTitle: z.string(),
    categorySlug: z.string(),
    parent: z
      .object({
        id: z.number().int(),
        title: z.string(),
        slug: z.string(),
      })
      .passthrough()
      .nullable()
      .optional(),
    count: z.number().int().nonnegative(),
  })
  .passthrough();

const adCategorySuggestionsResponseSchema = z
  .object({
    statusCode: z.number(),
    message: z.string(),
    data: z
      .object({
        query: z.string(),
        total: z.number().int().nonnegative(),
        categoriesCount: z.number().int().nonnegative(),
        categories: z.array(adCategorySuggestionSchema),
      })
      .passthrough(),
  })
  .passthrough();

const adMediaSchema = z
  .object({
    id: z.number().int(),
    storedName: z.string().optional(),
    url: z.string().url().optional(),
  })
  .passthrough();

const adStatusSchema = z.enum([
  'created',
  'updated',
  'deleted',
  'expired',
  'reported',
  'published',
  'paid',
  'rejected',
]);

export const reportReasonValues = [
  'wild_animals',
  'animal_abuse',
  'fraud',
  'illegal_or_unethical',
  'wrong_category',
  'wrong_price',
  'wrong_info',
  'duplicate_or_spam',
  'unavailable_or_unresponsive',
  'other',
] as const;

const reportReasonSchema = z.enum(reportReasonValues);
const adReportSchema = z.object({
  shortLink: z.string().min(1).max(255),
  reason: reportReasonSchema,
  description: z.string().max(2000).optional(),
});

export type ReportReason = z.infer<typeof reportReasonSchema>;

const myAdSchema = z
  .object({
    id: z.number().int(),
    shortLink: z.string().min(1),
    title: z.string().min(1),
    price: z.string().regex(/^\d+(?:\.\d+)?$/),
    priceType: z.enum(['free', 'contract', '']).nullable().optional(),
    status: adStatusSchema.optional(),
    isPaid: z.boolean().optional(),
    isPremium: z.boolean().optional(),
    isPremiumRequested: z.boolean().optional(),
    tags: z.array(z.enum(adTagValues)).max(2).optional(),
    publishAt: z.string().min(1).nullable().optional(),
    showMobile: z.boolean().nullable().optional(),
    activeChat: z.boolean().nullable().optional(),
    location: z
      .object({
        title: z.string().min(1),
        parentLocation: z
          .object({ title: z.string().min(1) })
          .passthrough()
          .nullable()
          .optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    mainImage: adMediaSchema.nullable().optional(),
    files: z.array(adMediaSchema).optional(),
    video: adMediaSchema.nullable().optional(),
  })
  .passthrough();

const myAdsResponseSchema = z
  .object({
    statusCode: z.number(),
    message: z.string(),
    data: z
      .object({
        data: z.array(myAdSchema),
      })
      .passthrough(),
  })
  .passthrough();

const adDetailsSchema = z
  .object({
    id: z.number().int(),
    creatorId: z.union([z.number().int(), z.string()]).nullable().optional(),
    user: z
      .object({
        id: z.union([z.number().int(), z.string()]).nullable().optional(),
        mobile: z.string().nullable().optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    shortLink: z.string().min(1),
    title: z.string().min(1),
    price: z.string().regex(/^\d+(?:\.\d+)?$/),
    priceType: z.enum(['free', 'contract', '']).nullable().optional(),
    description: z.string(),
    publishAt: z.string().min(1).nullable().optional(),
    status: adStatusSchema.optional(),
    isPaid: z.boolean().optional(),
    isPremium: z.boolean().optional(),
    isPremiumRequested: z.boolean().optional(),
    tags: z.array(z.enum(adTagValues)).max(2).optional(),
    latitude: z.number().min(-90).max(90).nullable().optional(),
    longitude: z.number().min(-180).max(180).nullable().optional(),
    locationId: z.number().int().positive().nullable().optional(),
    location: z
      .object({
        id: z.number().int().positive(),
        title: z.string().min(1),
        type: z.enum(['ostan', 'shahrestan', 'bakhsh', 'dehestan', 'shahr_roosta']),
        parent: z.number().int().positive().nullable().optional(),
        latitude: z.number().min(-90).max(90).nullable().optional(),
        longitude: z.number().min(-180).max(180).nullable().optional(),
        parentLocation: z
          .object({
            id: z.number().int().positive(),
            title: z.string().min(1),
          })
          .passthrough()
          .nullable()
          .optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    category: z
      .object({
        id: z.number().int(),
        title: z.string(),
        parent: z
          .object({ id: z.number().int(), title: z.string() })
          .passthrough()
          .nullable()
          .optional(),
      })
      .passthrough()
      .nullable()
      .optional(),
    activeChat: z.boolean().optional(),
    showMobile: z.boolean().optional(),
    files: z.array(adMediaSchema).optional(),
    mainImage: adMediaSchema.nullable().optional(),
    video: adMediaSchema.nullable().optional(),
    history: z
      .array(
        z
          .object({
            newStatus: adStatusSchema.nullable().optional(),
            reason: z.string().nullable().optional(),
          })
          .passthrough(),
      )
      .nullable()
      .optional(),
  })
  .passthrough();

const adDetailsResponseSchema = z
  .object({
    statusCode: z.number(),
    message: z.string(),
    data: adDetailsSchema,
  })
  .passthrough();

const adViewResponseSchema = z
  .object({
    success: z.literal(true),
  })
  .passthrough();

const adViewStatsSchema = z
  .object({
    granularity: z.enum(['hour', 'day']),
    total: z.number().int().nonnegative(),
    series: z.array(
      z
        .object({
          label: z.string(),
          value: z.number().int().nonnegative(),
        })
        .passthrough(),
    ),
  })
  .passthrough();

export type Ad = z.infer<typeof adSchema>;
export type AdsPage = z.infer<typeof adsResponseSchema>['data'];
export type AdCategorySuggestion = z.infer<typeof adCategorySuggestionSchema>;
export type MyAd = z.infer<typeof myAdSchema>;
export type AdMedia = z.infer<typeof adMediaSchema>;
export type AdDetails = z.infer<typeof adDetailsSchema>;
export type AdViewStats = z.infer<typeof adViewStatsSchema>;

export interface AdViewPayload {
  guestId: string;
  osName: string;
  osVersion: string;
  deviceModel: string;
  isEmulator: boolean;
  appVersion: string;
}

export interface SearchAdsParams {
  page: number;
  limit?: number;
  search?: string;
  categoryId?: number;
  locationIds: number[];
}

export async function searchAds({
  page,
  limit = 20,
  search,
  categoryId,
  locationIds,
}: SearchAdsParams): Promise<AdsPage> {
  const response = await http.request('/ads/search', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      page,
      limit,
      search: search?.trim() || undefined,
      categoryId,
      locationIds,
    }),
    auth: false,
  });
  const parsed = adsResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data;
}

export async function getBookmarkedAds(page = 1, limit = 10): Promise<Ad[]> {
  const response = await http.request(
    `/ads/bookmarks?page=${page}&limit=${limit}`,
    { method: 'GET' },
  );
  const parsed = bookmarkedAdsResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data;
}

export async function getAdBookmarkStatus(adId: number): Promise<boolean> {
  const response = await http.request(`/ads/bookmarks/status/${adId}`, { method: 'GET' });
  const parsed = adBookmarkStatusResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data.isBookmarked;
}

export async function toggleAdBookmark(adId: number): Promise<boolean> {
  const response = await http.request(`/ads/bookmarks/toggle/${adId}`, { method: 'POST' });
  const parsed = adBookmarkStatusResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data.isBookmarked;
}

export async function searchAdCategories(query: string): Promise<AdCategorySuggestion[]> {
  const response = await http.request(
    `/ads/search/by-category?q=${encodeURIComponent(query)}`,
    { method: 'GET', auth: false },
  );
  const parsed = adCategorySuggestionsResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data.categories;
}

export async function getMyAds(page: number): Promise<MyAd[]> {
  const response = await http.request(`/ads/my/list?page=${page}`, { method: 'GET' });
  const parsed = myAdsResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data.data;
}

export async function getAdDetails(
  shortLink: string,
  auth = true,
  signal?: AbortSignal,
): Promise<AdDetails> {
  const response = await http.request(`/ads/${encodeURIComponent(shortLink)}/preview`, {
    method: 'GET',
    auth,
    signal,
  });
  const parsed = adDetailsResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data;
}

export async function postAdView(adId: number, payload: AdViewPayload): Promise<void> {
  const response = await http.request(`/ads-view/${adId}/view`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(payload),
    auth: false,
  });
  const parsed = adViewResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
}

export async function getAdViewStats(adId: number): Promise<AdViewStats> {
  const response = await http.request(`/ads-view/${adId}/view-stats`, {
    method: 'GET',
    auth: false,
  });
  const parsed = adViewStatsSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data;
}

export async function deleteMyAd(adId: number): Promise<void> {
  await http.request(`/ads/${adId}`, { method: 'DELETE' });
}

export async function reportAd(payload: {
  shortLink: string;
  reason: ReportReason;
  description?: string;
}): Promise<void> {
  const parsed = adReportSchema.safeParse(payload);
  if (!parsed.success) throw new Error(strings.tabs.adReportValidationError);
  await http.request('/ad-report', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(parsed.data),
  });
}
