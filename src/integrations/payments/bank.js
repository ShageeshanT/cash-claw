export const id = 'bank_transfer';

export function supports(cfg, currency) {
  if (!cfg?.enabled) return false;
  if (!cfg.account_number || !cfg.account_name) return false;
  if (!currency) return true;
  const list = (cfg.currencies || []).map((c) => c.toUpperCase());
  return list.length === 0 || list.includes(currency.toUpperCase());
}

export async function createCheckout(cfg, intent) {
  const details = {
    account_name: cfg.account_name,
    account_number: cfg.account_number,
    bank: cfg.bank || '',
    branch: cfg.branch || '',
    swift: cfg.swift || '',
    reference: intent.id,
    instructions: cfg.instructions || '',
  };
  return {
    type: 'instructions',
    details,
    provider_ref: intent.id,
  };
}
