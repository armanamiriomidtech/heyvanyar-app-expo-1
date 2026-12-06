import { formatNumber, strings } from '@/constants/strings';

type AdPriceType = 'free' | 'contract' | '' | null | undefined;

export function getAdPriceLabel(price: string, priceType: AdPriceType): string {
  if (priceType === 'contract') return strings.tabs.myAdPriceContract;
  if (priceType === 'free') return strings.tabs.myAdPriceFree;

  const formattedPrice = formatNumber(Number(price), { maximumFractionDigits: 2 });
  return `${formattedPrice} ${strings.tabs.priceUnit}`;
}
