// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The memory of the agents (src/main/agents/agent-memory.ts): what the user writes, what a session may only propose,
// and how much of it enters a session's context.
const test = require('node:test');
const assert = require('node:assert/strict');
const { memoryWorld } = require('./helpers/agent-memory-world');

const REPOS = [
  { key: 'example.com/fernwood/shop', projectIds: ['shop'] },
  { key: 'example.com/fernwood/lantern-infra', projectIds: ['shop', 'api'] },
  { key: '/srv/loose', projectIds: [] },
];
const [SHOP_REPO, INFRA_REPO, LOOSE_REPO] = REPOS.map((one) => one.key);
const from = { profileId: 'a', projectId: 'shop', sessionId: 's1' };
const world = () => memoryWorld({ repositories: REPOS });
const texts = (entries) => entries.map((entry) => entry.text);

test('what the user writes is in use at once, with secrets masked and on one line', () => {
  const { memories } = world();
  const entry = memories.add('a', { text: 'Deploy with\n\u200Bghp_abcdefghijklmnopqrstuvwxyz0123456789 today', projectId: 'shop', pinned: true, evidence: ['src/a.ts', 'src/a.ts'] });
  assert.equal(entry.state, 'active');
  assert.equal(entry.by, 'user');
  assert.equal(entry.kind, 'fact');
  assert.equal(entry.pinned, true);
  assert.deepEqual(entry.evidence, ['src/a.ts']);
  assert.doesNotMatch(entry.text, /ghp_|\n|\u200B/);
  assert.match(entry.text, /^Deploy with .* today$/);
  assert.deepEqual(memories.get(entry.id), entry);
});

test('an entry that cannot be taken is refused with the reason', () => {
  const { memories } = world();
  const refused = [
    [{ text: 5 }, /must be a text/],
    [{ text: ' \n ' }, /is empty/],
    [{ text: 'x'.repeat(501) }, /too long/],
    [{ text: 'x', kind: 'order' }, /fact, a preference or a lesson/],
    [{ text: 'x', projectId: 'gone' }, /no such project/],
    [{ text: 'x', projectId: 7 }, /no such project/],
    [{ text: 'x', repository: 'example.com/other' }, /no such repository/],
    [{ text: 'x', evidence: 'src/a.ts' }, /at most 8/],
    [{ text: 'x', evidence: Array.from({ length: 9 }, (_one, at) => `f${at}.ts`) }, /at most 8/],
  ];
  for (const [input, message] of refused) assert.throws(() => memories.add('a', input), message, JSON.stringify(input));
  assert.throws(() => memories.add('a', undefined), /must be a text/);
  assert.throws(() => memories.get('none'), /no such memory/);
  assert.deepEqual(memories.list('a'), []);
});

test('the same words are kept once in one place; what holds everywhere covers every place', () => {
  const { memories } = world();
  memories.add('a', { text: 'Run the linter first.', projectId: 'shop' });
  memories.add('a', { text: 'Run the linter first.', repository: SHOP_REPO });
  memories.add('a', { text: 'Run the linter first.' });
  assert.throws(() => memories.add('a', { text: 'run the LINTER first', projectId: 'shop' }), /already/);
  assert.throws(() => memories.add('a', { text: 'run the linter first', projectId: 'api' }), /already/);
  assert.equal(memories.propose(from, { text: 'run the linter first' }), null);
  assert.equal(memories.list('a').length, 3);
});

test('a repository holds in every project that has it: its entry is in no project', () => {
  const { memories } = world();
  const entry = memories.add('a', { text: 'x', repository: INFRA_REPO, projectId: 'shop' });
  assert.deepEqual([entry.projectId, entry.repository], [null, INFRA_REPO]);
});

test('a session gets what holds everywhere, its project and its repositories, pinned first, and nothing stale or waiting', () => {
  const { memories } = world();
  memories.add('a', { text: 'everywhere' });
  memories.add('a', { text: 'of the shop', projectId: 'shop' });
  memories.add('a', { text: 'of the api', projectId: 'api' });
  memories.add('a', { text: 'of the infra repository', repository: INFRA_REPO });
  memories.add('a', { text: 'of the shop repository', repository: SHOP_REPO });
  memories.add('a', { text: 'pinned', pinned: true });
  memories.setStale(memories.add('a', { text: 'gone', projectId: 'shop' }).id, 'file not found: a.ts');
  memories.propose(from, { text: 'waiting' });
  assert.deepEqual(texts(memories.inUse('a', 'shop')), ['pinned', 'of the shop repository', 'of the infra repository', 'of the shop', 'everywhere']);
  assert.deepEqual(texts(memories.inUse('a', 'api')), ['pinned', 'of the infra repository', 'of the api', 'everywhere']);
  assert.deepEqual(texts(memories.inUse('a', null)), ['pinned', 'everywhere']);
  assert.deepEqual(memories.inUse('b', 'shop'), []);
});

