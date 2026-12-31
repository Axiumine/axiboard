// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether what a memory cites is still there (src/main/agents/memory-check.ts) and whether a symbol is in the code
// graphs (symbol-check.ts): an entry is called stale only when that is certain.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { memoryWorld, folderWith, write } = require('./helpers/agent-memory-world');

const { MemoryChecks, FILE_CHECK_MS, SYMBOL_CHECK_MS } = require(paths.file('src/main/agents/memory-check.ts'));
const { hasSymbol } = require(paths.file('src/main/agents/symbol-check.ts'));

const REPO = 'example.com/fernwood/shop';

function setup(t, { symbols = {}, files = { 'src/cart.ts': '', 'package.json': '{"scripts":{"test":"x"}}' } } = {}) {
  const folder = folderWith(t, files);
  const repositories = [
    { key: REPO, projectIds: ['shop'] },
    { key: '/srv/loose', projectIds: [] },
  ];
  const { memories } = memoryWorld({ repositories });
  const clock = { now: 0, step: 0 };
  const asked = [];
  const errors = [];
  const deps = {
    memories,
    foldersOf: () => [folder],
    repositoryFolders: () => [folder],
    projectsOfRepository: (key) => repositories.find((one) => one.key === key)?.projectIds ?? [],
    hasSymbol: (projectId, name) => {
      asked.push([projectId, name]);
      const answer = name in symbols ? symbols[name] : true;
      return answer instanceof Error ? Promise.reject(answer) : Promise.resolve(answer);
    },
    log: { error: (...args) => errors.push(args) },
    nowMs: () => (clock.now += clock.step),
  };
  const add = (text, more = { projectId: 'shop' }) => memories.add('a', { text, ...more }).id;
  const reason = (id) => memories.get(id).staleReason;
  return { checks: new MemoryChecks(deps), memories, deps, folder, clock, asked, errors, add, reason, symbols };
}

test('a file or a script that is gone makes the entry stale, and it comes back when the file does', (t) => {
  const { checks, add, reason, memories, folder } = setup(t);
  const gone = add('The total is in src/total.ts');
  const script = add('Run `npm run build` first');
  const fine = add('The cart is in src/cart.ts and `npm test` checks it');
  checks.files('a', 'shop');
  assert.equal(reason(gone), 'file not found: src/total.ts');
  assert.equal(reason(script), 'script not found: npm run build');
  assert.equal(reason(fine), '');
  assert.deepEqual(
    memories.inUse('a', 'shop').map((entry) => entry.id),
    [fine],
  );
  write(folder, { 'src/total.ts': '' });
  checks.files('a', 'shop');
  assert.equal(reason(gone), '');
});

test('only entries in use of the project or of its repositories are looked at', (t) => {
  const { checks, add, reason } = setup(t);
  const everywhere = add('see src/none.ts', {});
  const ofRepository = add('read src/none.ts', { repository: REPO });
  const loose = add('open src/none.ts', { repository: '/srv/loose' });
  const api = add('change src/none.ts', { projectId: 'api' });
  checks.files('a', 'shop');
  assert.notEqual(reason(ofRepository), '');
  assert.deepEqual([reason(everywhere), reason(loose), reason(api)], ['', '', '']);
  // With no project, every scoped entry.
  checks.files('a', null);
  assert.notEqual(reason(loose), '');
  assert.notEqual(reason(api), '');
  assert.equal(reason(everywhere), '');
});

test('a start spends no more than its time on the files: the rest is looked at later', (t) => {
  const { checks, add, reason, clock } = setup(t);
  const ids = [add('see src/one.ts'), add('see src/two.ts')];
  clock.step = FILE_CHECK_MS * 0.6;
  checks.files('a', 'shop');
  assert.equal(ids.filter((id) => reason(id) !== '').length, 1);
});

test('looking at the files never fails a start', (t) => {
  const { checks, errors, memories } = setup(t);
  t.mock.method(memories, 'list', () => {
    throw new Error('database is locked');
  });
  assert.doesNotThrow(() => checks.files('a', 'shop'));
  assert.match(errors[0][0], /could not be checked/);
});

test('a symbol no graph has makes the entry stale; what cannot be told leaves it as it is', async (t) => {
  const { checks, add, reason, asked, symbols } = setup(t, { symbols: { cartTotal: false } });
  const id = add('Call `Cart.cartTotal()` for the sum');
  assert.equal(await checks.all('a'), 1);
  assert.equal(reason(id), 'symbol not found: Cart.cartTotal');
  assert.deepEqual(asked, [['shop', 'cartTotal']]);
  assert.equal(await checks.all('a'), 0);
  // The files of a start do not clear what only the graph can clear.
  checks.files('a', 'shop');
  assert.equal(reason(id), 'symbol not found: Cart.cartTotal');
  symbols.cartTotal = null;
  assert.equal(await checks.all('a', 'shop'), 0);
  assert.equal(reason(id), 'symbol not found: Cart.cartTotal');
  symbols.cartTotal = true;
  assert.equal(await checks.all('a', 'shop'), 1);
  assert.equal(reason(id), '');
});

test('a missing file is told before any symbol is asked', async (t) => {
  const { checks, add, reason, asked } = setup(t);
  const id = add('`cartTotal` is in src/none.ts');
  await checks.all('a');
  assert.equal(reason(id), 'file not found: src/none.ts');
  assert.deepEqual(asked, []);
});

