import crypto from 'crypto';

export const id = 'payhere';

export function supports(cfg, currency) {
  if (!cfg?.enabled) return false;
  if (!cfg.merchant_id || !cfg.merchant_secret) return false;
  if (!currency) return true;
  const list = (cfg.currencies || []).map((c) => c.toUpperCase());
  return list.length === 0 || list.includes(currency.toUpperCase());
}

function endpoint(cfg) {
  return cfg.mode === 'live'
    ? 'https://www.payhere.lk/pay/checkout'
    : 'https://sandbox.payhere.lk/pay/checkout';
}

function md5Upper(s) {
  return crypto.createHash('md5').update(s).digest('hex').toUpperCase();
}

/**
 * PayHere hash spec:
 *   hash = md5(merchant_id + order_id + amount + currency + md5(merchant_secret).upper).upper
 */
export async function createCheckout(cfg, intent, { returnUrl, cancelUrl, notifyUrl } = {}) {
  const orderId = intent.id;
  const amount = intent.amount.toFixed(2);
  const currency = intent.currency;
  const secretHash = md5Upper(cfg.merchant_secret);
  const hash = md5Upper(`${cfg.merchant_id}${orderId}${amount}${currency}${secretHash}`);

  const fields = {
    merchant_id: cfg.merchant_id,
    return_url: returnUrl || '',
    cancel_url: cancelUrl || '',
    notify_url: notifyUrl || '',
    order_id: orderId,
    items: intent.description,
    currency,
    amount,
    first_name: '',
    last_name: '',
    email: intent.customer_email || '',
    phone: '',
    address: '',
    city: '',
    country: 'Sri Lanka',
    hash,
  };

  const inputs = Object.entries(fields)
    .map(([k, v]) => `  <input type="hidden" name="${k}" value="${String(v).replace(/"/g, '&quot;')}" />`)
    .join('\n');

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Redirecting to PayHere…</title></head><body>
<p>Redirecting you to PayHere…</p>
<form id="ph" method="POST" action="${endpoint(cfg)}">
${inputs}
  <noscript><button type="submit">Continue to PayHere</button></noscript>
</form>
<script>document.getElementById('ph').submit();</script>
</body></html>`;

  return {
    type: 'form',
    html,
    provider_ref: orderId,
  };
}

/**
 * Verify a PayHere IPN signature.
 * md5sig = md5(merchant_id + order_id + payhere_amount + payhere_currency + status_code + md5(merchant_secret).upper).upper
 */
export function verifyNotify(cfg, body) {
  const { merchant_id, order_id, payhere_amount, payhere_currency, status_code, md5sig } = body;
  const secretHash = md5Upper(cfg.merchant_secret);
  const expected = md5Upper(
    `${merchant_id}${order_id}${payhere_amount}${payhere_currency}${status_code}${secretHash}`
  );
  return expected === (md5sig || '').toUpperCase();
}
