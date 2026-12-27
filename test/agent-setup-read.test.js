// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/agent-setup/read.ts: which files of a project's folders are read,
// how far, and what is kept of them between two readings.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createSetupReader, setupFolders } = require('../src/main/agent-setup/read');

const hash = (original) => require('crypto').createHash('sha256').update(original).digest('hex');

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-setup-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const put = (root, rel, text) => {
  fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
  fs.writeFileSync(path.join(root, rel), text);
};
const link = (t, target, at) => {
  fs.mkdirSync(path.dirname(at), { recursive: true });
  try {
    fs.symlinkSync(target, at);
    return true;
  } catch {
    t.skip('no links here');
    return false;
  }
};
const shown = (setup) => Object.fromEntries([...setup.files].map(([name, entries]) => [name, entries.map((entry) => entry.t ?? entry.n)]));
/** A system call that refuses the paths ending in `ending`, as a file of another user would. */
function refuse(t, name, ending) {
  const real = fs[name];
  t.mock.method(fs, name, (file, ...rest) => {
    if (String(file).endsWith(ending)) throw Object.assign(new Error('refused'), { code: 'EACCES' });
    return real(file, ...rest);
  });
}

test('the project folder and each attached one, once each', (t) => {
  const root = folder(t),
    other = folder(t),
    alias = path.join(folder(t), 'alias');
  assert.deepEqual(setupFolders(root, [other, root, other]), [root, other]);
  if (link(t, other, alias)) assert.deepEqual(setupFolders(root, [alias, other]), [root, alias]);
});

test('the files of the table and the scripts, each with what it says; the rest is not read', (t) => {
  const root = folder(t);
  put(root, 'local.sh', '\uFEFFA=1\n');
  put(root, '.mcp.json', '{"a": "x"}');
  put(root, '.claude/settings.json', '{"permissions": {"allow": ["x"]}, "hooks": {"Stop": []}}');
  put(root, '.claude/settings.local.json', '{"env": {"A": "1"}, "model": "m"}');
  put(root, '.codex/hooks.json', '{"Stop": 1}');
  put(root, 'opencode.jsonc', '{"model": "m", "plugin": ["p"]}');
  put(root, '.opencode/opencode.json', '{"plugin": []}');
  put(root, '.claude/hooks/a/b/deep.sh', 'echo 1\n\necho 2\n');
  put(root, '.claude/hooks/a/b/c/too-deep.sh', 'x');
  put(root, '.claude/hooks/node_modules/dep.js', 'x');
  put(root, '.opencode/plugin/p.js', 'x');
  put(root, '.opencode/plugins/q.js', 'x');
  put(root, 'README.md', 'x');
  fs.mkdirSync(path.join(root, 'opencode.json'));
  const setup = createSetupReader(hash).read(root);
  assert.deepEqual(shown(setup), {
    'local.sh': ['A=••••'],
    '.mcp.json': ['a: (hidden)'],
    '.claude/settings.local.json': ['env.A: (hidden)'],
    '.codex/hooks.json': ['Stop: (hidden)'],
    'opencode.jsonc': ['plugin: p'],
    '.claude/hooks/a/b/deep.sh': [1, 3],
    '.opencode/plugin/p.js': [1],
    '.opencode/plugins/q.js': [1],
  });
  assert.deepEqual(setup.unread, []);
});

test('a file that says nothing is as one that is not there; a folder that is not there is null', (t) => {
  const root = folder(t);
  put(root, 'local.sh', '# nothing yet\n\n');
  put(root, '.mcp.json', '');
  const reader = createSetupReader(hash);
  assert.equal(reader.read(root).files.size, 0);
  assert.equal(reader.read(path.join(root, 'gone')), null);
  assert.equal(reader.read(path.join(root, 'local.sh')), null);
  put(root, '.claude', 'a file where the folder would be');
  assert.deepEqual(reader.read(root).unread, []);
});

test('a big or binary file is compared whole, by size and date above a megabyte', (t) => {
  const root = folder(t);
  const reader = createSetupReader(hash);
  put(root, 'local.sh', `TOKEN=hunter2\n${'# x\n'.repeat(20000)}`);
  put(root, '.claude/hooks/tool', Buffer.from([1, 0, 2]));
  put(root, '.claude/hooks/huge', 'x'.repeat(1024 * 1024 + 1));
  const before = reader.read(root);
  assert.deepEqual(shown(before), { 'local.sh': ['too large to compare'], '.claude/hooks/huge': ['too large to compare'], '.claude/hooks/tool': ['too large to compare'] });
  assert.ok(!JSON.stringify([...before.files]).includes('hunter2'));
  fs.utimesSync(path.join(root, '.claude/hooks/huge'), new Date(1000), new Date(1000));
  assert.notDeepEqual(reader.read(root).files.get('.claude/hooks/huge'), before.files.get('.claude/hooks/huge'));
});

