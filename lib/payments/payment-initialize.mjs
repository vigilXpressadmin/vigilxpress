import { z } from 'zod';

export const customerEmailSchema = z.string().email();

export function mapCheckoutRpcFailure(message) {
  const normalized = message.toLowerCase();
  if (normalized.includes('you cannot place an order at your own store')) {
    return {
      code: 'OWN_STORE',
      message: "You can't order from your own store. Use a customer account.",
      status: 403,
    };
  }
  if (
    normalized.includes('one or more cart items are unavailable')
    || normalized.includes('cart has no eligible store items')
  ) {
    return {
      code: 'ITEM_UNAVAILABLE',
      message: 'One or more items in your cart are no longer available. Update your cart and try again.',
      status: 409,
    };
  }
  if (/store.{0,40}(closed|not open|not accepting orders)/.test(normalized)) {
    return {
      code: 'STORE_CLOSED',
      message: 'This store is currently closed. Please choose another store or try again when it reopens.',
      status: 409,
    };
  }
  if (
    normalized.includes('delivery fee')
    || normalized.includes('service fee')
    || normalized.includes('financial settings')
  ) {
    return {
      code: 'FEES_UNAVAILABLE',
      message: 'Delivery fees are currently unavailable. Please try again later.',
      status: 503,
    };
  }
  return {
    code: 'PAYMENT_INITIALIZATION_FAILED',
    message: "We couldn't start checkout. Please contact support if this continues.",
    status: 500,
  };
}

export function parsePaystackInitialization(payload, expectedReference) {
  const data = payload?.data;
  if (
    payload?.status !== true
    || typeof data?.reference !== 'string'
    || data.reference !== expectedReference
    || typeof data?.access_code !== 'string'
    || !data.access_code
    || typeof data?.authorization_url !== 'string'
  ) {
    return null;
  }

  try {
    const authorizationUrl = new URL(data.authorization_url);
    if (
      authorizationUrl.protocol !== 'https:'
      || authorizationUrl.hostname !== 'checkout.paystack.com'
    ) {
      return null;
    }
  } catch {
    return null;
  }

  return {
    reference: data.reference,
    access_code: data.access_code,
    authorization_url: data.authorization_url,
  };
}
