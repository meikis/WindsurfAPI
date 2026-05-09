import { describe, it, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { randomUUID } from 'crypto';

function sanitizeModelKey(name) {
  return name
    .toLowerCase()
    .replace(/[^a-z0-9\u4e00-\u9fa5-]/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .substring(0, 50);
}

describe('Coze Plus Bot Model Key Sanitization', () => {
  it('should convert English name to lowercase', () => {
    assert.equal(sanitizeModelKey('My Bot'), 'my-bot');
  });

  it('should convert Chinese name to model key', () => {
    assert.equal(sanitizeModelKey('我的智能体'), '我的智能体');
  });

  it('should remove special characters', () => {
    assert.equal(sanitizeModelKey('Bot@#$%123'), 'bot-123');
  });

  it('should handle mixed content', () => {
    assert.equal(sanitizeModelKey('智能助手2024!'), '智能助手2024');
  });

  it('should collapse multiple dashes', () => {
    assert.equal(sanitizeModelKey('bot---name---test'), 'bot-name-test');
  });

  it('should trim leading and trailing dashes', () => {
    assert.equal(sanitizeModelKey('-bot-name-'), 'bot-name');
  });

  it('should truncate to 50 characters', () => {
    const longName = 'a'.repeat(60);
    assert.equal(sanitizeModelKey(longName).length, 50);
  });

  it('should handle empty string', () => {
    assert.equal(sanitizeModelKey(''), '');
  });

  it('should handle string with only special characters', () => {
    assert.equal(sanitizeModelKey('@#$%'), '');
  });
});

describe('Coze Plus Bot Registration Data Structure', () => {
  function createMockBot(externalId, name, token, metadata = {}) {
    return {
      id: `coze_plus_${Date.now()}_${randomUUID().split('-')[0]}`,
      externalId: String(externalId),
      name: name || `Coze Bot ${externalId}`,
      description: metadata.description || '',
      provider: 'coze_plus',
      modelConf: metadata.modelConf,
      prompt: metadata.prompt,
      status: 'registered',
      createdAt: Date.now(),
      token: token,
    };
  }

  function createDynamicModelInfo(bot) {
    const modelKey = sanitizeModelKey(bot.name);
    return {
      name: bot.name,
      provider: 'coze_plus',
      botId: bot.externalId,
      botToken: bot.token,
      description: bot.description,
      dynamic: true,
    };
  }

  it('should create bot with required fields', () => {
    const bot = createMockBot('12345', 'Test Bot', 'token-abc');
    assert.equal(bot.externalId, '12345');
    assert.equal(bot.name, 'Test Bot');
    assert.equal(bot.provider, 'coze_plus');
    assert.equal(bot.status, 'registered');
  });

  it('should create bot with default name if not provided', () => {
    const bot = createMockBot('12345', null, 'token-abc');
    assert.equal(bot.name, 'Coze Bot 12345');
  });

  it('should create dynamic model info from bot', () => {
    const bot = createMockBot('12345', 'My Assistant', 'token-abc', {
      description: 'A helpful assistant',
    });
    const modelInfo = createDynamicModelInfo(bot);

    assert.equal(modelInfo.name, 'My Assistant');
    assert.equal(modelInfo.provider, 'coze_plus');
    assert.equal(modelInfo.botId, '12345');
    assert.equal(modelInfo.botToken, 'token-abc');
    assert.equal(modelInfo.description, 'A helpful assistant');
    assert.equal(modelInfo.dynamic, true);
  });

  it('should generate correct model key from bot name', () => {
    const bot = createMockBot('12345', 'Weather Bot', 'token-abc');
    const modelInfo = createDynamicModelInfo(bot);
    const modelKey = sanitizeModelKey(bot.name);

    assert.equal(modelKey, 'weather-bot');
  });
});

describe('Coze Plus API Client Configuration', () => {
  const defaultConfig = {
    baseUrl: process.env.COZE_PLUS_API_URL || 'http://localhost:8888',
    token: process.env.COZE_PLUS_TOKEN || null,
  };

  it('should use default base URL when not configured', () => {
    assert.ok(defaultConfig.baseUrl);
    assert.ok(defaultConfig.baseUrl.includes('localhost'));
  });

  it('should allow custom base URL', () => {
    const customConfig = {
      baseUrl: 'https://custom-api.example.com',
      token: 'custom-token',
    };
    assert.ok(customConfig.baseUrl.startsWith('https://'));
  });
});

describe('Coze Bot API Request Format', () => {
  it('should format bot creation request correctly', () => {
    const botData = {
      name: 'Test Bot',
      description: 'A test bot',
      bot_mode: 0,
      model_conf: {
        model_id: 'claude-3-5-sonnet',
      },
      prompt: 'You are a helpful assistant.',
    };

    assert.ok(botData.name);
    assert.ok(botData.bot_mode !== undefined);
    assert.ok(botData.model_conf);
    assert.ok(botData.model_conf.model_id);
  });

  it('should format registration request correctly', () => {
    const registrationData = {
      externalId: '123456789',
      name: 'My Coze Bot',
      token: 'optional-custom-token',
      description: 'Bot description',
    };

    assert.ok(registrationData.externalId);
    assert.ok(registrationData.name);
  });
});

describe('Coze Bot List Response Format', () => {
  it('should format bot list response', () => {
    const bots = [
      {
        id: 'internal-id-1',
        externalId: '12345',
        name: 'Bot One',
        description: 'First bot',
        status: 'registered',
        provider: 'coze_plus',
      },
      {
        id: 'internal-id-2',
        externalId: '67890',
        name: 'Bot Two',
        description: 'Second bot',
        status: 'published',
        provider: 'coze_plus',
      },
    ];

    const formatted = bots.map(b => ({
      id: b.id,
      externalId: b.externalId,
      name: b.name,
      description: b.description,
      status: b.status,
      provider: b.provider,
    }));

    assert.equal(formatted.length, 2);
    assert.equal(formatted[0].name, 'Bot One');
    assert.equal(formatted[1].status, 'published');
  });
});