test('the budget used is that of the fullest context: everywhere and the largest project with its repositories', () => {
  const { memories } = world();
  const add = (text, more) => memories.add('a', { text, ...more });
  assert.equal(memories.used([]), 0);
  add('12345');
  add('1234567', { repository: SHOP_REPO });
  add('123', { repository: INFRA_REPO });
  add('12', { projectId: 'api' });
  memories.propose(from, { text: 'waiting does not count' });
  memories.setStale(add('stale does not count', { projectId: 'shop' }).id, 'gone');
  // The shop has no entry of its own in use, and still adds up its two repositories.
  assert.equal(memories.used(memories.list('a')), 5 + 7 + 3);
});

test('a repository that is in no project counts by itself, and a project with no repository entry too', () => {
  const { memories } = world();
  memories.add('a', { text: '1234567890', repository: LOOSE_REPO });
  memories.add('a', { text: '123', projectId: 'shop' });
  assert.equal(memories.used(memories.list('a')), 10);
  const own = memoryWorld();
  own.memories.add('a', { text: '1234', projectId: 'shop' });
  assert.equal(own.memories.used(own.memories.list('a')), 4);
});

test('what a session says is only a proposal in its own project, and waits', () => {
  const { memories } = world();
  const entry = memories.propose(from, { text: 'The tests need a database.', kind: 'lesson', evidence: ['db.ts'] });
  assert.deepEqual([entry.state, entry.by, entry.projectId, entry.pinned, entry.sourceSessionId], ['proposed', 'session', 'shop', false, 's1']);
  assert.equal(memories.propose(from, { text: 'the tests need a database' }), null);
  assert.deepEqual(memories.inUse('a', 'shop'), []);
});

test('a session changes or removes nothing that is pinned, elsewhere, waiting or of another agent', () => {
  const { memories, store } = world();
  store.insert(require('./helpers/agent-memory-world').profile('b'), 'user');
  const pinned = memories.add('a', { text: 'pinned', projectId: 'shop', pinned: true });
  const everywhere = memories.add('a', { text: 'everywhere' });
  const elsewhere = memories.add('a', { text: 'api', projectId: 'api' });
  const waiting = memories.propose(from, { text: 'waiting' });
  const other = memories.add('b', { text: 'other', projectId: 'shop' });
  for (const [entry, message] of [
    [pinned, /pinned/],
    [everywhere, /not of this project/],
    [elsewhere, /not of this project/],
    [waiting, /no such memory/],
    [other, /no such memory/],
  ]) {
    assert.throws(() => memories.proposeChange(from, entry.id, { text: 'new words' }), message);
    assert.throws(() => memories.proposeRemoval(from, entry.id), message);
  }
});

test('a proposed change keeps what it does not say, and is not made twice or for nothing', () => {
  const { memories } = world();
  const target = memories.add('a', { text: 'Use port 3000.', projectId: 'shop', kind: 'preference', evidence: ['server.ts'] });
  assert.equal(memories.proposeChange(from, target.id, { text: 'use port 3000' }), null);
  const change = memories.proposeChange(from, target.id, { text: 'Use port 4000.' });
  assert.deepEqual([change.replaces, change.kind, change.evidence, change.removes], [target.id, 'preference', ['server.ts'], false]);
  assert.equal(memories.proposeChange(from, target.id, { text: 'use PORT 4000' }), null);
  const other = memories.proposeChange(from, target.id, { text: 'Use port 3000.', kind: 'lesson', evidence: ['app.ts'] });
  assert.deepEqual([other.kind, other.evidence], ['lesson', ['app.ts']]);
  const removal = memories.proposeRemoval(from, target.id);
  assert.deepEqual([removal.removes, removal.text, removal.kind], [true, target.text, 'preference']);
  assert.equal(memories.proposeRemoval(from, target.id), null);
});

test('an accepted new entry is in use, a refused one leaves nothing', () => {
  const { memories } = world();
  const kept = memories.propose(from, { text: 'kept' });
  const dropped = memories.propose(from, { text: 'dropped' });
  memories.decide(kept.id, true);
  memories.decide(dropped.id, false);
  assert.deepEqual(texts(memories.inUse('a', 'shop')), ['kept']);
  assert.equal(memories.list('a').length, 1);
  assert.throws(() => memories.decide(kept.id, false), /in use already/);
});

test('an accepted change takes the words of the proposal and is looked at again', () => {
  const { memories } = world();
  const target = memories.add('a', { text: 'old', projectId: 'shop' });
  memories.setStale(target.id, 'file not found: a.ts');
  memories.setIgnored(target.id, ['file:b.ts']);
  const change = memories.proposeChange(from, target.id, { text: 'new' });
  memories.decide(change.id, true);
  const after = memories.get(target.id);
  assert.deepEqual([after.text, after.by, after.sourceSessionId, after.stale, after.staleReason], ['new', 'session', 's1', false, '']);
  assert.deepEqual(memories.ignoredOf(target.id), []);
  assert.equal(memories.list('a').length, 1);
});

test('an accepted removal takes the entry and every other change that waited for it', () => {
  const { memories } = world();
  const target = memories.add('a', { text: 'old', projectId: 'shop' });
  memories.proposeChange(from, target.id, { text: 'new' });
  const removal = memories.proposeRemoval(from, target.id);
  memories.decide(removal.id, true);
  // Accepting a change of what is gone would bring it back.
  assert.deepEqual(memories.list('a'), []);
});

