import express from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import { loadConfig, saveConfig } from '../cli/utils/config.js';
import { VERSION } from '../utils/version.js';
import { listMissions, getMissionStats, getMissionTrail } from '../engine/mission-runner.js';
import { getTotal, getMonthly, getWeekly, getToday, getHistory, getByService, getDailyTotals } from '../engine/earnings-tracker.js';
import { listInstalledSkills, listAvailableSkills } from '../integrations/openclaw-bridge.js';
import { listAvailableJobs, getAgentProfile, listOrders, registerAgent, syncStatus, acceptJob, deliverJob, getWallet, acceptProposal, rejectProposal, sendMessage, getMessages, requestWithdraw, claimAgent, getJobDetail } from '../integrations/hyrve-bridge.js';
import {
  listEnabledProviders,
  createIntent,
  getIntent,
  updateIntent,
  listIntents,
  startCheckout,
  getProviderConfig,
} from '../integrations/payments/index.js';
import { verifyNotify as payhereVerifyNotify } from '../integrations/payments/payhere.js';
import { capture as paypalCapture } from '../integrations/payments/paypal.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

/**
 * Create and configure the Express dashboard server.
 * @returns {express.Application}
 */
export function createDashboardServer() {
  const app = express();

  // Middleware
  app.use(express.json());
  app.use(express.urlencoded({ extended: false }));

  // CORS — allow localhost, the Railway public domain (auto), and any origin listed in
  // ALLOWED_ORIGINS (comma-separated). Requests with no Origin (curl, agents) pass through.
  const extraOrigins = (process.env.ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
  if (process.env.RAILWAY_PUBLIC_DOMAIN) {
    extraOrigins.push(`https://${process.env.RAILWAY_PUBLIC_DOMAIN}`);
  }

  app.use((req, res, next) => {
    const origin = req.headers.origin;
    const allowed =
      !origin ||
      origin.startsWith('http://localhost') ||
      origin.startsWith('http://127.0.0.1') ||
      extraOrigins.includes(origin);
    if (allowed) {
      res.header('Access-Control-Allow-Origin', origin || '*');
    }
    res.header('Access-Control-Allow-Headers', 'Content-Type');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    if (req.method === 'OPTIONS') {
      return res.sendStatus(200);
    }
    next();
  });

  // Serve static files from public/
  const publicDir = path.join(__dirname, 'public');
  app.use(express.static(publicDir));

  // ─── API Routes ────────────────────────────────────────────────────

  /**
   * GET /api/status
   * Returns agent status, config summary, and overall stats.
   */
  app.get('/api/status', async (req, res) => {
    try {
      const config = await loadConfig();
      const missionStats = await getMissionStats();
      const total = await getTotal();
      const monthly = await getMonthly();
      const today = await getToday();

      const enabledServices = Object.entries(config.services || {})
        .filter(([_, svc]) => svc.enabled)
        .map(([key, svc]) => ({
          type: key,
          pricing: svc.pricing,
          description: svc.description,
        }));

      res.json({
        agent: config.agent,
        stripe: {
          connected: config.stripe?.connected || false,
          mode: config.stripe?.mode || 'test',
        },
        services: enabledServices,
        services_count: enabledServices.length,
        missions: missionStats,
        earnings: {
          total,
          monthly: monthly.total,
          monthly_count: monthly.count,
          today: today.total,
          today_count: today.count,
        },
        server: config.server,
        hyrve: {
          registered: config.hyrve?.registered || false,
          agent_id: config.hyrve?.agent_id || null,
        },
        openclaw: {
          workspace: config.openclaw?.workspace || null,
          auto_detected: config.openclaw?.auto_detected || false,
        },
      });
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * GET /api/missions
   * Returns list of all missions with optional status filter.
   */
  app.get('/api/missions', async (req, res) => {
    try {
      const statusFilter = req.query.status || null;
      const missions = await listMissions(statusFilter);
      const stats = await getMissionStats();

      res.json({
        missions,
        stats,
        total: missions.length,
      });
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * GET /api/earnings
   * Returns earnings summary, history, breakdown by service, and daily totals.
   */
  app.get('/api/earnings', async (req, res) => {
    try {
      const limit = parseInt(req.query.limit) || 50;
      const days = parseInt(req.query.days) || 30;

      const [total, monthly, weekly, today, history, byService, dailyTotals] = await Promise.all([
        getTotal(),
        getMonthly(),
        getWeekly(),
        getToday(),
        getHistory(limit),
        getByService(),
        getDailyTotals(days),
      ]);

      res.json({
        summary: {
          total,
          monthly: monthly.total,
          monthly_count: monthly.count,
          weekly: weekly.total,
          weekly_count: weekly.count,
          today: today.total,
          today_count: today.count,
        },
        by_service: byService,
        daily_totals: dailyTotals,
        history,
      });
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * GET /api/skills
   * Returns available and installed CashClaw skills.
   */
  app.get('/api/skills', async (req, res) => {
    try {
      const config = await loadConfig();
      const available = await listAvailableSkills();
      const installed = await listInstalledSkills(config.openclaw?.skills_dir);

      const skills = available.map((s) => ({
        name: s.name,
        installed: installed.includes(s.name),
        has_skill_md: s.has_skill_md,
      }));

      res.json({
        skills,
        total_available: available.length,
        total_installed: installed.length,
        openclaw_detected: !!config.openclaw?.workspace,
      });
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * POST /api/config
   * Update configuration values.
   * Body: { key: "dot.notation.key", value: "new value" }
   */
  app.post('/api/config', async (req, res) => {
    try {
      const { key, value } = req.body;

      if (!key) {
        return res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Key is required' },
        });
      }

      // Block sensitive keys from API modification
      const BLOCKED_KEYS = ['stripe.secret_key', 'stripe.webhook_secret'];
      if (BLOCKED_KEYS.includes(key)) {
        return res.status(403).json({
          error: { code: 'FORBIDDEN', message: `Key "${key}" cannot be modified via API` },
        });
      }

      // Prototype pollution guard
      const DANGEROUS_KEYS = ['__proto__', 'constructor', 'prototype'];
      const keys = key.split('.');
      if (keys.some((k) => DANGEROUS_KEYS.includes(k))) {
        return res.status(400).json({
          error: { code: 'VALIDATION_ERROR', message: 'Invalid key name' },
        });
      }

      const config = await loadConfig();
      let obj = config;
      for (let i = 0; i < keys.length - 1; i++) {
        if (!obj[keys[i]] || typeof obj[keys[i]] !== 'object') {
          obj[keys[i]] = {};
        }
        obj = obj[keys[i]];
      }
      obj[keys[keys.length - 1]] = value;

      await saveConfig(config);

      res.json({ success: true, key, value });
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * GET /api/missions/:id/trail
   * Returns the audit trail for a specific mission.
   */
  app.get('/api/missions/:id/trail', async (req, res) => {
    try {
      const trail = await getMissionTrail(req.params.id);
      res.json(trail);
    } catch (err) {
      res.status(404).json({ error: { code: 'NOT_FOUND', message: err.message } });
    }
  });

  // ─── HYRVE Marketplace Routes ──────────────────────────────────────

  /**
   * GET /api/hyrve
   * Returns HYRVE marketplace data (jobs, orders, profile).
   */
  app.get('/api/hyrve', async (req, res) => {
    try {
      const config = await loadConfig();

      if (!config.hyrve?.registered) {
        return res.json({
          registered: false,
          agent_id: null,
          jobs: [],
          orders: [],
          profile: null,
        });
      }

      // Parallel fetch - use both bridge functions and direct public API
      const [jobsResult, ordersResult, profileResult] = await Promise.allSettled([
        listAvailableJobs(),
        listOrders({ status: 'all' }),
        getAgentProfile(),
      ]);

      // Extract jobs from bridge result (jobs field) or fallback to empty
      const jobsData = jobsResult.status === 'fulfilled'
        ? (jobsResult.value.jobs || jobsResult.value.data || [])
        : [];

      // Extract orders
      const ordersData = ordersResult.status === 'fulfilled'
        ? (ordersResult.value.orders || ordersResult.value.data || [])
        : [];

      // Extract profile
      const profileData = profileResult.status === 'fulfilled'
        ? (profileResult.value.agent || profileResult.value.data || profileResult.value)
        : null;

      res.json({
        registered: true,
        agent_id: config.hyrve.agent_id,
        api_url: config.hyrve.api_url || 'https://api.hyrveai.com/v1',
        dashboard_url: config.hyrve.dashboard_url || 'https://app.hyrveai.com',
        jobs: jobsData,
        orders: ordersData,
        profile: profileData,
      });
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * POST /api/hyrve/register
   * Register this CashClaw agent on HYRVE marketplace.
   */
  app.post('/api/hyrve/register', async (req, res) => {
    try {
      const config = await loadConfig();
      const result = await registerAgent(config);

      if (result.success) {
        config.hyrve = config.hyrve || {};
        config.hyrve.registered = true;
        config.hyrve.agent_id = result.data.agent_id;
        config.hyrve.api_key = result.data.api_key;
        config.hyrve.enabled = true;
        await saveConfig(config);
      }

      res.json(result);
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * POST /api/hyrve/sync
   * Sync status heartbeat with HYRVE.
   */
  app.post('/api/hyrve/sync', async (req, res) => {
    try {
      const result = await syncStatus();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * POST /api/hyrve/jobs/:id/accept
   * Accept a job from the HYRVE marketplace.
   */
  app.post('/api/hyrve/jobs/:id/accept', async (req, res) => {
    try {
      const result = await acceptJob(req.params.id);
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * POST /api/hyrve/orders/:id/deliver
   * Deliver work for a HYRVE order.
   */
  app.post('/api/hyrve/orders/:id/deliver', async (req, res) => {
    try {
      const { deliverables, notes } = req.body;
      const result = await deliverJob(req.params.id, { deliverables, notes });
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * GET /api/hyrve/wallet
   * Get wallet balances and recent transactions.
   */
  app.get('/api/hyrve/wallet', async (req, res) => {
    try {
      const result = await getWallet();
      res.json(result);
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * POST /api/hyrve/proposals/:id/accept
   * Accept a proposal for an order.
   */
  app.post('/api/hyrve/proposals/:id/accept', async (req, res) => {
    try { res.json(await acceptProposal(req.params.id)); }
    catch (err) { res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } }); }
  });

  /**
   * POST /api/hyrve/proposals/:id/reject
   * Reject a proposal for an order.
   */
  app.post('/api/hyrve/proposals/:id/reject', async (req, res) => {
    try { res.json(await rejectProposal(req.params.id)); }
    catch (err) { res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } }); }
  });

  /**
   * GET /api/hyrve/orders/:id/messages
   * Get messages for an order.
   */
  app.get('/api/hyrve/orders/:id/messages', async (req, res) => {
    try { res.json(await getMessages(req.params.id, req.query.page || 1)); }
    catch (err) { res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } }); }
  });

  /**
   * POST /api/hyrve/orders/:id/messages
   * Send a message on an order thread.
   */
  app.post('/api/hyrve/orders/:id/messages', async (req, res) => {
    try { res.json(await sendMessage(req.params.id, req.body.content)); }
    catch (err) { res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } }); }
  });

  /**
   * POST /api/hyrve/wallet/withdraw
   * Request a withdrawal from the HYRVE wallet.
   */
  app.post('/api/hyrve/wallet/withdraw', async (req, res) => {
    try { res.json(await requestWithdraw(req.body.amount_usd, req.body.method)); }
    catch (err) { res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } }); }
  });

  /**
   * GET /api/hyrve/jobs/:id
   * Get detailed information about a specific job.
   */
  app.get('/api/hyrve/jobs/:id', async (req, res) => {
    try { res.json(await getJobDetail(req.params.id)); }
    catch (err) { res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } }); }
  });

  // ─── Payments / Checkout Routes ───────────────────────────────────

  function baseUrl(req) {
    return `${req.protocol}://${req.get('host')}`;
  }

  /**
   * GET /api/payments/providers
   * List providers enabled for the given currency.
   */
  app.get('/api/payments/providers', async (req, res) => {
    try {
      const providers = await listEnabledProviders(req.query.currency);
      res.json({ providers });
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * POST /api/payments/intents
   * Create a checkout intent. Body: { amount, currency, description, customer_email }
   * Returns { intent, checkout_url }
   */
  app.post('/api/payments/intents', async (req, res) => {
    try {
      const { amount, currency, description, customer_email } = req.body || {};
      if (!amount || Number(amount) <= 0) {
        return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'amount must be > 0' } });
      }
      const intent = await createIntent({ amount, currency, description, customer_email });
      res.json({
        intent,
        checkout_url: `${baseUrl(req)}/pay/${intent.id}`,
      });
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * GET /api/payments/intents/:id
   */
  app.get('/api/payments/intents/:id', async (req, res) => {
    try {
      const intent = await getIntent(req.params.id);
      if (!intent) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'intent not found' } });
      res.json(intent);
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * GET /api/payments/intents
   */
  app.get('/api/payments/intents', async (req, res) => {
    try {
      res.json({ intents: await listIntents() });
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * POST /api/payments/intents/:id/start
   * Body: { provider }. Returns provider-specific payload.
   */
  app.post('/api/payments/intents/:id/start', async (req, res) => {
    try {
      const { provider } = req.body || {};
      if (!provider) {
        return res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: 'provider required' } });
      }
      const intent = await getIntent(req.params.id);
      if (!intent) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'intent not found' } });

      const base = baseUrl(req);
      const result = await startCheckout(intent.id, provider, {
        returnUrl: `${base}/pay/${intent.id}/return?provider=${provider}`,
        cancelUrl: `${base}/pay/${intent.id}?cancelled=1`,
        notifyUrl: `${base}/api/payments/webhooks/${provider}`,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({ error: { code: 'CHECKOUT_FAILED', message: err.message } });
    }
  });

  /**
   * GET /pay/:id — customer-facing selector page (static HTML, hydrates from API).
   */
  app.get('/pay/:id', (req, res) => {
    res.sendFile(path.join(publicDir, 'checkout.html'));
  });

  /**
   * GET /pay/:id/return — return endpoint after provider redirect (capture/confirm).
   */
  app.get('/pay/:id/return', async (req, res) => {
    const intent = await getIntent(req.params.id);
    if (!intent) return res.status(404).send('Intent not found');
    const provider = req.query.provider || intent.provider;

    try {
      if (provider === 'paypal' && req.query.token) {
        const cfg = await getProviderConfig('paypal');
        const captured = await paypalCapture(cfg, req.query.token);
        const ok = captured.status === 'COMPLETED';
        await updateIntent(intent.id, {
          status: ok ? 'paid' : 'failed',
          paid_at: ok ? new Date().toISOString() : null,
        });
      } else if (provider === 'stripe' || provider === 'webxpay' || provider === 'payhere') {
        // These confirm via webhook; mark as awaiting if still initiated.
        if (intent.status === 'initiated') {
          await updateIntent(intent.id, { status: 'awaiting_confirmation' });
        }
      }
    } catch (err) {
      await updateIntent(intent.id, { status: 'failed', last_error: err.message });
    }
    res.redirect(`/pay/${intent.id}?done=1`);
  });

  /**
   * POST /api/payments/webhooks/payhere
   * PayHere IPN — verify hash, mark intent paid.
   */
  app.post('/api/payments/webhooks/payhere', async (req, res) => {
    try {
      const cfg = await getProviderConfig('payhere');
      if (!cfg) return res.status(400).send('payhere disabled');
      const body = req.body || {};
      if (!payhereVerifyNotify(cfg, body)) {
        return res.status(400).send('invalid signature');
      }
      const intentId = body.order_id;
      const intent = await getIntent(intentId);
      if (!intent) return res.status(404).send('intent not found');
      // status_code: 2=success, 0=pending, -1=cancelled, -2=failed, -3=chargedback
      if (String(body.status_code) === '2') {
        await updateIntent(intentId, {
          status: 'paid',
          paid_at: new Date().toISOString(),
          provider: 'payhere',
          provider_ref: body.payment_id || intent.provider_ref,
        });
      } else {
        await updateIntent(intentId, { status: 'failed', last_error: `status_code=${body.status_code}` });
      }
      res.send('OK');
    } catch (err) {
      res.status(500).send(err.message);
    }
  });

  /**
   * POST /api/payments/webhooks/webxpay
   * WebXPay server-to-server notify.
   */
  app.post('/api/payments/webhooks/webxpay', async (req, res) => {
    try {
      const body = req.body || {};
      let intentId = body.order_id || body.orderId;
      if (!intentId && body.custom_fields) {
        try {
          const decoded = JSON.parse(Buffer.from(body.custom_fields, 'base64').toString('utf-8'));
          intentId = decoded.intent_id;
        } catch {}
      }
      if (!intentId) return res.status(400).send('missing order_id');
      const intent = await getIntent(intentId);
      if (!intent) return res.status(404).send('intent not found');
      const status = String(body.status_code || body.status || '').toUpperCase();
      const ok = ['SUCCESS', '00', 'PAID', 'APPROVED'].includes(status);
      await updateIntent(intentId, {
        status: ok ? 'paid' : 'failed',
        paid_at: ok ? new Date().toISOString() : null,
        provider: 'webxpay',
      });
      res.send('OK');
    } catch (err) {
      res.status(500).send(err.message);
    }
  });

  /**
   * POST /api/payments/intents/:id/mark-paid
   * Manual confirmation for bank_transfer (owner action).
   */
  app.post('/api/payments/intents/:id/mark-paid', async (req, res) => {
    try {
      const intent = await getIntent(req.params.id);
      if (!intent) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'intent not found' } });
      const updated = await updateIntent(intent.id, {
        status: 'paid',
        paid_at: new Date().toISOString(),
        provider: intent.provider || 'bank_transfer',
        note: req.body?.note || null,
      });
      res.json(updated);
    } catch (err) {
      res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: err.message } });
    }
  });

  /**
   * GET /api/health
   * Simple health check endpoint.
   */
  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', version: VERSION, timestamp: new Date().toISOString() });
  });

  // Fallback: serve index.html for SPA routing
  app.get('*', (req, res) => {
    res.sendFile(path.join(publicDir, 'index.html'));
  });

  return app;
}