test('the symbols of a repository are asked to a project that has it, and to none when no project has it', async (t) => {
  const { checks, add, reason, asked } = setup(t, { symbols: { cartTotal: false } });
  const linked = add('use `cartTotal`', { repository: REPO });
  const loose = add('call `cartTotal`', { repository: '/srv/loose' });
  await checks.all('a');
  assert.deepEqual(asked, [['shop', 'cartTotal']]);
  assert.equal(reason(linked), 'symbol not found: cartTotal');
  assert.equal(reason(loose), '');
});

test('a graph that does not answer within the time says nothing', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { checks, add, reason, deps, clock } = setup(t);
  deps.hasSymbol = () => new Promise(() => {});
  const id = add('use `cartTotal`');
  const running = checks.all('a');
  t.mock.timers.tick(SYMBOL_CHECK_MS);
  assert.equal(await running, 0);
  assert.equal(reason(id), '');
  // And with no time left, the graph is not asked.
  let calls = 0;
  deps.hasSymbol = async () => (calls += 1) > 0;
  clock.step = SYMBOL_CHECK_MS;
  assert.equal(await checks.all('a'), 0);
  assert.equal(calls, 0);
});

test('"Verify" looks again at one entry', async (t) => {
  const { checks, add, reason, folder, symbols } = setup(t);
  const id = add('see src/total.ts and `cartTotal`');
  assert.equal(await checks.verify(id, false), 'file not found: src/total.ts');
  write(folder, { 'src/total.ts': '' });
  symbols.cartTotal = false;
  assert.equal(await checks.verify(id, false), 'symbol not found: cartTotal');
  symbols.cartTotal = null;
  assert.equal(await checks.verify(id, false), 'symbol not found: cartTotal');
  assert.equal(reason(id), 'symbol not found: cartTotal');
});

test('"Keep" passes over what is missing now, and not what goes missing later', async (t) => {
  const { checks, add, reason, folder, memories } = setup(t, { symbols: { cartTotal: false } });
  const id = add('see src/total.ts, src/cart.ts and `cartTotal`');
  assert.equal(await checks.verify(id, true), '');
  assert.deepEqual(memories.ignoredOf(id).sort(), ['file:src/total.ts', 'symbol:cartTotal']);
  assert.equal(await checks.all('a'), 0);
  assert.equal(reason(id), '');
  fs.rmSync(path.join(folder, 'src/cart.ts'));
  assert.equal(await checks.all('a'), 1);
  assert.equal(reason(id), 'file not found: src/cart.ts');
});

test('an entry that holds everywhere has no folders: only an absolute path it cites as evidence can be gone', async (t) => {
  const { checks, memories, asked, folder } = setup(t);
  const id = memories.add('a', { text: 'see src/none.ts and `cartTotal`', evidence: [path.join(folder, 'none.ts')] }).id;
  assert.equal(await checks.verify(id, false), `file not found: ${path.join(folder, 'none.ts')}`);
  assert.equal(await checks.verify(id, true), '');
  assert.equal(await checks.verify(id, false), '');
  assert.deepEqual(asked, []);
});

const notIndexed = () => Object.assign(new Error('no graph'), { code: 'not-indexed' });

/** What each folder's graph answers, by the folder's name. */
const graphs = (answers) => ({
  folders: () => Object.keys(answers),
  search: async (_projectId, folder, args) => {
    assert.deepEqual(args, { name_pattern: '^a\\$b$', limit: 1 });
    const answer = answers[folder];
    if (answer instanceof Error) throw answer;
    return answer;
  },
});

test('a symbol is there when one graph has it, whatever the others say', async () => {
  assert.equal(await hasSymbol(graphs({ '/a': { total: 0 }, '/b': { total: 2 } }), 'shop', 'a$b'), true);
  assert.equal(await hasSymbol(graphs({ '/a': new Error('down'), '/b': { rows: [1] } }), 'shop', 'a$b'), true);
});

test('a symbol is not there only when every graph answered so', async () => {
  assert.equal(await hasSymbol(graphs({ '/a': { total: 0 }, '/b': { results: [] } }), 'shop', 'a$b'), false);
});

test('anything else cannot be told', async (t) => {
  const notes = folderWith(t, {});
  const repository = folderWith(t, { '.git/': '' });
  const none = { total: 0 };
  assert.equal(await hasSymbol(graphs({}), 'shop', 'a$b'), null);
  assert.equal(await hasSymbol(graphs({ '/a': none, '/b': { found: 1 } }), 'shop', 'a$b'), null);
  assert.equal(await hasSymbol(graphs({ '/a': none, '/b': new Error('down') }), 'shop', 'a$b'), null);
  // A repository with no graph may have the symbol; a folder of notes has no code to miss.
  assert.equal(await hasSymbol(graphs({ '/a': none, [repository]: notIndexed() }), 'shop', 'a$b'), null);
  assert.equal(await hasSymbol(graphs({ '/a': none, [notes]: notIndexed() }), 'shop', 'a$b'), false);
  assert.equal(await hasSymbol(graphs({ [notes]: notIndexed() }), 'shop', 'a$b'), null);
});

test('the note of where an entry comes from is not looked for as a file', (t) => {
  const { checks, memories, reason } = setup(t);
  const entry = memories.learnt({ profileId: 'a', projectId: 'shop', sessionId: null, evidence: ['quote: it is in src/none.ts', 'source: README.md'], isAccepted: true }, { text: 'learnt', kind: 'fact' });
  checks.files('a', 'shop');
  assert.equal(reason(entry.id), '');
});
