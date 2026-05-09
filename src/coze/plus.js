import http from 'http';
import https from 'https';
import { URL } from 'url';
import { config, log } from '../config.js';

export class CozePlusClient {
  constructor(options = {}) {
    this.baseUrl = options.baseUrl || process.env.COZE_PLUS_API_URL || 'http://localhost:8888';
    this.token = options.token || null;
  }

  setToken(token) {
    this.token = token;
  }

  async request(method, path, body = null, options = {}) {
    const { timeout = 60000, queryParams = {} } = options;
    const url = new URL(`${this.baseUrl}${path}`);

    for (const [key, value] of Object.entries(queryParams)) {
      if (value !== undefined && value !== null) {
        url.searchParams.set(key, String(value));
      }
    }

    const isHttps = url.protocol === 'https:';
    const clientModule = isHttps ? https : http;

    return new Promise((resolve, reject) => {
      const headers = {
        'Content-Type': 'application/json',
      };

      if (this.token) {
        headers['Authorization'] = `Bearer ${this.token}`;
      }

      const requestOptions = {
        hostname: url.hostname,
        port: url.port || (isHttps ? 443 : 80),
        path: url.pathname + url.search,
        method: method,
        headers: headers,
        timeout: timeout,
      };

      const req = clientModule.request(requestOptions, (res) => {
        const chunks = [];
        res.on('data', (chunk) => chunks.push(chunk));
        res.on('end', () => {
          const data = Buffer.concat(chunks).toString('utf-8');
          try {
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: JSON.parse(data),
            });
          } catch {
            resolve({
              status: res.statusCode,
              headers: res.headers,
              body: data,
            });
          }
        });
      });

      req.on('error', reject);
      req.on('timeout', () => reject(new Error('Request timeout')));

      if (body) {
        req.write(JSON.stringify(body));
      }
      req.end();
    });
  }

  async login(email, password) {
    const response = await this.request('POST', '/passport/web/email/login/', {
      email,
      password,
    });

    if (response.body.code === 0 && response.body.data?.token) {
      this.setToken(response.body.data.token);
    }

    return response;
  }

  async getBotList(queryParams = {}) {
    return this.request('GET', '/api/draftbot/list', null, { queryParams });
  }

  async getBot(botId) {
    return this.request('GET', `/api/draftbot/get/${botId}`);
  }

  async createBot(data) {
    const botData = {
      name: data.name || 'New Bot',
      description: data.description || '',
      bot_mode: data.bot_mode || 0,
      model_conf: data.model_conf || {
        model_id: data.model_id || 'default',
      },
    };

    if (data.prompt) {
      botData.prompt = data.prompt;
    }

    if (data.avatar) {
      botData.avatar = data.avatar;
    }

    if (data.welcome_msg) {
      botData.welcome_msg = data.welcome_msg;
    }

    if (data.plugin_ids) {
      botData.plugin_ids = data.plugin_ids;
    }

    if (data.knowledge_ids) {
      botData.knowledge_ids = data.knowledge_ids;
    }

    return this.request('POST', '/api/draftbot/create', botData);
  }

  async updateBot(botId, data) {
    const updateData = {
      bot_id: botId,
    };

    if (data.name !== undefined) updateData.name = data.name;
    if (data.description !== undefined) updateData.description = data.description;
    if (data.prompt !== undefined) updateData.prompt = data.prompt;
    if (data.avatar !== undefined) updateData.avatar = data.avatar;
    if (data.welcome_msg !== undefined) updateData.welcome_msg = data.welcome_msg;
    if (data.model_conf !== undefined) updateData.model_conf = data.model_conf;
    if (data.plugin_ids !== undefined) updateData.plugin_ids = data.plugin_ids;
    if (data.knowledge_ids !== undefined) updateData.knowledge_ids = data.knowledge_ids;

    return this.request('POST', '/api/draftbot/update', updateData);
  }

  async deleteBot(botId) {
    return this.request('POST', '/api/draftbot/delete', { bot_id: botId });
  }

  async publishBot(botId) {
    return this.request('POST', '/api/draftbot/publish', { bot_id: botId });
  }

  async chat(data) {
    const chatData = {
      query: data.query,
      bot_id: data.bot_id,
    };

    if (data.conversation_id) {
      chatData.conversation_id = data.conversation_id;
    }

    if (data.stream !== undefined) {
      chatData.stream = data.stream;
    }

    if (data.variables) {
      chatData.variables = data.variables;
    }

    return this.request('POST', '/api/conversation/chat', chatData);
  }

  async getConversationList(queryParams = {}) {
    return this.request('GET', '/api/conversation/list', null, { queryParams });
  }

  async deleteConversation(conversationId) {
    return this.request('POST', '/api/conversation/delete', {
      conversation_id: conversationId,
    });
  }

  async getConversationMessages(conversationId, queryParams = {}) {
    return this.request('GET', `/api/conversation/${conversationId}/messages`, null, {
      queryParams: { ...queryParams, conversation_id: conversationId },
    });
  }

  async clearConversation(conversationId) {
    return this.request('POST', '/api/conversation/clear', {
      conversation_id: conversationId,
    });
  }

  async getKnowledgeList(queryParams = {}) {
    return this.request('GET', '/api/knowledge/list', null, { queryParams });
  }

  async createKnowledge(data) {
    return this.request('POST', '/api/knowledge/create', {
      name: data.name,
      description: data.description || '',
    });
  }

  async uploadKnowledgeDocument(knowledgeId, data) {
    return this.request('POST', `/api/knowledge/${knowledgeId}/document/upload`, {
      name: data.name,
      content: data.content,
    });
  }

  async getWorkflowList(queryParams = {}) {
    return this.request('GET', '/api/workflow/list', null, { queryParams });
  }

  async runWorkflow(workflowId, data) {
    return this.request('POST', `/api/workflow/run/${workflowId}`, data || {});
  }

  async getModelList() {
    return this.request('GET', '/api/admin/config/model/list');
  }

  async healthCheck() {
    try {
      const response = await this.request('GET', '/health');
      return { connected: true, ...response.body };
    } catch (err) {
      return { connected: false, error: err.message };
    }
  }
}

let globalClient = null;

export function createCozePlusClient(options = {}) {
  return new CozePlusClient(options);
}

export function getCozePlusClient() {
  if (!globalClient) {
    globalClient = createCozePlusClient();
  }
  return globalClient;
}

export function resetCozePlusClient() {
  globalClient = null;
}
