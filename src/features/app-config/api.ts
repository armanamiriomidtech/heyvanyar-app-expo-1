import { z } from 'zod';

import { strings } from '@/constants/strings';
import { http } from '@/services/http';

const featureKeySchema = z.enum([
  'premiumAdCreation',
  'adCreation',
  'adEditing',
  'chat',
  'newRegistration',
  'payment',
  'fileUpload',
  'notification',
]);

const publicAppConfigSchema = z.object({
  appEnabled: z.boolean(),
  forceUpdateEnabled: z.boolean(),
  latestVersion: z.string().regex(/^\d+(?:\.\d+)*$/).nullable(),
  features: z.object({
    premiumAdCreation: z.boolean(),
    adCreation: z.boolean(),
    adEditing: z.boolean(),
    chat: z.boolean(),
    newRegistration: z.boolean(),
    payment: z.boolean(),
    fileUpload: z.boolean(),
    notification: z.boolean(),
  }),
  schedules: z
    .partialRecord(
      featureKeySchema,
      z.object({ endsAt: z.string().nullable().optional() }).passthrough(),
    )
    .optional(),
});

const publicAppConfigResponseSchema = z
  .object({ data: publicAppConfigSchema })
  .passthrough();

export type AppConfigFeature = z.infer<typeof featureKeySchema>;
export type PublicAppConfig = z.infer<typeof publicAppConfigSchema>;

export const appConfigQueryKey = ['public-app-config'] as const;

export async function getPublicAppConfig(): Promise<PublicAppConfig> {
  const response = await http.request('/config', { method: 'GET', auth: false });
  const parsed = publicAppConfigResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.appConfig.invalidResponse);
  return parsed.data.data;
}

export function formatPersianDateTime(value: string | null | undefined): string | null {
  if (!value) return null;
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return null;

  return new Intl.DateTimeFormat('fa-IR-u-ca-persian', {
    dateStyle: 'long',
    timeStyle: 'short',
  }).format(date);
}

export function isOlderVersion(current: string, latest: string): boolean {
  const parse = (value: string) => {
    const normalized = value.trim().replace(/^v/i, '');
    if (!/^\d+(?:\.\d+)*$/.test(normalized)) return null;
    return normalized.split('.').map(Number);
  };
  const currentParts = parse(current);
  const latestParts = parse(latest);
  if (!currentParts || !latestParts) return false;

  const length = Math.max(currentParts.length, latestParts.length);
  for (let index = 0; index < length; index += 1) {
    const currentPart = currentParts[index] ?? 0;
    const latestPart = latestParts[index] ?? 0;
    if (currentPart !== latestPart) return currentPart < latestPart;
  }
  return false;
}
