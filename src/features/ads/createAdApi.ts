import { z } from 'zod';

import { strings } from '@/constants/strings';
import { http } from '@/services/http';
import type { AdTag } from './draftStore';

export interface CreateAdRequest {
  title: string;
  price: string;
  priceType?: 'free' | 'contract';
  description: string;
  locationId: number;
  latitude: number;
  longitude: number;
  categoryId: number;
  images: number[];
  mainImageId?: number;
  videoStoredName?: string;
  tags?: AdTag[];
  isPremium?: boolean;
  activeChat: boolean;
  showMobile: boolean;
}

const createdAdResponseSchema = z
  .object({
    data: z
      .object({
        adId: z.number().int().positive().optional(),
        shortLink: z.string().min(1).optional(),
      })
      .passthrough(),
  })
  .passthrough()
  .refine(({ data }) => data.adId !== undefined || data.shortLink !== undefined);

export async function createAd(
  ad: CreateAdRequest,
): Promise<{ adId?: number; shortLink?: string }> {
  const response = await http.request('/ads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ad),
  });
  const parsed = createdAdResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data;
}

export async function updateAd(shortLink: string, ad: CreateAdRequest): Promise<void> {
  await http.request(`/ads/update/${encodeURIComponent(shortLink)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ad),
  });
}
