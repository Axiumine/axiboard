// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a text cites of a project and whether it is gone (src/main/agents/references.ts), and the report of a project
// (reference-report.ts): only what is certain is said to be gone.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const paths = require('../testing/paths');
const { agentDatabase, profile, folderWith, write } = require('./helpers/agent-memory-world');

const { MOST_READ, diskFs, codeOfText, referenceOf, referencesIn, goneText, isFileGone, scriptNames, goneOf } = require(paths.file('src/main/agents/references.ts'));
const { invalidReferences } = require(paths.file('src/main/agents/reference-report.ts'));

const file = (value) => ({ kind: 'file', value });
const script = (value) => ({ kind: 'script', value });
const symbol = (value) => ({ kind: 'symbol', value });

test('paths, scripts and code symbols are read from a text; prose and addresses are not', () => {
  const text = 'See src/a.ts:12: and (lib/b.js). Then `npm run build`, pnpm test and `Cart.total()`, `cartTotal`. ' + 'Not https://example.com/a.js, //host/x.js, a/b, and/or, ./x, `lower`, `MyThing is here` nor yarn run lint.';
  assert.deepEqual(referencesIn(text), [file('src/a.ts'), file('lib/b.js'), script('build'), script('test'), script('lint'), symbol('Cart.total'), symbol('cartTotal')]);
});

test('the code of a text is what is between backticks and in its fences', () => {
  assert.deepEqual(codeOfText('a `one` b\n```sh\nmake all\n\n```\nprose\n~~~\nx()\n~~~\n`two`'), ['one', 'two', 'make all', 'x()']);
});

test('evidence names a script, a path or a symbol, or nothing', () => {
  assert.deepEqual(referenceOf(' npm run build '), script('build'));
  assert.deepEqual(referenceOf('npm test'), script('test'));
  assert.equal(referenceOf('npm run'), null);
  assert.deepEqual(referenceOf('npm'), symbol('npm'));
  assert.equal(referenceOf('npm install left-pad'), null);
  assert.equal(referenceOf('npm run a b'), null);
  assert.deepEqual(referenceOf('src/a.ts:3'), file('src/a.ts'));
  assert.deepEqual(referenceOf('package.json.'), file('package.json'));
  assert.deepEqual(referenceOf('.env.sh'), file('.env.sh'));
  assert.deepEqual(referenceOf('.yml'), file('.yml'));
  assert.deepEqual(referenceOf('Cart.total()'), symbol('Cart.total'));
  assert.deepEqual(referenceOf('total'), symbol('total'));
  assert.equal(referenceOf('the cart'), null);
  assert.equal(referenceOf('https://example.com'), null);
  assert.equal(referenceOf('a+b'), null);
  assert.equal(referenceOf('.'), null);
});

test('what is gone is told in words', () => {
  assert.equal(goneText(script('build')), 'script not found: npm run build');
  assert.equal(goneText(file('a.ts')), 'file not found: a.ts');
  assert.equal(goneText(symbol('total')), 'symbol not found: total');
});

test('a file cited as evidence is gone only when it is in no folder under the project', (t) => {
  const root = folderWith(t, { 'src/cart/cart.ts': '', 'node_modules/pkg/only.ts': '' });
  const gone = (value) => isFileGone(value, { folders: [root] }, { asEvidence: true });
  assert.equal(gone('cart.ts'), false);
  assert.equal(gone('cart/cart.ts'), false);
  assert.equal(gone('src/cart/cart.ts'), false);
  assert.equal(gone('nowhere.ts'), true);
  assert.equal(gone('only.ts'), true);
  assert.equal(gone('/nonexistent/fernwood/a.ts'), true);
  assert.equal(gone(path.join(root, 'src/cart/cart.ts')), false);
});

test('a file met in a text is gone only when it was certainly meant of these folders', (t) => {
  const root = folderWith(t, { 'src/a.ts': '', 'docs/x.md': '' });
  const from = path.join(root, 'docs');
  const gone = (value, place = { folders: [root] }) => isFileGone(value, place, { asEvidence: false });
  assert.equal(gone('src/b.ts'), true);
  assert.equal(gone('./b.ts'), true);
  assert.equal(gone('lib/b.ts'), false);
  assert.equal(gone('../other/b.ts'), false);
  assert.equal(gone('b.ts'), false);
  assert.equal(gone('x.md', { folders: [root], from }), false);
  assert.equal(gone('/nonexistent/fernwood/a.ts'), false);
  // Built, of the home, empty, or with no folder on the disk: nothing is said.
  for (const value of ['dist/a.js', 'node_modules/x/y.js', '~/a.ts', './']) assert.equal(gone(value), false, value);
  assert.equal(gone('src/b.ts', { folders: [path.join(root, 'gone')] }), false);
});

test('a project with too many folders to search is told nothing is gone', () => {
  const many = { exists: (target) => target === '/p', read: () => null, folders: () => ['a', 'b'] };
  assert.equal(isFileGone('x.ts', { folders: ['/p'] }, { asEvidence: true }, many), false);
});

