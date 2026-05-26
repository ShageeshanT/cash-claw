import { loadConfig } from '../../cli/utils/config.js';
import * as stripe from './stripe.js';
import * as paypal from './paypal.js';
import * as webxpay from './webxpay.js';
import * as payhere from './payhere.js';
import * as bank from './bank.js';
import { createIntent, getIntent, updateIntent, listIntents } from './store.js';

// Order here determines display order on the checkout selector.
// PayPal is primary; others are fallbacks.
const REGISTRY = {
  [paypal.id]: paypal,
  [webxpay.id]: webxpay,
  [payhere.id]: payhere,
  [stripe.id]: stripe,
  [bank.id]: bank,
};

export { createIntent, getIntent, updateIntent, listIntents };

export function getProvider(name) {
  const p = REGISTRY[name];
  if (!p) throw new Error(`Unknown payment provider: ${name}`);
  return p;
}

/**
 * Return the list of providers enabled for a given currency.
 */
export async function listEnabledProviders(currency) {
  const cfg = await loadConfig();
  const providers = cfg.payments?.providers || {};
  const out = [];
  for (const [name, mod] of Object.entries(REGISTRY)) {
    const pcfg = providers[name];
    if (!pcfg) continue;
    if (!mod.supports(pcfg, currency)) continue;
    out.push({
      id: name,
      label: pcfg.label || name,
      currencies: pcfg.currencies || [],
      mode: pcfg.mode || null,
    });
  }
  return out;
}

export async function getProviderConfig(name) {
  const cfg = await loadConfig();
  return cfg.payments?.providers?.[name] || null;
}

/**
 * Start the chosen provider's flow for an existing intent.
 * Returns { type, url?, html?, details?, provider_ref }.
 */
export async function startCheckout(intentId, providerName, urls = {}) {
  const intent = await getIntent(intentId);
  if (!intent) throw new Error(`Checkout intent not found: ${intentId}`);
  if (intent.status === 'paid') {
    return { type: 'already_paid', provider_ref: intent.provider_ref };
  }
  const pcfg = await getProviderConfig(providerName);
  if (!pcfg) throw new Error(`Provider not configured: ${providerName}`);
  const mod = getProvider(providerName);
  if (!mod.supports(pcfg, intent.currency)) {
    throw new Error(`${providerName} does not support ${intent.currency} or is missing credentials`);
  }
  const result = await mod.createCheckout(pcfg, intent, urls);
  await updateIntent(intent.id, {
    provider: providerName,
    provider_ref: result.provider_ref,
    status: 'initiated',
  });
  return result;
}
