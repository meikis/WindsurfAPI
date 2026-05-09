import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { resolveModel, getModelInfo, MODELS } from '../src/models.js';

describe('Coze Model Configuration', () => {
  it('coze-agent model should exist in MODELS', () => {
    const cozeModel = MODELS['coze-agent'];
    assert.ok(cozeModel, 'coze-agent model should be defined');
    assert.equal(cozeModel.provider, 'coze', 'provider should be coze');
    assert.equal(cozeModel.credit, 1, 'credit should be 1');
  });

  it('resolveModel should resolve coze-agent', () => {
    const resolved = resolveModel('coze-agent');
    assert.equal(resolved, 'coze-agent');
  });

  it('resolveModel should be case-insensitive for coze models', () => {
    assert.equal(resolveModel('COZE-AGENT'), 'coze-agent');
    assert.equal(resolveModel('Coze-Agent'), 'coze-agent');
  });

  it('getModelInfo should return correct info for coze-agent', () => {
    const info = getModelInfo('coze-agent');
    assert.ok(info, 'coze-agent should have model info');
    assert.equal(info.provider, 'coze');
    assert.ok(info.botId !== undefined, 'should have botId field');
  });
});

describe('Coze Message Transformation', () => {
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

  it('should transform simple text messages', () => {
    const messages = [
      { role: 'user', content: 'Hello' },
      { role: 'assistant', content: 'Hi there!' },
    ];

    const transformed = transformMessagesToCoze(messages);

    assert.equal(transformed.length, 2);
    assert.equal(transformed[0].role, 'user');
    assert.equal(transformed[0].content, 'Hello');
    assert.equal(transformed[0].content_type, 'text');
    assert.equal(transformed[1].role, 'assistant');
    assert.equal(transformed[1].content, 'Hi there!');
  });

  it('should handle assistant role mapping', () => {
    const messages = [
      { role: 'assistant', content: 'I am an assistant' },
    ];

    const transformed = transformMessagesToCoze(messages);
    assert.equal(transformed[0].role, 'assistant');
  });

  it('should handle unknown roles as user', () => {
    const messages = [
      { role: 'system', content: 'You are helpful' },
    ];

    const transformed = transformMessagesToCoze(messages);
    assert.equal(transformed[0].role, 'user');
  });

  it('should handle multimodal content arrays', () => {
    const messages = [
      {
        role: 'user',
        content: [
          { type: 'text', text: 'What is this image?' },
          { type: 'image_url', image_url: { url: 'https://example.com/image.png' } },
        ],
      },
    ];

    const transformed = transformMessagesToCoze(messages);
    assert.equal(transformed[0].content_type, 'object_string');
    const parsed = JSON.parse(transformed[0].content);
    assert.ok(Array.isArray(parsed));
    assert.equal(parsed[0].type, 'text');
    assert.equal(parsed[0].text, 'What is this image?');
    assert.equal(parsed[1].type, 'image');
  });

  it('should handle empty content', () => {
    const messages = [
      { role: 'user', content: '' },
    ];

    const transformed = transformMessagesToCoze(messages);
    assert.equal(transformed[0].content, '');
  });

  it('should handle null content', () => {
    const messages = [
      { role: 'user', content: null },
    ];

    const transformed = transformMessagesToCoze(messages);
    assert.equal(transformed[0].content, '');
  });
});
