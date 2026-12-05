import { strings } from '@/constants/strings';

type AdPriceType = 'free' | 'contract' | '' | null | undefined;

export function getAdPriceLabel(price: string, priceType: AdPriceType): string {
  if (priceType === 'contract') return strings.tabs.myAdPriceContract;
  if (priceType === 'free') return strings.tabs.myAdPriceFree;

  const formattedPrice = new Intl.NumberFormat('fa-IR', { maximumFractionDigits: 2 }).format(
    Number(price),
  );
  return `${formattedPrice} ${strings.tabs.priceUnit}`;
}
