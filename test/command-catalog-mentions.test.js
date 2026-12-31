// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Naming an agent with @ in the Chat's box: what is being typed, the agents offered, the completion, and the request
// added to a message that names one. Paths and addresses are never a mention.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../shared/src/command-catalog-model.ts');

const agents = [
  { slug: 'reviewer', name: 'Reviewer', role: 'Reads diffs' },
  { slug: 'qa', name: 'Tester Q', role: '' },
];

test('a mention is what follows an @ at the end, at the start or after a space', () => {
  assert.equal(M.typedMention('@'), '');
  assert.equal(M.typedMention('ask @Rev'), 'Rev');
  assert.equal(M.typedMention('ask\n@qa'), 'qa');
  for (const text of ['', 'mail a@b', '@src/x', '@a.md', '@rev ', 'none', undefined]) assert.equal(M.typedMention(text), null, String(text));
});

test('the agents whose slug or name starts with it are offered, named by their role', () => {
  assert.deepEqual(M.mentionSuggestions(agents, 'ask @re', 'claude'), [{ id: 'axiboard-agent:reviewer', cli: 'claude', kind: 'custom', command: '@reviewer', name: 'reviewer', description: 'Axiboard agent: Reads diffs', source: 'config' }]);
  assert.deepEqual(
    M.mentionSuggestions(agents, '@TEST', 'codex').map((entry) => [entry.command, entry.description]),
    [['@qa', 'Axiboard agent: Tester Q']],
  );
  assert.equal(M.mentionSuggestions(agents, '@', 'claude').length, 2);
  assert.deepEqual(M.mentionSuggestions(agents, 'see @src/a', 'claude'), []);
});

test('picking one completes what was typed, with a space, and nothing of the command is read as a pattern', () => {
  assert.equal(M.applyMention('ask @Re', '@reviewer'), 'ask @reviewer ');
  assert.equal(M.applyMention('@', '@q$&'), '@q$& ');
});

test('a message that names agents asks the CLI to call them, each once', () => {
  assert.equal(M.withAgentRequests('@Reviewer and (@qa, then @reviewer.', ['reviewer', 'qa']), '@Reviewer and (@qa, then @reviewer.\n(Ask the Axiboard agent "reviewer" and "qa" with the ask_agent tool, passing what it needs to answer.)');
});

test('a path, an address, another name or an unknown agent asks for nobody', () => {
  for (const text of ['@reviewer/file', 'a@reviewer', '@reviewer.md', '@reviewer_x', 'x/@reviewer', '"@reviewer', '@stranger', '', undefined]) assert.equal(M.withAgentRequests(text, ['reviewer']), text, String(text));
});

test("the line of a user's own skill says how often it was used and when last", () => {
  const now = 10 * 24 * 3_600_000;
  const ago = (ms) => M.usageText({ count: 2, lastUsedAt: now - ms }, now);
  assert.equal(M.usageText(undefined, now), 'Not tracked');
  assert.equal(M.usageText({ count: 0 }, now), 'Not used');
  assert.equal(M.usageText({ count: 1 }, now), 'Used 1 time');
  assert.equal(ago(59_000), 'Used 2 times · last just now');
  assert.equal(ago(60_000), 'Used 2 times · last 1 minute ago');
  assert.equal(ago(2 * 3_600_000), 'Used 2 times · last 2 hours ago');
  assert.equal(ago(24 * 3_600_000), 'Used 2 times · last 1 day ago');
  assert.equal(ago(3 * 24 * 3_600_000), 'Used 2 times · last 3 days ago');
});
