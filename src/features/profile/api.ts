import { z } from 'zod';

import { strings } from '@/constants/strings';
import { http } from '@/services/http';

const userProfileSchema = z
  .object({
    id: z.number().int(),
    name: z.string(),
    family: z.string(),
    mobile: z.string(),
  })
  .passthrough();

const profileResponseSchema = z
  .object({
    statusCode: z.number().int().positive(),
    message: z.string(),
    data: userProfileSchema,
  })
  .passthrough();

const updateProfileSchema = z.object({
  name: z.string().trim().min(1),
  family: z.string().trim().min(1),
});

export type UserProfile = z.infer<typeof userProfileSchema>;
export type UpdateUserProfile = z.infer<typeof updateProfileSchema>;

export async function getCurrentUser(): Promise<UserProfile> {
  const response = await http.request('/users/me', { method: 'GET' });
  const parsed = profileResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data;
}

export async function updateCurrentUser(profile: UpdateUserProfile): Promise<UserProfile> {
  const input = updateProfileSchema.parse(profile);
  const response = await http.request('/users/me', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const parsed = profileResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data;
}
