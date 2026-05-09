import { randomUUID } from 'crypto';
import { createCozeClient, createCozeClient as createClient } from './client.js';
import { config, log } from '../config.js';

const cozeAccounts = new Map();

function generateId() {
  return `coze_${Date.now()}_${randomUUID().split('-')[0]}`;
}

export async function addCozeAccount(token, options = {}) {
  if (!token) {
    throw new Error('Coze API token is required');
  }

  const client = createClient(token);

  const account = {
    id: generateId(),
    type: 'coze',
    token: token,
    label: options.label || `Coze Account ${cozeAccounts.size + 1}`,
    status: 'active',
    addedAt: Date.now(),
    metadata: {
      botIds: options.botIds || [],
    },
    rateLimit: {
      requestsPerMinute: options.requestsPerMinute || 60,
      requestsPerDay: options.requestsPerDay || 10000,
    },
  };

  cozeAccounts.set(account.id, account);

  log.info(`Coze account added: ${account.id} (${account.label})`);

  return account;
}

export function getCozeAccount(id) {
  return cozeAccounts.get(id);
}

export function getCozeAccountByToken(token) {
  for (const account of cozeAccounts.values()) {
    if (account.token === token) {
      return account;
    }
  }
  return null;
}

export function getCozeAccountList() {
  return Array.from(cozeAccounts.values());
}

export function getCozeAccountCount() {
  return cozeAccounts.size;
}

export function isCozeAuthenticated() {
  return cozeAccounts.size > 0;
}

export function removeCozeAccount(id) {
  const account = cozeAccounts.get(id);
  if (account) {
    cozeAccounts.delete(id);
    log.info(`Coze account removed: ${id}`);
    return true;
  }
  return false;
}

export function updateCozeAccount(id, updates) {
  const account = cozeAccounts.get(id);
  if (!account) {
    return null;
  }

  if (updates.label !== undefined) account.label = updates.label;
  if (updates.status !== undefined) account.status = updates.status;
  if (updates.token !== undefined) account.token = updates.token;
  if (updates.botIds !== undefined) account.metadata.botIds = updates.botIds;

  cozeAccounts.set(id, account);
  return account;
}

export function getAvailableCozeAccount() {
  const accounts = Array.from(cozeAccounts.values()).filter(a => a.status === 'active');
  if (accounts.length === 0) return null;
  return accounts[0];
}

export function validateCozeToken(token) {
  return createClient(token);
}