test('the scripts are those of every package.json, two folders deep', (t) => {
  const root = folderWith(t, {
    'package.json': '{"scripts":{"one":"x"}}',
    'apps/web/package.json': '{"scripts":{"two":"x"}}',
    'apps/web/deep/package.json': '{"scripts":{"three":"x"}}',
    'node_modules/p/package.json': '{"scripts":{"four":"x"}}',
    '.hidden/package.json': '{"scripts":{"five":"x"}}',
    'broken/package.json': '{',
  });
  assert.deepEqual([...scriptNames([root])].sort(), ['one', 'two']);
  assert.equal(scriptNames([folderWith(t, {})]), null);
  assert.equal(scriptNames([path.join(root, 'none')]), null);
});

test('a text that is too long, a folder or a device is read as not there, without waiting', (t) => {
  const root = folderWith(t, { 'big.md': 'x'.repeat(MOST_READ + 1), 'ok.md': 'y', 'sub/': '' });
  assert.equal(diskFs.read(path.join(root, 'ok.md')), 'y');
  assert.equal(diskFs.read(path.join(root, 'big.md')), null);
  assert.equal(diskFs.read(path.join(root, 'sub')), null);
  fs.symlinkSync('/dev/zero', path.join(root, 'CLAUDE.md'));
  assert.equal(diskFs.read(path.join(root, 'CLAUDE.md')), null);
  assert.deepEqual(diskFs.folders(root), ['sub']);
  assert.deepEqual(diskFs.folders(path.join(root, 'none')), []);
});

test('of several references only the files and scripts certainly gone are told', () => {
  const looked = { evidence: new Set(), place: { folders: [] }, scripts: () => new Set(['test']) };
  assert.deepEqual(goneOf([script('test'), script('build'), symbol('total'), file('src/a.ts')], looked), [script('build')]);
  assert.deepEqual(goneOf([script('build')], { ...looked, scripts: () => null }), []);
});

function report(t, files) {
  const { db, store } = agentDatabase();
  store.insert(profile('a', { name: 'Ada' }), 'user');
  const folder = folderWith(t, files);
  const link = (sessionId, projectId) => db.prepare('INSERT INTO agent_profile_sessions (sessionId, profileId, profileName, revision, how, projectId, startedAt) VALUES (?, ?, ?, ?, ?, ?, ?)').run(sessionId, 'a', 'Ada', 1, 'started', projectId, 't');
  const skill = (name, body, on = 1, source = '') => db.prepare('INSERT INTO agent_profile_skills (id, profileId, name, description, body, "on", source, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)').run(name, 'a', name, 'd', body, on, source, 't', 't');
  const memory = (id, { projectId = null, repository = null, stale = 1, state = 'active' }) =>
    db.prepare('INSERT INTO agent_profile_memory (id, profileId, projectId, repository, kind, text, state, "by", stale, staleReason, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)').run(id, 'a', projectId, repository, 'fact', id, state, 'user', stale, `file not found: ${id}.ts`, 't', id);
  const deps = { db, foldersOf: () => [folder], repositoryKeys: () => ['repo-key'] };
  return { folder, deps, link, skill, memory };
}

test('the report names the instruction files, the skills and the stale memories of a project', (t) => {
  const { folder, deps, link, skill, memory } = report(t, {
    'CLAUDE.md': 'see src/gone.ts and `npm run nope`; also `npm run lint`',
    'AGENTS.md': 'see src/gone.ts and `npm run nope`; also `npm run lint`',
    '.claude/CLAUDE.md': 'read ./notes.md',
    'src/here.ts': '',
    'package.json': '{"scripts":{"lint":"x"}}',
  });
  link('s1', 'shop');
  skill('deploy', 'run src/old.sh');
  skill('off', 'run src/old-off.sh', 0);
  // One published for everyone: what its text names is an example.
  skill('published', 'run src/old-example.sh', 1, 'https://example.com/skills/published');
  memory('mine', { projectId: 'shop' });
  memory('shared', { repository: 'repo-key' });
  memory('elsewhere', { projectId: 'api' });
  memory('waiting', { projectId: 'shop', state: 'proposed' });
  memory('fine', { projectId: 'shop', stale: 0 });
  const name = path.basename(folder);
  const where = (one) => [one.where, one.profileId, one.tab, one.text];
  assert.deepEqual(invalidReferences(deps, 'shop').map(where), [
    [`${name}/CLAUDE.md`, null, null, 'file not found: src/gone.ts'],
    [`${name}/CLAUDE.md`, null, null, 'script not found: npm run nope'],
    [`${name}/.claude/CLAUDE.md`, null, null, 'file not found: ./notes.md'],
    ['Ada, skill deploy', 'a', 'skills', 'file not found: src/old.sh'],
    ['Ada, memory', 'a', 'memory', 'file not found: shared.ts'],
    ['Ada, memory', 'a', 'memory', 'file not found: mine.ts'],
  ]);
  // The skills of an agent that never worked in this project are not its concern.
  assert.equal(
    invalidReferences(deps, 'api').some((one) => one.tab === 'skills'),
    false,
  );
});

test('a project with no package.json says nothing of scripts, and the report is cut at 200', (t) => {
  const { folder, deps } = report(t, { 'CLAUDE.md': '`npm run nope` `npm run other`' });
  assert.deepEqual(invalidReferences(deps, 'shop'), []);
  write(folder, { 'CLAUDE.md': Array.from({ length: 250 }, (_one, at) => `./f${at}.ts`).join(' ') });
  assert.equal(invalidReferences({ ...deps, fs: diskFs }, 'shop').length, 200);
});
