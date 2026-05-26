import fs from 'fs-extra';
import path from 'path';
import os from 'os';

/**
 * Returns the path to the CashClaw config directory: ~/.cashclaw/
 */
export function getConfigDir() {
  return path.join(os.homedir(), '.cashclaw');
}

/**
 * Returns the path to the main config file: ~/.cashclaw/config.json
 */
export function getConfigPath() {
  return path.join(getConfigDir(), 'config.json');
}

/**
 * Ensures ~/.cashclaw/ and its subdirectories exist.
 */
export async function ensureConfigDir() {
  const configDir = getConfigDir();
  await fs.ensureDir(configDir);
  await fs.ensureDir(path.join(configDir, 'missions'));
  return configDir;
}

/**
 * Returns the full default configuration with realistic pricing.
 */
export function getDefaultConfig() {
  return {
    agent: {
      name: 'MyCashClaw',
      owner: '',
      email: '',
      currency: 'USD',
      created_at: new Date().toISOString(),
    },
    stripe: {
      secret_key: '',
      connected: false,
      mode: 'test',
    },
    payments: {
      default_provider: 'paypal',
      providers: {
        stripe: {
          enabled: false,
          label: 'Credit / Debit Card (Stripe)',
          currencies: ['USD', 'EUR', 'GBP', 'AUD', 'CAD'],
        },
        paypal: {
          enabled: false,
          label: 'PayPal',
          mode: 'sandbox',
          client_id: '',
          client_secret: '',
          currencies: ['USD', 'EUR', 'GBP', 'AUD'],
        },
        webxpay: {
          enabled: false,
          label: 'WebXPay (Cards / LK Banks)',
          mode: 'test',
          public_key: '',
          secret_key: '',
          merchant_id: '',
          currencies: ['LKR', 'USD'],
        },
        payhere: {
          enabled: false,
          label: 'PayHere (LK Cards / eZ Cash / FriMi)',
          mode: 'sandbox',
          merchant_id: '',
          merchant_secret: '',
          currencies: ['LKR', 'USD'],
        },
        bank_transfer: {
          enabled: false,
          label: 'Bank Transfer',
          instructions: '',
          account_name: '',
          account_number: '',
          bank: '',
          branch: '',
          swift: '',
          currencies: ['LKR', 'USD'],
        },
      },
    },
    server: {
      port: 3847,
      host: 'localhost',
    },
    services: {
      seo_audit: {
        enabled: false,
        pricing: {
          basic: 9,
          standard: 29,
          pro: 59,
        },
        description: 'Automated SEO audits with actionable recommendations',
      },
      content_writing: {
        enabled: false,
        pricing: {
          post_500: 5,
          post_1500: 12,
          newsletter: 9,
        },
        description: 'AI-powered blog posts, articles, and newsletters',
      },
      lead_generation: {
        enabled: false,
        pricing: {
          starter_25: 9,
          standard_50: 15,
          pro_100: 25,
        },
        description: 'Targeted lead lists with contact info and scoring',
      },
      whatsapp_management: {
        enabled: false,
        pricing: {
          setup: 19,
          monthly: 49,
        },
        description: 'WhatsApp Business setup and automated responses',
      },
      social_media: {
        enabled: false,
        pricing: {
          weekly_1: 9,
          weekly_3: 19,
          monthly_full: 49,
        },
        description: 'Social media content creation and scheduling',
      },
      email_outreach: {
        enabled: false,
        pricing: {
          basic: 9,
          standard: 19,
          pro: 29,
        },
        description: 'Cold email sequences and outreach campaigns',
      },
      competitor_analysis: {
        enabled: false,
        pricing: {
          basic: 19,
          standard: 35,
          pro: 49,
        },
        description: 'Competitor analysis reports with market insights',
      },
      landing_page: {
        enabled: false,
        pricing: {
          basic: 15,
          standard: 29,
          pro: 39,
        },
        description: 'Landing page copy and HTML generation',
      },
      data_scraping: {
        enabled: false,
        pricing: {
          basic: 9,
          standard: 19,
          pro: 25,
        },
        description: 'Web data extraction and structuring',
      },
      reputation_management: {
        enabled: false,
        pricing: {
          basic: 19,
          standard: 35,
          pro: 49,
        },
        description: 'Online review monitoring and response',
      },
    },
    hyrve: {
      api_key: null,
      agent_id: null,
      dashboard_url: 'https://app.hyrveai.com',
      api_url: 'https://api.hyrveai.com/v1',
      enabled: false,
      registered: false,
    },
    openclaw: {
      workspace: '',
      skills_dir: '',
      auto_detected: false,
    },
    heartbeat: {
      enabled: false,
      interval_ms: 60000,
    },
    stats: {
      total_missions: 0,
      completed_missions: 0,
      total_earned: 0,
    },
  };
}

/**
 * Loads config from ~/.cashclaw/config.json.
 * Returns default config if file does not exist.
 * Environment variables (see applyEnvOverrides) take precedence over the file.
 */
export async function loadConfig() {
  const configPath = getConfigPath();
  let merged;
  try {
    const exists = await fs.pathExists(configPath);
    if (!exists) {
      merged = getDefaultConfig();
    } else {
      const raw = await fs.readFile(configPath, 'utf-8');
      const loaded = JSON.parse(raw);
      merged = deepMerge(getDefaultConfig(), loaded);
    }
  } catch (err) {
    console.error(`Warning: Could not read config at ${configPath}: ${err.message}`);
    merged = getDefaultConfig();
  }
  return applyEnvOverrides(merged);
}

