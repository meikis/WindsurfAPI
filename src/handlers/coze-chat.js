import { createCozeClient } from '../coze/client.js';
import { parseCozeSSE } from '../coze/sse.js';
import { getModelInfo, resolveModel } from '../models.js';
import { callerKeyFromRequest } from '../caller-key.js';
import { config, log } from '../config.js';

function sleep(ms) {
  return new Promise(resolve => setTimeout(resolve, ms));
}

function generateId() {
  return Math.random().toString(36).substring(2, 15) + Math.random().toString(36).substring(2, 15);
}

function transformMessagesToCoze(messages) {
  return messages.map((msg) => {
    let content = msg.content || '';
    let contentType = 'text';

    if (Array.isArray(content)) {
      const parts = [];
      for (const item of content) {
        if (item.type === 'text') {
          parts.push({
            type: 'text',
            text: item.text,
          });
        } else if (item.type === 'image_url') {
          parts.push({
            type: 'image',
            image_url: item.image_url?.url || item.image_url,
          });
        }
      }
      if (parts.length > 0) {
        content = JSON.stringify(parts);
        contentType = 'object_string';
      }
    }

    return {
      role: msg.role === 'assistant' ? 'assistant' : 'user',
      content: String(content),
      content_type: contentType,
    };
  });
}

export async function handleCozeChatCompletions(body, context = {}) {
  const {
    model: modelName,
    messages,
    stream = false,
    max_tokens,
    temperature,
    top_p,
    stop,
    user: userId,
  } = body;

  const modelKey = resolveModel(modelName);
  const modelInfo = getModelInfo(modelKey);

  if (!modelInfo) {
    return {
      status: 400,
      body: { error: { message: `Model not found: ${modelName}`, type: 'invalid_request_error' } },
    };
  }

  const isCozeProvider = modelInfo.provider === 'coze' || modelInfo.provider === 'coze_plus';

  if (!isCozeProvider) {
    return {
      status: 400,
      body: { error: { message: `Model ${modelName} is not a Coze model`, type: 'invalid_request_error' } },
    };
  }

  if (!modelInfo.botId) {
    return {
      status: 500,
      body: { error: { message: 'Coze bot ID not configured for this model', type: 'configuration_error' } },
    };
  }

  if (!config.cozeApiToken && !modelInfo.botToken) {
    return {
      status: 500,
      body: { error: { message: 'Coze API token not configured', type: 'configuration_error' } },
    };
  }

  const client = createCozeClient(modelInfo.botToken || config.cozeApiToken);

  const additionalMessages = transformMessagesToCoze(messages);

  const cozeRequest = {
    bot_id: modelInfo.botId,
    user_id: userId || 'windsurf-api-user',
    stream: Boolean(stream),
    auto_save_history: true,
    additional_messages: additionalMessages,
  };

  if (body.conversation_id) {
    cozeRequest.conversation_id = body.conversation_id;
  }

  if (body.custom_variables) {
    cozeRequest.custom_variables = body.custom_variables;
  }

  if (max_tokens || temperature || top_p || stop) {
    cozeRequest.extra_params = {};
    if (max_tokens) cozeRequest.extra_params.max_tokens = String(max_tokens);
    if (temperature !== undefined) cozeRequest.extra_params.temperature = String(temperature);
    if (top_p !== undefined) cozeRequest.extra_params.top_p = String(top_p);
    if (stop) cozeRequest.extra_params.stop = Array.isArray(stop) ? stop.join(',') : String(stop);
  }

  try {
    if (stream) {
      return await handleCozeStreaming(client, cozeRequest, modelKey, context);
    } else {
      return await handleCozeNonStreaming(client, cozeRequest, modelKey, context);
    }
  } catch (err) {
    log.error('Coze chat error:', err);
    return {
      status: 500,
      body: { error: { message: err.message || 'Internal error', type: 'internal_error' } },
    };
  }
}

