import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { PlaceOrderInput } from '@invest/shared';
import { apiClient, ApiClientError } from '../api/client';

export interface Feedback {
  kind: 'success' | 'info' | 'error';
  message: string;
}

/** Sends an order and turns the outcome into a message for the user. */
export function useOrderSubmit(onDone: () => Promise<void>) {
  const { t } = useTranslation();
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<Feedback | null>(null);

  async function submit(order: PlaceOrderInput) {
    setFeedback(null);
    if (!(order.quantity > 0)) {
      setFeedback({ kind: 'error', message: t('errors.ERR_INVALID_ORDER_QUANTITY') });
      return;
    }
    setSubmitting(true);
    try {
      const res = await apiClient.placeOrder(order);
      if (res.filled && res.trade) {
        const { side, quantity, symbol, executionPrice } = res.trade;
        setFeedback({
          kind: 'success',
          message: t('market.orderFilledMsg', {
            side,
            qty: quantity,
            symbol,
            price: executionPrice.toFixed(2),
          }),
        });
      } else {
        setFeedback({
          kind: 'info',
          message: res.guardReason
            ? t(`errors.${res.guardReason}`)
            : t('market.orderQueuedMsg', { status: t(`orders.status.${res.order.status}`) }),
        });
      }
      await onDone();
    } catch (err) {
      const code = err instanceof ApiClientError ? err.code : 'ERR_INTERNAL_ERROR';
      setFeedback({ kind: 'error', message: t(`errors.${code}`) });
    } finally {
      setSubmitting(false);
    }
  }

  return { submit, submitting, feedback };
}