test('past fifty scripts the names of the others are compared together', (t) => {
  const root = folder(t);
  for (let i = 0; i < 52; i++) put(root, `.claude/hooks/h${String(i).padStart(2, '0')}`, 'x');
  const reader = createSetupReader(hash);
  const first = reader.read(root).files;
  assert.equal(first.size, 51);
  assert.equal(first.has('.claude/hooks/h50'), false);
  assert.equal(first.get('.claude/hooks/')[0].t, 'more than 50 files');
  put(root, '.claude/hooks/zz', 'x');
  assert.notDeepEqual(reader.read(root).files.get('.claude/hooks/'), first.get('.claude/hooks/'));
});

test('local.sh and the JSON files are followed through a link; a link among the scripts is not', (t) => {
  const root = folder(t),
    outside = folder(t);
  put(outside, 'env.sh', 'A=1\n');
  put(outside, 'dir/s.sh', 'x');
  if (!link(t, path.join(outside, 'env.sh'), path.join(root, 'local.sh'))) return;
  link(t, path.join(outside, 'dir'), path.join(root, '.claude/hooks/out'));
  const reader = createSetupReader(hash);
  const before = reader.read(root);
  assert.deepEqual(shown(before), { 'local.sh': ['A=••••'], '.claude/hooks/out': ['a link'] });
  fs.rmSync(path.join(root, '.claude/hooks/out'));
  link(t, outside, path.join(root, '.claude/hooks/out'));
  assert.notEqual(reader.read(root).files.get('.claude/hooks/out')[0].h, before.files.get('.claude/hooks/out')[0].h);
});

test('what cannot be read is said, not taken for removed', (t) => {
  const root = folder(t);
  put(root, 'local.sh', 'A=1');
  put(root, '.claude/hooks/s.sh', 'x');
  put(root, '.opencode/plugins/p.js', 'x');
  if (!link(t, 'nowhere', path.join(root, '.opencode/plugin/l'))) return;
  refuse(t, 'readFileSync', 'local.sh');
  refuse(t, 'readlinkSync', path.join('plugin', 'l'));
  refuse(t, 'readdirSync', path.join('.opencode', 'plugins'));
  const setup = createSetupReader(hash).read(root);
  assert.deepEqual(setup.unread, ['local.sh', '.opencode/plugin/l', '.opencode/plugins/']);
  assert.deepEqual([...setup.files.keys()], ['.claude/hooks/s.sh']);
});

test('a link that goes away while it is read is left out', (t) => {
  const root = folder(t);
  if (!link(t, 'nowhere', path.join(root, '.claude/hooks/l'))) return;
  t.mock.method(fs, 'readlinkSync', () => {
    throw Object.assign(new Error('gone'), { code: 'ENOENT' });
  });
  const setup = createSetupReader(hash).read(root);
  assert.deepEqual([setup.files.size, setup.unread], [0, []]);
});

test('a file that did not change is not read again, until the cache is cleared', (t) => {
  const root = folder(t);
  put(root, 'local.sh', 'A=1');
  const reader = createSetupReader(hash);
  reader.read(root);
  const reads = t.mock.method(fs, 'readFileSync').mock;
  reader.read(root);
  assert.equal(reads.callCount(), 0);
  reader.clear();
  reader.read(root);
  assert.equal(reads.callCount(), 1);
  put(root, 'local.sh', 'A=12');
  assert.equal(reader.read(root).files.get('local.sh')[0].h, hash('A=12'));
});

test("what a system or Python makes by itself among the scripts is nobody's script", (t) => {
  const root = folder(t);
  for (const name of ['h.py', '.DS_Store', 'Thumbs.db', '__pycache__/u.cpython-312.pyc', 'sub/desktop.ini', 'alone.pyc']) put(root, `.claude/hooks/${name}`, 'x');
  assert.deepEqual([...createSetupReader(hash).read(root).files.keys()], ['.claude/hooks/alone.pyc', '.claude/hooks/h.py']);
});

test('a folder of scripts that a link leads out of the project is not listed', (t) => {
  const root = folder(t),
    outside = folder(t),
    inside = folder(t);
  put(outside, 'private-notes.txt', 'y');
  if (!link(t, outside, path.join(root, '.claude/hooks'))) return;
  put(inside, 'shared/s.sh', 'x');
  link(t, path.join(inside, 'shared'), path.join(inside, '.claude/hooks'));
  const reader = createSetupReader(hash);
  assert.deepEqual(shown(reader.read(root)), { '.claude/hooks/': ['a link'] });
  assert.deepEqual([...reader.read(inside).files.keys()], ['.claude/hooks/s.sh']);
  // Through the folder above it too.
  const above = folder(t);
  put(outside, 'hooks/p.sh', 'x');
  link(t, outside, path.join(above, '.claude'));
  assert.deepEqual(shown(reader.read(above)), { '.claude/hooks/': ['a link'] });
});

test('the walk of a folder of scripts stops once it has enough names', (t) => {
  const root = folder(t);
  for (let i = 0; i < 500; i++) put(root, `.claude/hooks/h${String(i).padStart(3, '0')}`, 'x');
  const reader = createSetupReader(hash);
  const more = reader.read(root).files.get('.claude/hooks/');
  put(root, '.claude/hooks/zz/late', 'x');
  assert.deepEqual(reader.read(root).files.get('.claude/hooks/'), more);
});
