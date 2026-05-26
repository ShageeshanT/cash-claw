import fs from 'fs-extra';
import path from 'path';
import { randomUUID } from 'crypto';
import { getConfigDir, ensureConfigDir } from '../../cli/utils/config.js';

function storePath() {
  return path.join(getConfigDir(), 'checkouts.json');
}

async function readAll() {
  await ensureConfigDir();
  const p = storePath();
  if (!(await fs.pathExists(p))) return {};
  try {
    return JSON.parse(await fs.readFile(p, 'utf-8'));
  } catch {
    return {};
  }
}

async function writeAll(data) {
  await ensureConfigDir();
  await fs.writeFile(storePath(), JSON.stringify(data, null, 2), 'utf-8');
}

export async function createIntent({ amount, currency, description, customer_email }) {
  const id = `co_${randomUUID().replace(/-/g, '').slice(0, 18)}`;
  const intent = {
    id,
    amount: Number(amount),
    currency: (currency || 'USD').toUpperCase(),
    description: description || 'CashClaw Service',
    customer_email: customer_email || null,
    status: 'pending',
    provider: null,
    provider_ref: null,
    created_at: new Date().toISOString(),
    paid_at: null,
  };
  const all = await readAll();
  all[id] = intent;
  await writeAll(all);
  return intent;
}

export async function getIntent(id) {
  const all = await readAll();
  return all[id] || null;
}

export async function updateIntent(id, patch) {
  const all = await readAll();
  if (!all[id]) return null;
  all[id] = { ...all[id], ...patch };
  await writeAll(all);
  return all[id];
}

export async function listIntents() {
  const all = await readAll();
  return Object.values(all).sort((a, b) => b.created_at.localeCompare(a.created_at));
}
