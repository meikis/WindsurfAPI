import { log } from '../config.js';

export class CozeSSEParser {
  constructor(options = {}) {
    this.onMessage = options.onMessage || (() => {});
    this.onComplete = options.onComplete || (() => {});
    this.onError = options.onError || (() => {});
    this.onEvent = options.onEvent || (() => {});
    this.buffer = '';
    this.conversationId = null;
    this.chatId = null;
    this.finalContent = '';
    this.usage = null;
  }

  parse(chunk) {
    this.buffer += chunk.toString();
    const lines = this.buffer.split(/\r?\n/);
    this.buffer = lines.pop() || '';

    for (const line of lines) {
      if (line.startsWith('event:')) {
        const eventType = line.slice(6).trim();
        this.onEvent(eventType, {});
      } else if (line.startsWith('data:')) {
        const dataStr = line.slice(5).trim();
        if (!dataStr) continue;

        try {
          const data = JSON.parse(dataStr);
          this._handleEvent(data);
        } catch (e) {
          log.debug('Coze SSE parse error:', e.message, 'data:', dataStr.substring(0, 100));
        }
      }
    }
  }

  _handleEvent(data) {
    const event = data.event || '';
    const msgData = data.chat || data.message_item || data;

    switch (event) {
      case 'conversation.chat.created':
      case 'conversation.chat.in_progress':
        if (msgData.conversation_id) {
          this.conversationId = msgData.conversation_id;
        }
        if (msgData.id) {
          this.chatId = msgData.id;
        }
        break;

      case 'conversation.message.delta':
      case 'conversation.audio.delta':
        if (msgData.type === 'answer' || msgData.type === 'audio') {
          const delta = msgData.content || '';
          this.finalContent += delta;
          this.onMessage(delta, {
            conversationId: this.conversationId,
            chatId: this.chatId,
            event: event,
            type: msgData.type,
          });
        }
        break;

      case 'conversation.message.completed':
        if (msgData.type === 'answer') {
          this.onMessage('[DONE]', {
            conversationId: this.conversationId,
            chatId: this.chatId,
            event: event,
            type: msgData.type,
            completed: true,
          });
        }
        break;

      case 'conversation.chat.completed':
        this.usage = data.run_record_item?.usage || null;
        this.onComplete(this.finalContent, {
          conversationId: this.conversationId,
          chatId: this.chatId,
          usage: this.usage,
        });
        break;

      case 'conversation.chat.failed':
        this.onError('Chat failed', data.chat?.last_error?.msg || 'Unknown error', data);
        break;

      case 'conversation.chat.requires_action':
        const action = data.chat?.required_action || {};
        this.onError('Requires action', action.type || 'unknown', data);
        break;

      case 'error':
        this.onError(data.msg || 'Unknown error', data.code, data);
        break;

      case 'done':
        break;

      default:
        if (data.error) {
          this.onError(data.error?.msg || 'Unknown error', data.error?.code, data);
        }
        break;
    }
  }

  end() {
    if (this.buffer) {
      try {
        const data = JSON.parse(this.buffer);
        this._handleEvent(data);
      } catch (e) {
      }
      this.buffer = '';
    }
  }
}

export async function parseCozeSSE(response, res, options = {}) {
  const { onMessage, onComplete, onError, onEvent } = options;
  const parser = new CozeSSEParser({
    onMessage: onMessage || ((delta, ctx) => {
      if (res.writable) {
        const chunk = `data: ${JSON.stringify({
          choices: [{
            index: 0,
            delta: { content: delta },
            finish_reason: null,
          }],
        })}\n\n`;
        res.write(chunk);
      }
    }),
    onComplete: onComplete || ((content, ctx) => {
      if (res.writable) {
        res.write(`data: ${JSON.stringify({
          id: `chatcmpl-coze-${Date.now()}`,
          object: 'chat.completion.chunk',
          created: Math.floor(Date.now() / 1000),
          model: 'coze',
          choices: [{
            index: 0,
            delta: {},
            finish_reason: 'stop',
          }],
          usage: ctx.usage || null,
        })}\n\n`);
      }
    }),
    onError: onError || ((message, code, data) => {
      log.error('Coze SSE error:', message, code);
      if (res.writable) {
        res.write(`data: ${JSON.stringify({ error: { message, code } })}\n\n`);
      }
    }),
    onEvent: onEvent || (() => {}),
  });

  return new Promise((resolve, reject) => {
    response.on('data', (chunk) => parser.parse(chunk));
    response.on('end', () => {
      parser.end();
      if (res.writable) {
        res.write('data: [DONE]\n\n');
        res.end();
      }
      resolve();
    });
    response.on('error', (err) => {
      log.error('Coze SSE stream error:', err);
      parser.onError(err.message, 'STREAM_ERROR');
      reject(err);
    });
  });
}

export function extractCozeSSEData(sseData) {
  const result = {
    conversationId: null,
    chatId: null,
    content: '',
    usage: null,
    done: false,
    error: null,
  };

  const lines = sseData.split(/\r?\n/);
  for (const line of lines) {
    if (line.startsWith('data:')) {
      try {
        const data = JSON.parse(line.slice(5).trim());
        if (data.chat) {
          result.conversationId = data.chat.conversation_id;
          result.chatId = data.chat.id;
        }
        if (data.message_item) {
          if (data.message_item.type === 'answer') {
            result.content += data.message_item.content || '';
          }
        }
        if (data.run_record_item?.usage) {
          result.usage = data.run_record_item.usage;
        }
        if (data.event === 'conversation.chat.completed') {
          result.done = true;
        }
        if (data.error) {
          result.error = data.error;
        }
      } catch (e) {
      }
    }
  }

  return result;
}
