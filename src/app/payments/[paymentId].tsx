import { useLocalSearchParams } from 'expo-router';

import { PaymentDetailsScreen } from '@/features/payments/PaymentDetailsScreen';

export default function PaymentDetailsRoute() {
  const { paymentId: rawPaymentId } = useLocalSearchParams<{ paymentId?: string | string[] }>();
  const paymentId = Array.isArray(rawPaymentId) ? rawPaymentId[0] : rawPaymentId;
  const parsedPaymentId = paymentId ? Number(paymentId) : Number.NaN;

  return (
    <PaymentDetailsScreen
      paymentId={
        Number.isSafeInteger(parsedPaymentId) && parsedPaymentId > 0
          ? parsedPaymentId
          : null
      }
    />
  );
}
