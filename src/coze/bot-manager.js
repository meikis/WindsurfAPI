import { randomUUID } from 'crypto';
import { createCozePlusClient } from './plus.js';
import { config, log } from '../config.js';
import { registerDynamicModel, unregisterDynamicModel } from '../models.js';

const cozePlusBots = new Map();

function generateId() {
  return `coze_plus_${Date.now()}_${randomUUID().split('-')[0]}`;
}

function sanitizeModelKey(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .substring(0, 50);
}

export async function addCozePlusBot(botData, cozePlusToken = null) {
  const client = createCozePlusClient();
  if (cozePlusToken) {
    client.setToken(cozePlusToken);
  } else if (config.cozePlusToken) {
    client.setToken(config.cozePlusToken);
  }

  const token = cozePlusToken || config.cozePlusToken;
  if (!token) {
    throw new Error('Coze Plus API token is required');
  }

  try {
    const response = await client.createBot(botData);

    if (response.body.code !== 0) {
      throw new Error(`Failed to create bot: ${response.body.msg}`);
    }

    const botId = response.body.data?.id;
    if (!botId) {
      throw new Error('No bot ID returned from Coze Plus');
    }

    const bot = {
      id: generateId(),
      externalId: String(botId),
      name: botData.name,
      description: botData.description || '',
      provider: 'coze_plus',
      modelConf: botData.model_conf,
      prompt: botData.prompt,
      status: 'created',
      createdAt: Date.now(),
      token: token,
    };

    cozePlusBots.set(bot.id, bot);

    log.info(`Coze Plus bot created: ${bot.id} (external: ${bot.externalId})`);

    return bot;
  } catch (err) {
    log.error('Failed to create Coze Plus bot:', err.message);
    throw err;
  }
}

export async function registerExistingCozePlusBot(externalId, name, token = null, metadata = {}) {
  const actualToken = token || config.cozePlusToken;
  if (!actualToken) {
    throw new Error('Coze Plus API token is required');
  }

  const bot = {
    id: generateId(),
    externalId: String(externalId),
    name: name || `Coze Bot ${externalId}`,
    description: metadata.description || '',
    provider: 'coze_plus',
    modelConf: metadata.modelConf,
    prompt: metadata.prompt,
    status: 'registered',
    createdAt: Date.now(),
    token: actualToken,
  };

  cozePlusBots.set(bot.id, bot);

  const modelKey = sanitizeModelKey(bot.name);
  registerDynamicModel(modelKey, {
    name: bot.name,
    provider: 'coze_plus',
    botId: bot.externalId,
    botToken: bot.token,
    description: bot.description,
  });

  log.info(`Coze Plus bot registered: ${bot.id} (external: ${bot.externalId}, model: ${modelKey})`);

  return bot;
}

export function getCozePlusBot(id) {
  return cozePlusBots.get(id);
}

export function getCozePlusBotByExternalId(externalId) {
  for (const bot of cozePlusBots.values()) {
    if (bot.externalId === String(externalId)) {
      return bot;
    }
  }
  return null;
}

export function getCozePlusBotList() {
  return Array.from(cozePlusBots.values());
}

export function getCozePlusBotCount() {
  return cozePlusBots.size;
}

export async function updateCozePlusBot(id, updates) {
  const bot = cozePlusBots.get(id);
  if (!bot) {
    return null;
  }

  const client = createCozePlusClient();
  client.setToken(bot.token);

  try {
    const response = await client.updateBot(bot.externalId, updates);

    if (response.body.code !== 0) {
      throw new Error(`Failed to update bot: ${response.body.msg}`);
    }

    if (updates.name !== undefined) bot.name = updates.name;
    if (updates.description !== undefined) bot.description = updates.description;
    if (updates.prompt !== undefined) bot.prompt = updates.prompt;
    if (updates.model_conf !== undefined) bot.modelConf = updates.model_conf;

    cozePlusBots.set(id, bot);

    log.info(`Coze Plus bot updated: ${id}`);

    return bot;
  } catch (err) {
    log.error('Failed to update Coze Plus bot:', err.message);
    throw err;
  }
}

export async function deleteCozePlusBot(id) {
  const bot = cozePlusBots.get(id);
  if (!bot) {
    return false;
  }

  const modelKey = sanitizeModelKey(bot.name);

  try {
    const client = createCozePlusClient();
    client.setToken(bot.token);
    await client.deleteBot(bot.externalId);
  } catch (err) {
    log.warn('Failed to delete bot from Coze Plus API:', err.message);
  }

  cozePlusBots.delete(id);
  unregisterDynamicModel(modelKey);

  log.info(`Coze Plus bot deleted: ${id}`);
  return true;
}

export async function publishCozePlusBot(id) {
  const bot = cozePlusBots.get(id);
  if (!bot) {
    throw new Error('Bot not found');
  }

  const client = createCozePlusClient();
  client.setToken(bot.token);

  try {
    const response = await client.publishBot(bot.externalId);

    if (response.body.code !== 0) {
      throw new Error(`Failed to publish bot: ${response.body.msg}`);
    }

    bot.status = 'published';
    cozePlusBots.set(id, bot);

    log.info(`Coze Plus bot published: ${id}`);

    return bot;
  } catch (err) {
    log.error('Failed to publish Coze Plus bot:', err.message);
    throw err;
  }
}

export async function syncCozePlusBots(cozePlusToken = null) {
  const actualToken = cozePlusToken || config.cozePlusToken;
  if (!actualToken) {
    log.warn('No Coze Plus token configured for sync');
    return [];
  }

  const client = createCozePlusClient();
  client.setToken(actualToken);

  try {
    const response = await client.getBotList();

    if (response.body.code !== 0) {
      throw new Error(`Failed to get bot list: ${response.body.msg}`);
    }

    const bots = response.body.data || [];
    const synced = [];

    for (const botData of bots) {
      let bot = getCozePlusBotByExternalId(botData.id);
      if (!bot) {
        bot = {
          id: generateId(),
          externalId: String(botData.id),
          name: botData.name,
          description: botData.description || '',
          provider: 'coze_plus',
          modelConf: botData.model_conf,
          prompt: botData.prompt,
          status: botData.published ? 'published' : 'draft',
          createdAt: Date.now(),
          token: actualToken,
        };
        cozePlusBots.set(bot.id, bot);
      }
      synced.push(bot);
    }

    log.info(`Synced ${synced.length} Coze Plus bots`);

    return synced;
  } catch (err) {
    log.error('Failed to sync Coze Plus bots:', err.message);
    throw err;
  }
}

export function isCozePlusConfigured() {
  return !!(config.cozePlusToken);
}

export function isCozePlusBotRegistered(botId) {
  return cozePlusBots.has(botId) || cozePlusBots.values().some(b => b.externalId === String(botId));
}

export function getCozePlusBotForModel(modelKey) {
  return getCozePlusBotByExternalId(modelKey) || null;
}
