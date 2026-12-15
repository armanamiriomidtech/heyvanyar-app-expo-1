import { strings } from '@/constants/strings';
import { Colors } from '@/constants/theme';

import type { MyAd } from './api';

export function getAdStatusDisplay(
  status: MyAd['status'],
): { label: string; color: string } | null {
  switch (status) {
    case 'created':
    case 'updated':
      return { label: strings.tabs.myAdStatusPending, color: '#B77900' };
    case 'paid':
      return { label: strings.tabs.myAdStatusPaid, color: Colors.light.success };
    case 'deleted':
      return { label: strings.tabs.myAdStatusInactive, color: Colors.light.error };
    case 'expired':
      return { label: strings.tabs.myAdStatusExpired, color: Colors.light.error };
    case 'reported':
      return { label: strings.tabs.myAdStatusReported, color: Colors.light.error };
    case 'published':
      return { label: strings.tabs.myAdStatusPublished, color: Colors.light.success };
          case 'rejected':
      return { label: strings.tabs.myAdStatusRejected, color: Colors.light.error };
    default:
      return null;
  }
}
