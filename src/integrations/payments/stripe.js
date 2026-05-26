import { createPaymentLink as stripeCreatePaymentLink } from '../stripe-connect.js';

export const id = 'stripe';

export function supports(cfg, currency) {
  if (!cfg?.enabled) return false;
  if (!currency) return true;
  const list = (cfg.currencies || []).map((c) => c.toUpperCase());
  return list.length === 0 || list.includes(currency.toUpperCase());
}

export async function createCheckout(cfg, intent) {
  const link = await stripeCreatePaymentLink(intent.amount, intent.currency, intent.description);
  return {
    type: 'redirect',
    url: link.url,
    provider_ref: link.id,
  };
}
