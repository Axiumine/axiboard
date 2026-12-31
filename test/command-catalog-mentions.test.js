// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Naming an agent with @ in the Chat's box: what is being typed, the agents offered, the completion, and the request
// added to a message that names one. Paths and addresses are never a mention.
const test = require('node:test');
const assert = require('node:assert/strict');
const M = require('../shared/src/agent-mentions.ts');
const { canRun, insertionFor, tabsFor, usageText } = require('../shared/src/command-catalog-model.ts');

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

const entry = (slug, description, group = 'Your agents') => ({ id: `axiboard-agent:${slug}`, cli: 'claude', kind: 'agent', command: `@${slug}`, name: slug, description, source: 'axiboard', group, inputArgs: '<task>', argsRequired: true });

test('the agents with a word that starts with it are offered, said by their role', () => {
  assert.deepEqual(M.mentionSuggestions(agents, 'ask @re', 'claude'), [entry('reviewer', 'Reads diffs')]);
  assert.deepEqual(
    M.mentionSuggestions(agents, '@TEST', 'codex').map(({ cli, command, description }) => [cli, command, description]),
    [['codex', '@qa', 'Tester Q']],
  );
  assert.equal(M.mentionSuggestions(agents, '@', 'claude').length, 2);
  assert.deepEqual(M.mentionSuggestions(agents, '@eader', 'claude'), []);
  assert.deepEqual(M.mentionSuggestions(agents, 'see @src/a', 'claude'), []);
});

test('those whose name starts with it come before those with another word that does', () => {
  const ready = [
    { slug: 'ui-designer', name: 'UI designer', role: 'Draws', area: 'Design' },
    { slug: 'design-lead', name: 'Lead', role: 'Leads', area: 'Design' },
  ];
  assert.deepEqual(
    M.mentionSuggestions(ready, '@des', 'claude').map(({ name, group }) => [name, group]),
    [
      ['design-lead', 'Design'],
      ['ui-designer', 'Design'],
    ],
  );
});

test('an entry of an agent is told from the CLI’s own', () => {
  assert.equal(M.isMentionEntry(entry('qa', '')), true);
  assert.equal(M.isMentionEntry({ id: 'claude:custom:qa' }), false);
});

test('in the palette the agents have a tab of their own: one is inserted, never run without its task', () => {
  const catalog = { cli: 'claude', target: 'agent', version: {}, docs: { origin: 'bundled' }, entries: [{ id: 'claude:slash:exit', cli: 'claude', kind: 'slash', command: '/exit', name: 'exit', description: '', source: 'cli-source' }] };
  const shown = M.withAgentEntries(catalog, agents);
  assert.deepEqual(
    tabsFor(shown).map(({ label }) => label),
    ['Commands', 'Agents'],
  );
  const [, reviewer] = shown.entries;
  assert.deepEqual(insertionFor(reviewer), { mode: 'insert', text: '@reviewer ' });
  assert.deepEqual(canRun(reviewer), { ok: false, reason: 'Needs <task>: insert it and add the rest.' });
  assert.equal(M.withAgentEntries(catalog, []), catalog);
  const shell = { ...catalog, target: 'terminal' };
  assert.equal(M.withAgentEntries(shell, agents), shell, 'a plain terminal names nobody');
});

test('picking one completes what was typed, with a space, and nothing of the command is read as a pattern', () => {
  assert.equal(M.applyMention('ask @Re', '@reviewer'), 'ask @reviewer ');
  assert.equal(M.applyMention('@', '@q$&'), '@q$& ');
});

test('a message that names agents tells the CLI what they are and how each works, each once', () => {
  const how = 'start_session with "agent" for work on files, agent_brief for short work of a subagent, ask_agent for a question. Pass all that is needed.)';
  assert.equal(M.withAgentRequests('@Reviewer and (@qa, then @reviewer.', agents), `@Reviewer and (@qa, then @reviewer.\n(Axiboard agents "reviewer" and "qa": ${how}`);
  assert.equal(M.withAgentRequests('@qa look', agents), `@qa look\n(Axiboard agent "qa": ${how}`);
});

test('a squad is offered in a group of its own, and a message that names one says that who reads it leads it', () => {
  const squad = { slug: 'interface-squad', name: 'Interface squad', role: 'Builds screens', isSquad: true };
  assert.deepEqual(M.mentionSuggestions([squad], '@squ', 'claude'), [entry('interface-squad', 'Builds screens', 'Squads')]);
  const lead = '\n(Axiboard squad "interface-squad": call list_agents with "squad" to get its members and how they work, then lead it yourself.)';
  assert.equal(M.withAgentRequests('@interface-squad redo it', [squad]), `@interface-squad redo it${lead}`);
  const both = M.withAgentRequests('@interface-squad with @qa', [...agents, squad]);
  assert.match(both, /\n\(Axiboard agent "qa": .*\)\n\(Axiboard squad "interface-squad": /);
});

test('a path, an address, another name or an unknown agent asks for nobody', () => {
  for (const text of ['@reviewer/file', 'a@reviewer', '@reviewer.md', '@reviewer_x', 'x/@reviewer', '"@reviewer', '@stranger', '', undefined]) assert.equal(M.withAgentRequests(text, agents), text, String(text));
});

test("the line of a user's own skill says how often it was used and when last", () => {
  const now = 10 * 24 * 3_600_000;
  const ago = (ms) => usageText({ count: 2, lastUsedAt: now - ms }, now);
  assert.equal(usageText(undefined, now), 'Not tracked');
  assert.equal(usageText({ count: 0 }, now), 'Not used');
  assert.equal(usageText({ count: 1 }, now), 'Used 1 time');
  assert.equal(ago(59_000), 'Used 2 times · last just now');
  assert.equal(ago(60_000), 'Used 2 times · last 1 minute ago');
  assert.equal(ago(2 * 3_600_000), 'Used 2 times · last 2 hours ago');
  assert.equal(ago(24 * 3_600_000), 'Used 2 times · last 1 day ago');
  assert.equal(ago(3 * 24 * 3_600_000), 'Used 2 times · last 3 days ago');
});
