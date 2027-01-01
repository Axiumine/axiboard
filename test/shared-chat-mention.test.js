// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/chat-mention.ts: what is typed into a chat for a file.
const assert = require('node:assert/strict');
const { test } = require('node:test');
const { chatMentionFor } = require('../shared/src/chat-mention.ts');

test('Claude gets a mention, Codex and OpenCode a path, quoted when it has a space', () => {
  assert.equal(chatMentionFor('claude', '/w', '/w/src/a.ts'), '@src/a.ts ');
  assert.equal(chatMentionFor(undefined, '/w', '/x/a b.ts'), '@"/x/a b.ts" ');
  assert.equal(chatMentionFor('claude', 'C:\\w', 'C:\\w\\a.ts'), '@a.ts ');
  assert.equal(chatMentionFor('codex', undefined, '/w/a.ts'), '/w/a.ts ');
  assert.equal(chatMentionFor('opencode', '/w', "/w/it's here.ts"), "'it'\\''s here.ts' ");
});
