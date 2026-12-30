// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { lastAssistantMessage, DEFAULT_MAX_LENGTH } = require(srcPaths.file('session-preview'));

test('returns the final assistant text and ignores later tool-only records', () => {
  const entries = [
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Earlier answer' }] } },
    { type: 'user', message: { role: 'user', content: [{ type: 'text', text: 'Next request' }] } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'text', text: 'Final answer' }] } },
    { type: 'assistant', message: { role: 'assistant', content: [{ type: 'tool_use', name: 'Read' }] } },
  ];

  assert.deepEqual(lastAssistantMessage(entries), { text: 'Final answer', truncated: false });
});

test('joins text blocks while excluding thinking and tool calls', () => {
  const entries = [
    {
      type: 'assistant',
      message: {
        role: 'assistant',
        content: [
          { type: 'thinking', thinking: 'private' },
          { type: 'text', text: 'First paragraph' },
          { type: 'tool_use', name: 'Bash' },
          { type: 'text', text: 'Second paragraph' },
        ],
      },
    },
  ];

  assert.deepEqual(lastAssistantMessage(entries), { text: 'First paragraph\n\nSecond paragraph', truncated: false });
});

test('supports string content, empty input, and bounded previews', () => {
  assert.deepEqual(lastAssistantMessage(null), { text: '', truncated: false });
  assert.deepEqual(lastAssistantMessage([{ type: 'assistant', message: { content: '  hello  ' } }]), { text: 'hello', truncated: false });
  assert.deepEqual(lastAssistantMessage([{ type: 'assistant', message: { content: '123456' } }], 4), { text: '1234', truncated: true });
});

test('looks past empty and non-assistant entries, and finds an assistant by the role of its message', () => {
  const entries = [{ type: 'message', message: { role: 'assistant', content: 'by role' } }, null, { type: 'system' }, { type: 'user', message: { role: 'user', content: 'asked' } }];
  assert.deepEqual(lastAssistantMessage(entries), { text: 'by role', truncated: false });
});

test('a content that is neither text nor blocks says nothing', () => {
  const said = { type: 'assistant', message: { content: 'said' } };
  assert.deepEqual(lastAssistantMessage([said, { type: 'assistant', message: { content: { text: 'no' } } }, { type: 'assistant' }]), { text: 'said', truncated: false });
});

test('a message longer than the default length is cut at it', () => {
  assert.equal(DEFAULT_MAX_LENGTH, 4000);
  const long = 'a'.repeat(DEFAULT_MAX_LENGTH + 1);
  assert.deepEqual(lastAssistantMessage([{ type: 'assistant', message: { content: long } }]), { text: 'a'.repeat(DEFAULT_MAX_LENGTH), truncated: true });
});
