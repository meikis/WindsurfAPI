import http from 'http';
import https from 'https';
import { URL } from 'url';
import { config, log } from '../config.js';

const COZE_API_BASE = 'https://api.coze.cn';
const API_VERSION = 'v3';

export class CozeClient {
  constructor(token, baseUrl = null) {
    this.token = token;
    this.baseUrl = baseUrl || config.cozeApiBaseUrl || COZE_API_BASE;
  }

  _createRequestOptions(path, method, body = null, stream = false) {
    const url = new URL(`${this.baseUrl}/${API_VERSION}/${path}`);
    const isHttps = url.protocol === 'https:';
    const clientModule = isHttps ? https : http;

    const headers = {
      'Authorization': `Bearer ${this.token}`,
      'Content-Type': 'application/json',
    };

    if (stream) {
      headers['Accept'] = 'text/event-stream';
      headers['Cache-Control'] = 'no-cache';
      headers['Connection'] = 'keep-alive';
    }

    return {
      hostname: url.hostname,
      port: url.port || (isHttps ? 443 : 80),
      path: url.pathname + url.search,
      method: method,
      headers: headers,
      timeout: 120000,
      clientModule,
    };
  }

  _parseUrl(urlString) {
    const url = new URL(urlString);
    return {
      hostname: url.hostname,
      port: url.port || (url.protocol === 'https:' ? 443 : 80),
      path: url.pathname + url.search,
    };
  }

  async request(method, path, body = null, options = {}) {
    const { timeout = 120000, stream = false } = options;
    const urlObj = new URL(`${this.baseUrl}/${API_VERSION}/${path}`);
    const isHttps = urlObj.protocol === 'https:';
    const clientModule = isHttps ? https : http;

    return new Promise((resolve, reject) => {
      const requestOptions = {
        hostname: urlObj.hostname,
        port: urlObj.port || (isHttps ? 443 : 80),
        path: urlObj.pathname + urlObj.search,
        method: method,
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json',
        },
        timeout: timeout,
      };

      if (stream) {
        requestOptions.headers['Accept'] = 'text/event-stream';
        requestOptions.headers['Cache-Control'] = 'no-cache';
        requestOptions.headers['Connection'] = 'keep-alive';
      }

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

  async chat(data) {
    return this.request('POST', 'chat', data, { stream: data.stream });
  }

  async chatStream(data) {
    const { timeout = 300000, stream = true } = {};
    const urlObj = new URL(`${this.baseUrl}/${API_VERSION}/chat`);
    const isHttps = urlObj.protocol === 'https:';
    const clientModule = isHttps ? https : http;

    return new Promise((resolve, reject) => {
      const requestOptions = {
        hostname: urlObj.hostname,
        port: urlObj.port || (isHttps ? 443 : 80),
        path: urlObj.pathname + urlObj.search,
        method: 'POST',
        headers: {
          'Authorization': `Bearer ${this.token}`,
          'Content-Type': 'application/json',
          'Accept': 'text/event-stream',
          'Cache-Control': 'no-cache',
          'Connection': 'keep-alive',
        },
        timeout: timeout,
      };

      const req = clientModule.request(requestOptions, (res) => {
        resolve(res);
      });

      req.on('error', reject);
      req.on('timeout', () => reject(new Error('Stream request timeout')));

      req.write(JSON.stringify(data));
      req.end();
    });
  }

  async retrieveChat(conversationId, chatId) {
    const params = new URLSearchParams({
      chat_id: chatId,
      conversation_id: conversationId,
    });
    return this.request('GET', `chat/retrieve?${params}`);
  }

  async listMessages(conversationId, chatId) {
    const params = new URLSearchParams({
      chat_id: chatId,
      conversation_id: conversationId,
    });
    return this.request('GET', `chat/message/list?${params}`);
  }

  async retrieveChatMessage(conversationId, chatId, messageId) {
    const params = new URLSearchParams({
      chat_id: chatId,
      conversation_id: conversationId,
      message_id: messageId,
    });
    return this.request('GET', `chat/message/retrieve?${params}`);
  }
}

let globalClient = null;

export function createCozeClient(token = null, baseUrl = null) {
  const actualToken = token || config.cozeApiToken;
  if (!actualToken) {
    throw new Error('Coze API token is required');
  }
  return new CozeClient(actualToken, baseUrl);
}

export function getCozeClient() {
  if (!globalClient) {
    globalClient = createCozeClient();
  }
  return globalClient;
}

export function resetCozeClient() {
  globalClient = null;
}

export { COZE_API_BASE, API_VERSION };
