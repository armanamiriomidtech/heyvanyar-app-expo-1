import { z } from 'zod';

import { strings } from '@/constants/strings';
import { http } from '@/services/http';

export interface CreateAdRequest {
  title: string;
  price: string;
  description: string;
  locationId: number;
  latitude: number;
  longitude: number;
  categoryId: number;
  images: number[];
  mainImageId?: number;
  videoStoredName?: string;
  activeChat: boolean;
  showMobile: boolean;
}

const createdAdResponseSchema = z
  .object({
    data: z
      .object({
        shortLink: z.string().min(1),
      })
      .passthrough(),
  })
  .passthrough();

export async function createAd(ad: CreateAdRequest): Promise<string> {
  const response = await http.request('/ads', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ad),
  });
  const parsed = createdAdResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data.shortLink;
}

export async function updateAd(shortLink: string, ad: CreateAdRequest): Promise<void> {
  await http.request(`/ads/update/${encodeURIComponent(shortLink)}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(ad),
  });
}
