import crypto from 'crypto';

export const id = 'webxpay';

export function supports(cfg, currency) {
  if (!cfg?.enabled) return false;
  if (!cfg.public_key || !cfg.secret_key) return false;
  if (!currency) return true;
  const list = (cfg.currencies || []).map((c) => c.toUpperCase());
  return list.length === 0 || list.includes(currency.toUpperCase());
}

function endpoint(cfg) {
  return cfg.mode === 'live'
    ? 'https://webxpay.com/index.php?route=checkout/billing'
    : 'https://webxpay.com/index.php?route=checkout/billing';
}

/**
 * WebXPay uses an HTML form POST: we sign a payload string with the merchant
 * RSA private key and submit `payment` (base64 plaintext) + `signature` (base64
 * sig) to their gateway. The hosted page handles the rest.
 *
 * Returns an HTML form the customer submits.
 */
export async function createCheckout(cfg, intent, { returnUrl, cancelUrl } = {}) {
  const orderId = intent.id;
  const amount = intent.amount.toFixed(2);
  const currency = intent.currency;

  const plaintext = [
    cfg.merchant_id || '',
    orderId,
    amount,
    currency,
  ].join('|');

  let signatureB64 = '';
  try {
    const signer = crypto.createSign('RSA-SHA1');
    signer.update(plaintext);
    signer.end();
    const key = cfg.secret_key.includes('BEGIN')
      ? cfg.secret_key
      : `-----BEGIN RSA PRIVATE KEY-----\n${cfg.secret_key}\n-----END RSA PRIVATE KEY-----`;
    signatureB64 = signer.sign(key).toString('base64');
  } catch (err) {
    throw new Error(`WebXPay signing failed (check secret_key format): ${err.message}`);
  }

  const payment = Buffer.from(plaintext).toString('base64');

  const fields = {
    first_name: '',
    last_name: '',
    email: intent.customer_email || '',
    contact_number: '',
    address_line_one: '',
    address_line_two: '',
    city: '',
    state: '',
    postal_code: '',
    country: 'LK',
    process_currency: currency,
    cms: 'cashclaw',
    custom_fields: Buffer.from(JSON.stringify({ intent_id: intent.id })).toString('base64'),
    enc_method: 'JCs3J+6oSz4V0LbBPVqV9g==',
    secret_key: cfg.public_key,
    payment,
    signature: signatureB64,
    return_url: returnUrl || '',
    cancel_url: cancelUrl || '',
  };

  const inputs = Object.entries(fields)
    .map(([k, v]) => `  <input type="hidden" name="${k}" value="${String(v).replace(/"/g, '&quot;')}" />`)
    .join('\n');

  const html = `<!doctype html><html><head><meta charset="utf-8"><title>Redirecting to WebXPay…</title></head><body>
<p>Redirecting you to WebXPay…</p>
<form id="wxp" method="POST" action="${endpoint(cfg)}">
${inputs}
  <noscript><button type="submit">Continue to WebXPay</button></noscript>
</form>
<script>document.getElementById('wxp').submit();</script>
</body></html>`;

  return {
    type: 'form',
    html,
    provider_ref: orderId,
  };
}