async function handleCozeNonStreaming(client, cozeRequest, modelKey, context) {
  const chatResponse = await client.chat(cozeRequest);

  if (chatResponse.body.code !== 0) {
    log.error('Coze chat error:', chatResponse.body.msg);
    return {
      status: 400,
      body: { error: { message: chatResponse.body.msg || 'Coze API error', type: 'api_error' } },
    };
  }

  const { conversation_id, id: chatId } = chatResponse.body.data;
  const maxRetries = 120;
  let retryCount = 0;

  while (retryCount < maxRetries) {
    await sleep(1000);

    try {
      const statusResponse = await client.retrieveChat(conversation_id, chatId);
      const status = statusResponse.body.data?.status;

      if (status === 'completed') {
        const messagesResponse = await client.listMessages(conversation_id, chatId);
        const messages = messagesResponse.body.data || [];
        const assistantMessages = messages.filter(
          m => m.role === 'assistant' && (m.type === 'answer' || m.type === 'verbose')
        );

        let fullContent = '';
        let usage = null;

        for (const msg of assistantMessages) {
          if (msg.type === 'answer') {
            fullContent += msg.content || '';
          }
          if (msg.usage) {
            usage = msg.usage;
          }
        }

        if (assistantMessages.length === 0 && messages.length > 1) {
          const assistantMsg = messages[messages.length - 1];
          fullContent = assistantMsg.content || '';
          usage = assistantMsg.usage || null;
        }

        return {
          status: 200,
          body: {
            id: `chatcmpl-coze-${generateId()}`,
            object: 'chat.completion',
            created: Math.floor(Date.now() / 1000),
            model: modelKey,
            choices: [{
              index: 0,
              message: {
                role: 'assistant',
                content: fullContent,
              },
              finish_reason: 'stop',
            }],
            usage: usage ? {
              prompt_tokens: usage.input_tokens || 0,
              completion_tokens: usage.output_tokens || 0,
              total_tokens: (usage.input_tokens || 0) + (usage.output_tokens || 0),
            } : {
              prompt_tokens: 0,
              completion_tokens: 0,
              total_tokens: 0,
            },
            _coze: {
              conversation_id,
              chat_id: chatId,
            },
          },
        };
      }

      if (status === 'failed') {
        return {
          status: 500,
          body: {
            error: {
              message: `Coze chat failed: ${statusResponse.body.data?.last_error?.msg || 'Unknown error'}`,
              type: 'api_error',
            },
          },
        };
      }

      if (status === 'requires_action') {
        return {
          status: 200,
          body: {
            id: `chatcmpl-coze-${generateId()}`,
            object: 'chat.completion',
            created: Math.floor(Date.now() / 1000),
            model: modelKey,
            choices: [{
              index: 0,
              message: {
                role: 'assistant',
                content: '[Tool call pending]',
              },
              finish_reason: 'tool_calls',
            }],
            _coze: {
              conversation_id,
              chat_id: chatId,
              status,
            },
          },
        };
      }
    } catch (err) {
      log.error('Polling error:', err.message);
    }

    retryCount++;
  }

  return {
    status: 504,
    body: { error: { message: 'Coze chat timeout', type: 'timeout' } },
  };
}

async function handleCozeStreaming(client, cozeRequest, modelKey, context) {
  return {
    stream: true,
    status: 200,
    headers: {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache',
      'Connection': 'keep-alive',
      'Access-Control-Allow-Origin': '*',
      'X-Request-Completed': 'false',
    },
    handler: async (res) => {
      try {
        const streamResponse = await client.chatStream(cozeRequest);

        await parseCozeSSE(streamResponse, res, {
          onMessage: (delta, ctx) => {
          },
          onComplete: (content, ctx) => {
          },
          onError: (message, code, data) => {
            log.error('Coze stream error:', message, code);
          },
          onEvent: (eventType, data) => {
          },
        });
      } catch (err) {
        log.error('Coze streaming error:', err);
        if (res.writable) {
          res.write(`data: ${JSON.stringify({ error: { message: err.message } })}\n\n`);
          res.end();
        }
      }
    },
  };
}

export async function handleCozeMessages(body, context = {}) {
  const {
    model: modelName,
    messages,
    stream = false,
    max_tokens,
    temperature,
    system,
    tools,
    tool_choice,
    user: userId,
  } = body;

  const openAIMessages = [];

  if (system) {
    openAIMessages.push({ role: 'system', content: system });
  }

  for (const msg of messages) {
    if (msg.role === 'user') {
      openAIMessages.push({
        role: 'user',
        content: typeof msg.content === 'string' ? msg.content : JSON.stringify(msg.content),
      });
    } else if (msg.role === 'assistant') {
      if (msg.content) {
        openAIMessages.push({ role: 'assistant', content: msg.content });
      }
      if (msg.tool_calls) {
        for (const tc of msg.tool_calls) {
          openAIMessages.push({
            role: 'assistant',
            content: null,
            tool_calls: [{
              id: tc.id,
              type: 'function',
              function: {
                name: tc.name || tc.function?.name,
                arguments: typeof tc.arguments === 'string' ? tc.arguments : JSON.stringify(tc.arguments),
              },
            }],
          });
          if (tc.result || tc.content) {
            openAIMessages.push({
              role: 'tool',
              tool_call_id: tc.id,
              content: tc.result || tc.content || '',
            });
          }
        }
      }
    } else if (msg.role === 'tool') {
      openAIMessages.push({
        role: 'tool',
        tool_call_id: msg.tool_call_id,
        content: msg.content || '',
      });
    }
  }

  const chatBody = {
    model: modelName,
    messages: openAIMessages,
    stream,
    max_tokens,
    temperature,
    user: userId || 'windsurf-api-user',
  };

  const result = await handleCozeChatCompletions(chatBody, context);

  if (result.status === 200 && !stream) {
    const anthropicBody = {
      id: `msg_coze_${generateId()}`,
      type: 'message',
      role: 'assistant',
      content: result.body.choices?.[0]?.message?.content || '',
      model: modelName,
      stop_reason: result.body.choices?.[0]?.finish_reason || 'end_turn',
      stop_sequence: null,
      usage: result.body.usage ? {
        input_tokens: result.body.usage.prompt_tokens,
        output_tokens: result.body.usage.completion_tokens,
      } : {
        input_tokens: 0,
        output_tokens: 0,
      },
    };

    return {
      status: 200,
      body: anthropicBody,
    };
  }

  return result;
}