test('removing an entry takes what waits to change it', () => {
  const { memories } = world();
  const target = memories.add('a', { text: 'old', projectId: 'shop' });
  memories.proposeChange(from, target.id, { text: 'new' });
  assert.equal(memories.remove(target.id).id, target.id);
  assert.deepEqual(memories.list('a'), []);
  assert.deepEqual(memories.ignoredOf(target.id), []);
});

test('the user changes any field, and the notes of where it came from stay', () => {
  const { memories } = world();
  const entry = memories.learnt({ profileId: 'a', projectId: 'shop', sessionId: 's1', evidence: ['quote: say so', 'a.ts'], isAccepted: true }, { text: 'learnt', kind: 'lesson' });
  const changed = memories.change(entry.id, { kind: 'preference', evidence: ['b.ts'], pinned: true });
  assert.deepEqual([changed.kind, changed.evidence, changed.pinned, changed.text, changed.projectId], ['preference', ['b.ts', 'quote: say so'], true, 'learnt', 'shop']);
  assert.equal(memories.change(entry.id, { repository: INFRA_REPO }).repository, INFRA_REPO);
  assert.deepEqual([memories.change(entry.id, { projectId: 'api' }).projectId, memories.get(entry.id).repository], ['api', null]);
  assert.equal(memories.change(entry.id, { text: 'other words', pinned: 'yes' }).pinned, true);
});

test('a change of what an entry cites forgets what was passed over, a change of anything else does not', () => {
  const { memories } = world();
  const { id } = memories.add('a', { text: 'see src/a.ts', projectId: 'shop' });
  memories.setStale(id, 'file not found: src/a.ts');
  memories.setIgnored(id, ['file:src/b.ts']);
  assert.equal(memories.change(id, { pinned: true }).staleReason, 'file not found: src/a.ts');
  assert.deepEqual(memories.ignoredOf(id), ['file:src/b.ts']);
  const changed = memories.change(id, { text: 'see src/c.ts' });
  assert.deepEqual([changed.stale, changed.staleReason, memories.ignoredOf(id)], [false, '', []]);
});

test('what is imported waits and holds everywhere; what a model wrote is in use only when the user ticked it', () => {
  const { memories } = world();
  const offered = memories.offer('a', { text: 'imported' });
  assert.deepEqual([offered.state, offered.projectId, offered.by], ['proposed', null, 'user']);
  const learnt = { profileId: 'a', projectId: null, sessionId: null, evidence: ['source: README'] };
  assert.equal(memories.learnt(learnt, { text: 'from a model', kind: 'fact' }).state, 'proposed');
  assert.equal(memories.learnt(learnt, { text: 'From a model', kind: 'fact' }), null);
});

test('an imported entry waits in the place it is given, also one this computer has not got', () => {
  const { memories } = world();
  const here = memories.offer('a', { text: 'of the shop', projectId: 'shop', kind: 'lesson' });
  const away = memories.offer('a', { text: 'of another repository', repository: 'example.com/fernwood/tidewater' });
  assert.deepEqual([here.state, here.projectId, here.repository, here.kind], ['proposed', 'shop', null, 'lesson']);
  assert.deepEqual([away.state, away.projectId, away.repository], ['proposed', null, 'example.com/fernwood/tidewater']);
});

test('an entry that comes back keeps its state and place and what was passed over, and has no session', () => {
  const { memories } = world();
  const made = memories.add('a', { text: 'see a.ts', projectId: 'shop', pinned: true });
  const { id, createdAt } = made;
  const entry = Object.fromEntries(Object.entries(made).filter(([key]) => !['id', 'profileId', 'sourceSessionId'].includes(key)));
  memories.remove(id);
  const back = memories.bringBack('a', { ...entry, repository: 'example.com/fernwood/tidewater', projectId: null, stale: true, staleReason: 'gone' }, ['file:a.ts']);
  assert.notEqual(back.id, id);
  const kept = memories.get(back.id);
  assert.deepEqual([kept.state, kept.pinned, kept.stale, kept.staleReason, kept.sourceSessionId], ['active', true, true, 'gone', null]);
  assert.deepEqual([kept.projectId, kept.repository, kept.createdAt], [null, 'example.com/fernwood/tidewater', createdAt]);
  assert.deepEqual(memories.ignoredOf(back.id), ['file:a.ts']);
});

test('an entry of a place that is not here is changed without moving it', () => {
  const { memories } = world();
  const repository = 'a project that is gone';
  const { id } = memories.offer('a', { text: 'old', repository });
  const changed = memories.change(id, { text: 'new', projectId: null, repository, pinned: true });
  assert.deepEqual([changed.text, changed.repository, changed.pinned], ['new', repository, true]);
  assert.throws(() => memories.change(id, { repository: 'example.com/elsewhere' }), /no such repository/);
  const mine = memories.add('a', { text: 'kept', projectId: 'shop' });
  assert.equal(memories.change(mine.id, { projectId: 'shop' }).projectId, 'shop');
});
