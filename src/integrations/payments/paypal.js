export const id = 'paypal';

export function supports(cfg, currency) {
  if (!cfg?.enabled) return false;
  if (!cfg.client_id || !cfg.client_secret) return false;
  if (!currency) return true;
  const list = (cfg.currencies || []).map((c) => c.toUpperCase());
  return list.length === 0 || list.includes(currency.toUpperCase());
}

function apiBase(cfg) {
  return cfg.mode === 'live'
    ? 'https://api-m.paypal.com'
    : 'https://api-m.sandbox.paypal.com';
}

async function getAccessToken(cfg) {
  const auth = Buffer.from(`${cfg.client_id}:${cfg.client_secret}`).toString('base64');
  const res = await fetch(`${apiBase(cfg)}/v1/oauth2/token`, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${auth}`,
      'Content-Type': 'application/x-www-form-urlencoded',
    },
    body: 'grant_type=client_credentials',
  });
  if (!res.ok) {
    throw new Error(`PayPal auth failed: ${res.status} ${await res.text()}`);
  }
  const json = await res.json();
  return json.access_token;
}

export async function createCheckout(cfg, intent, { returnUrl, cancelUrl } = {}) {
  const token = await getAccessToken(cfg);
  const body = {
    intent: 'CAPTURE',
    purchase_units: [
      {
        reference_id: intent.id,
        description: intent.description,
        amount: {
          currency_code: intent.currency,
          value: intent.amount.toFixed(2),
        },
      },
    ],
    application_context: {
      brand_name: 'CashClaw',
      user_action: 'PAY_NOW',
      return_url: returnUrl,
      cancel_url: cancelUrl,
    },
  };
  const res = await fetch(`${apiBase(cfg)}/v2/checkout/orders`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
  });
  if (!res.ok) {
    throw new Error(`PayPal order create failed: ${res.status} ${await res.text()}`);
  }
  const order = await res.json();
  const approve = (order.links || []).find((l) => l.rel === 'approve');
  if (!approve) throw new Error('PayPal did not return an approve link');
  return {
    type: 'redirect',
    url: approve.href,
    provider_ref: order.id,
  };
}

export async function capture(cfg, orderId) {
  const token = await getAccessToken(cfg);
  const res = await fetch(`${apiBase(cfg)}/v2/checkout/orders/${orderId}/capture`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
    },
  });
  if (!res.ok) {
    throw new Error(`PayPal capture failed: ${res.status} ${await res.text()}`);
  }
  return res.json();
}
