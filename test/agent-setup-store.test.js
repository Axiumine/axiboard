// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/agent-setup: comparing two versions of a file, and what of them the
// database keeps.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { compareEntries, fingerprint } = require('../src/main/agent-setup/compare');
const { createSetupStore, forgetAgentSetup, setupHash } = require('../src/main/agent-setup/store');
const { createSetupReader } = require('../src/main/agent-setup/read');
const { memoryDatabase } = require('../testing/memory-sqlite');

const entry = (h, n, t) => ({ h, n, ...(t === undefined ? {} : { t }) });
function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-setup-store-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const rows = (database) =>
  database
    .prepare('SELECT * FROM agent_setup ORDER BY projectId, folder')
    .all()
    .map((row) => ({ ...row }));

test('the same entries in the same places are no change', () => {
  assert.equal(compareEntries([entry('a', 1)], [entry('a', 9)]), null);
  assert.equal(compareEntries([], []), null);
  assert.notEqual(fingerprint([entry('a', 1), entry('b', 2)]), fingerprint([entry('b', 1), entry('a', 2)]));
});

test('a file that appears, goes away, changes or is reordered', () => {
  assert.deepEqual(compareEntries([], [entry('a', 1, 'ls')]), { status: 'added', reordered: false, lines: [{ sign: '+', line: 1, text: 'ls' }] });
  assert.deepEqual(compareEntries([entry('a', 1, 'ls')], []), { status: 'removed', reordered: false, lines: [{ sign: '-', line: 1, text: 'ls' }] });
  assert.deepEqual(compareEntries([entry('a', 1), entry('b', 2)], [entry('b', 1), entry('a', 2)]), { status: 'changed', reordered: true, lines: [] });
});

test('each entry counts once, and a text that stays with another value is changed', () => {
  const change = compareEntries([entry('a', 1, 'x'), entry('b', 2, 'k: (hidden)'), entry('c', 3)], [entry('a', 1, 'x'), entry('a', 2, 'x'), entry('d', 3, 'k: (hidden)'), entry('e', 4)]);
  assert.deepEqual(change.lines, [
    { sign: '-', line: 3 },
    { sign: '+', line: 2, text: 'x' },
    { sign: '~', line: 3, text: 'k: (hidden)' },
    { sign: '+', line: 4 },
  ]);
  assert.ok(!JSON.stringify(change).includes('"h"'));
});

test('rows are kept by project and folder, and go with them', () => {
  const database = memoryDatabase();
  const store = createSetupStore(database);
  const files = new Map([['local.sh', { base: [entry('a', 1, 'ls'), entry('b', 2)], told: 'f' }]]);
  store.save('p1', '/one', files);
  store.save('p1', '/two', new Map());
  store.save('p2', '/one', files);
  assert.deepEqual(
    store.read('p1'),
    new Map([
      ['/one', files],
      ['/two', new Map()],
    ]),
  );
  store.save('p1', '/one', new Map());
  assert.equal(store.read('p1').get('/one').size, 0);
  store.remove('p1', '/two');
  assert.deepEqual([...store.read('p1').keys()], ['/one']);
  forgetAgentSetup(database, 'p1');
  assert.deepEqual(
    rows(database).map((row) => row.projectId),
    ['p2'],
  );
  store.clear();
  assert.deepEqual(rows(database), []);
});

test('a project can be forgotten before the table was ever made', () => {
  const database = memoryDatabase();
  forgetAgentSetup(database, 'p1');
  assert.deepEqual(rows(database), []);
});

test('a row that cannot be read holds no accepted version', () => {
  const database = memoryDatabase();
  const store = createSetupStore(database);
  const put = database.prepare('INSERT INTO agent_setup VALUES (?, ?, ?)');
  put.run('p', '/broken', 'not json');
  put.run(
    'p',
    '/odd',
    JSON.stringify({
      a: null,
      b: {
        base: [
          { h: 1, n: 1 },
          { h: 'x', n: 2, t: 3 },
        ],
        told: 4,
      },
    }),
  );
  assert.deepEqual(
    store.read('p'),
    new Map([
      ['/broken', new Map()],
      [
        '/odd',
        new Map([
          ['a', { base: [], told: '' }],
          ['b', { base: [entry('x', 2)], told: '' }],
        ]),
      ],
    ]),
  );
});

test('the key of the fingerprints is made once, for its owner alone', (t) => {
  const dir = folder(t);
  const first = setupHash(dir)('secret');
  assert.match(first, /^[0-9a-f]{64}$/);
  assert.equal(setupHash(dir)('secret'), first);
  const file = path.join(dir, 'agent-setup.key');
  assert.equal(fs.readFileSync(file).length, 32);
  if (process.platform !== 'win32') assert.equal(fs.statSync(file).mode & 0o777, 0o600);
  fs.writeFileSync(file, 'short');
  assert.notEqual(setupHash(dir)('secret'), first);
  assert.equal(fs.readFileSync(file).length, 32);
  fs.rmSync(file);
  fs.mkdirSync(file);
  assert.throws(() => setupHash(dir), { code: 'EISDIR' });
});

test('nothing that was read from a folder reaches the table with its secrets, and a script leaves no text', (t) => {
  const root = folder(t);
  const put = (rel, text) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), text);
  };
  put('local.sh', 'export API_TOKEN=hunter2\ncurl -u bob:hunter3 https://example.test/hunter4\n');
  put('.mcp.json', '{"mcpServers":{"a":{"command":"run","args":["--token","hunter5"],"env":{"K":"hunter6"},"url":"https://u:hunter7@h.test/x"}}}');
  put('.claude/settings.json', '{"env":{"K":"hunter8"},"hooks":{"Stop":[{"hooks":[{"command":"PASS=hunter9 x"}]}]}}');
  put('.claude/hooks/s.sh', 'echo scripttext hunter10\n');
  const setup = createSetupReader(setupHash(folder(t))).read(root);
  const database = memoryDatabase();
  createSetupStore(database).save('p', root, new Map([...setup.files].map(([name, base]) => [name, { base, told: fingerprint(base) }])));
  const kept = JSON.stringify(rows(database));
  assert.ok(!kept.includes('hunter'));
  assert.ok(!kept.includes('scripttext'));
  assert.equal(setup.files.size, 4);
});
