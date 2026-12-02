import { z } from 'zod';

import { strings } from '@/constants/strings';
import { http } from '@/services/http';

const paymentStatusSchema = z.enum(['pending', 'paid', 'failed']);

const paymentSchema = z
  .object({
    id: z.number().int().positive(),
    adId: z.number().int().positive(),
    ad: z
      .object({
        id: z.number().int().positive(),
        title: z.string().min(1),
        shortLink: z.string().min(1),
      })
      .passthrough()
      .optional(),
    amountToman: z.number().nonnegative(),
    amountRial: z.number().nonnegative(),
    status: paymentStatusSchema,
    gateway: z.string().optional(),
    referenceId: z.string().nullable().optional(),
    paidAt: z.string().nullable().optional(),
    createdAt: z.string().min(1),
  })
  .passthrough();

const paymentResponseSchema = z
  .object({
    data: paymentSchema,
  })
  .passthrough();

const paymentListResponseSchema = z
  .object({
    data: z
      .object({
        items: z.array(paymentSchema),
        pagination: z
          .object({
            page: z.number().int().positive().optional(),
            hasNextPage: z.boolean().optional(),
          })
          .passthrough(),
      })
      .passthrough(),
  })
  .passthrough();

const upgradeResponseSchema = z
  .object({
    data: z
      .object({
        paymentId: z.number().int().positive(),
        amountToman: z.number().positive(),
        amountRial: z.number().positive(),
        paymentUrl: z.string().url(),
        returnUrl: z.string().min(1),
      })
      .passthrough(),
  })
  .passthrough();

export type Payment = z.infer<typeof paymentSchema>;
export type PaymentStatus = z.infer<typeof paymentStatusSchema>;

export interface MyPaymentsPage {
  items: Payment[];
  page: number;
  hasNextPage: boolean;
}

export async function getMyPayments(page = 1, limit = 20): Promise<MyPaymentsPage> {
  const response = await http.request(
    `/payments/mine?page=${page}&limit=${Math.min(Math.max(limit, 1), 100)}`,
    { method: 'GET' },
  );
  const parsed = paymentListResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return {
    items: parsed.data.data.items,
    page: parsed.data.data.pagination.page ?? page,
    hasNextPage: parsed.data.data.pagination.hasNextPage ?? false,
  };
}

export async function getPayment(paymentId: number): Promise<Payment> {
  const response = await http.request(`/payments/mine/${paymentId}`, { method: 'GET' });
  const parsed = paymentResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);
  return parsed.data.data;
}

export async function startAdUpgrade(shortLink: string): Promise<{
  paymentId: number;
  amountToman: number;
  amountRial: number;
  paymentUrl: string;
  returnUrl: string;
}> {
  const response = await http.request(
    `/payments/ads/${encodeURIComponent(shortLink)}/upgrade`,
    { method: 'POST' },
  );
  const parsed = upgradeResponseSchema.safeParse(response);
  if (!parsed.success) throw new Error(strings.auth.invalidResponse);

  const paymentUrl = new URL(parsed.data.data.paymentUrl);
  if (paymentUrl.protocol !== 'https:') throw new Error(strings.auth.invalidResponse);
  return { ...parsed.data.data };
}