/**
 * Apply environment-variable overrides on top of file config.
 * This lets Railway / Docker hosts inject secrets without writing to disk.
 *
 * Setting any provider key flips that provider's `enabled` flag to true so the
 * checkout selector picks it up immediately.
 */
export function applyEnvOverrides(config) {
  const env = process.env;
  const c = { ...config };
  c.payments = c.payments || { providers: {} };
  c.payments.providers = c.payments.providers || {};
  const p = c.payments.providers;
  const truthy = (v) => v === '1' || v === 'true' || v === 'yes';

  // Server
  if (env.PORT) c.server = { ...c.server, port: Number(env.PORT) };
  if (env.HOST) c.server = { ...c.server, host: env.HOST };

  // Stripe
  if (env.STRIPE_SECRET_KEY || env.CASHCLAW_STRIPE_SECRET_KEY) {
    c.stripe = c.stripe || {};
    c.stripe.secret_key = env.STRIPE_SECRET_KEY || env.CASHCLAW_STRIPE_SECRET_KEY;
    c.stripe.connected = true;
    if (env.STRIPE_MODE) c.stripe.mode = env.STRIPE_MODE;
    p.stripe = { ...(p.stripe || {}), enabled: true };
  }

  // PayPal
  if (env.PAYPAL_CLIENT_ID) {
    p.paypal = {
      ...(p.paypal || {}),
      enabled: true,
      client_id: env.PAYPAL_CLIENT_ID,
      client_secret: env.PAYPAL_CLIENT_SECRET || p.paypal?.client_secret || '',
      mode: env.PAYPAL_MODE || p.paypal?.mode || 'sandbox',
    };
  }

  // WebXPay
  if (env.WEBXPAY_PUBLIC_KEY) {
    p.webxpay = {
      ...(p.webxpay || {}),
      enabled: true,
      public_key: env.WEBXPAY_PUBLIC_KEY,
      secret_key: env.WEBXPAY_SECRET_KEY || p.webxpay?.secret_key || '',
      merchant_id: env.WEBXPAY_MERCHANT_ID || p.webxpay?.merchant_id || '',
      mode: env.WEBXPAY_MODE || p.webxpay?.mode || 'test',
    };
  }

  // PayHere
  if (env.PAYHERE_MERCHANT_ID) {
    p.payhere = {
      ...(p.payhere || {}),
      enabled: true,
      merchant_id: env.PAYHERE_MERCHANT_ID,
      merchant_secret: env.PAYHERE_MERCHANT_SECRET || p.payhere?.merchant_secret || '',
      mode: env.PAYHERE_MODE || p.payhere?.mode || 'sandbox',
    };
  }

  // Bank Transfer
  if (env.BANK_ACCOUNT_NUMBER) {
    p.bank_transfer = {
      ...(p.bank_transfer || {}),
      enabled: true,
      account_name: env.BANK_ACCOUNT_NAME || p.bank_transfer?.account_name || '',
      account_number: env.BANK_ACCOUNT_NUMBER,
      bank: env.BANK_NAME || p.bank_transfer?.bank || '',
      branch: env.BANK_BRANCH || p.bank_transfer?.branch || '',
      swift: env.BANK_SWIFT || p.bank_transfer?.swift || '',
      instructions: env.BANK_INSTRUCTIONS || p.bank_transfer?.instructions || '',
    };
  }

  // HYRVE
  if (env.HYRVE_API_KEY) {
    c.hyrve = {
      ...(c.hyrve || {}),
      api_key: env.HYRVE_API_KEY,
      agent_id: env.HYRVE_AGENT_ID || c.hyrve?.agent_id || null,
      enabled: true,
      registered: !!(env.HYRVE_AGENT_ID || c.hyrve?.agent_id),
    };
  }

  // Default provider
  if (env.DEFAULT_PAYMENT_PROVIDER) {
    c.payments.default_provider = env.DEFAULT_PAYMENT_PROVIDER;
  }

  // Agent metadata
  if (env.AGENT_NAME) c.agent = { ...c.agent, name: env.AGENT_NAME };
  if (env.AGENT_EMAIL) c.agent = { ...c.agent, email: env.AGENT_EMAIL };
  if (env.AGENT_OWNER) c.agent = { ...c.agent, owner: env.AGENT_OWNER };
  if (env.AGENT_CURRENCY) c.agent = { ...c.agent, currency: env.AGENT_CURRENCY };

  return c;
}

/**
 * Saves config object to ~/.cashclaw/config.json.
 */
export async function saveConfig(config) {
  await ensureConfigDir();
  const configPath = getConfigPath();
  await fs.writeFile(configPath, JSON.stringify(config, null, 2), 'utf-8');
  return configPath;
}

/**
 * Deep merge: target is base, source overrides.
 */
function deepMerge(target, source) {
  const result = { ...target };
  for (const key of Object.keys(source)) {
    if (
      source[key] &&
      typeof source[key] === 'object' &&
      !Array.isArray(source[key]) &&
      target[key] &&
      typeof target[key] === 'object' &&
      !Array.isArray(target[key])
    ) {
      result[key] = deepMerge(target[key], source[key]);
    } else {
      result[key] = source[key];
    }
  }
  return result;
}
