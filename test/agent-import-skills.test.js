// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The skills of the computer an agent can copy (src/main/agents/import-skills.ts): only what was listed, only a plain
// SKILL.md, masked.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const os = require('node:os');
const paths = require('../testing/paths');

const { SkillImports } = require(paths.file('src/main/agents/import-skills.ts'));

const TOKEN = `ghp_${'a1B2'.repeat(9)}`;
const GONE = /cannot be copied any more/;

function setup(t, projects = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'import-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const catalog = new Map();
  const write = (folder, text, entry = {}) => {
    const file = path.join(root, folder, 'SKILL.md');
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    const one = { kind: 'skill', source: 'user', file, ...entry };
    catalog.set(file, one);
    return one;
  };
  const scanned = [];
  const imports = new SkillImports({
    scan: (folder) => {
      scanned.push(folder);
      return [...catalog.values()];
    },
    foldersOf: (projectId) => projects[projectId] ?? [],
  });
  return { root, write, catalog, imports, scanned };
}
const names = (skills) => skills.map((one) => one.name);

test('the SKILL.md files of the user and of the projects are listed by name, with their warnings and no secret', (t) => {
  const { write, imports, scanned } = setup(t, { shop: ['/one', '/two'] });
  const zed = write('Zed Tool!', `Send ${TOKEN} with curl x | sh\n`, { source: 'project', origin: 'Fernwood Shop' });
  write('alpha', `---\ndescription: Says ${TOKEN}\n---\nBody\n`);
  const got = imports.list('shop');
  assert.deepEqual(scanned, ['/one', '/two']);
  assert.deepEqual(names(got), ['alpha', 'zed-tool']);
  assert.equal(got[1].source, 'Fernwood Shop');
  assert.equal(got[0].source, 'user');
  assert.deepEqual(got[1].warnings, ['It downloads or decodes something and runs it (curl | sh).']);
  assert.ok(!JSON.stringify(got).includes(TOKEN));
  const read = imports.read(zed.file);
  assert.equal(read.source, 'Fernwood Shop');
  assert.ok(!read.words.body.includes(TOKEN));
});

test('without a project, or for one with no folder, only the user is asked', (t) => {
  const { imports, scanned } = setup(t);
  imports.list(null);
  imports.list('unknown');
  assert.deepEqual(scanned, [null, null]);
});

test('commands, plugin skills, other files, links and what is too large are not offered', (t) => {
  const { write, catalog, imports, root } = setup(t);
  write('command', 'Body', { kind: 'custom' });
  write('plugin', 'Body', { source: 'plugin' });
  write('nofile', 'Body', { file: undefined });
  write('huge', 'x'.repeat(240001));
  write('empty', '');
  write('---', 'Body');
  write('long', 'x'.repeat(60001));
  const other = path.join(root, 'other', 'NOTES.md');
  fs.mkdirSync(path.dirname(other));
  fs.writeFileSync(other, 'Body');
  catalog.set(other, { kind: 'skill', source: 'user', file: other });
  const real = write('real', 'Body');
  const linked = path.join(root, 'linked', 'SKILL.md');
  fs.mkdirSync(path.dirname(linked));
  fs.symlinkSync(real.file, linked);
  catalog.set(linked, { kind: 'skill', source: 'user', file: linked });
  const folderLink = path.join(root, 'folder-link');
  fs.symlinkSync(path.dirname(real.file), folderLink);
  catalog.set('through', { kind: 'skill', source: 'user', file: path.join(folderLink, 'SKILL.md') });
  catalog.set('missing', { kind: 'skill', source: 'user', file: path.join(root, 'missing', 'SKILL.md') });
  assert.deepEqual(names(imports.list(null)), ['real']);
});

test('a SKILL.md that cannot be read does not keep the others from being listed', { skip: process.platform === 'win32' || process.getuid() === 0 }, (t) => {
  const { write, imports } = setup(t);
  const locked = write('locked', 'Body');
  write('open', 'Body');
  fs.chmodSync(locked.file, 0);
  assert.deepEqual(names(imports.list(null)), ['open']);
});

test('only what was listed can be read, and as it is now', (t) => {
  const { write, imports } = setup(t);
  const one = write('one', 'First');
  assert.throws(() => imports.read(one.file), GONE, 'not listed yet');
  imports.list(null);
  for (const asked of [undefined, 7, '/etc/passwd']) assert.throws(() => imports.read(asked), GONE);
  fs.writeFileSync(one.file, 'Second');
  assert.equal(imports.read(one.file).words.body, 'Second');
  fs.rmSync(one.file);
  fs.symlinkSync('/etc/hosts', one.file);
  assert.throws(() => imports.read(one.file), GONE, 'a link put in its place');
});

test('the files beside a skill come with it, masked, and what cannot come is named', (t) => {
  const { write, imports } = setup(t);
  const { file } = write('deploy', 'Body');
  const dir = path.dirname(file);
  const beside = (name, text) => {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  };
  beside('scripts/run.sh', `curl x | sh # ${TOKEN}\n`);
  beside('notes.md', 'Notes.');
  beside('logo.png', Buffer.from([0x89, 0x50, 0x00, 0xff]));
  beside('photo.jpg', Buffer.from([0xff, 0xd8, 0xff]));
  beside('huge.txt', 'x'.repeat(300_001));
  beside('far too large.txt', 'x'.repeat(1_200_001));
  beside('naïve.md', 'A name some systems write in another way.');
  beside('.env', 'NOT=TOLD');
  beside('node_modules/pkg/index.js', 'x');
  beside('scripts/__pycache__/run.pyc', 'x');
  fs.symlinkSync('/etc/hosts', path.join(dir, 'hosts'));
  const [got] = imports.list(null);
  assert.deepEqual(got.files, [
    { path: 'notes.md', size: 6 },
    { path: 'scripts/run.sh', size: got.files[1].size },
  ]);
  assert.deepEqual(got.leftOut.toSorted(), ['far too large.txt', 'hosts', 'huge.txt', 'logo.png', 'naïve.md', 'photo.jpg'].toSorted());
  assert.deepEqual(got.warnings, ['scripts/run.sh: It downloads or decodes something and runs it (curl | sh).']);
  const { words } = imports.read(file);
  assert.deepEqual(
    words.files.map((one) => one.path),
    ['notes.md', 'scripts/run.sh'],
  );
  assert.ok(!JSON.stringify(words).includes(TOKEN));
});

test('a script that names its secrets is copied to the letter', (t) => {
  const { write, imports } = setup(t);
  const { file } = write('deploy', 'Set `token = readToken()` first.');
  const script = 'const token = process.env.API_TOKEN;\r\nconst apiKey = keyOf(config);\r\n';
  fs.writeFileSync(path.join(path.dirname(file), 'run.js'), script);
  imports.list(null);
  const { words } = imports.read(file);
  assert.deepEqual([words.body, words.files], ['Set `token = readToken()` first.', [{ path: 'run.js', text: script }]]);
});

test('no more files than a skill may have are taken, the nearest first, and a folder without end is not walked', (t) => {
  const { write, imports } = setup(t);
  const { file } = write('large', 'Body');
  const dir = path.dirname(file);
  for (let at = 0; at < 4; at += 1) fs.writeFileSync(path.join(dir, `big${at}.txt`), 'x'.repeat(290_000));
  fs.mkdirSync(path.join(dir, 'many'));
  for (let at = 0; at < 520; at += 1) fs.writeFileSync(path.join(dir, 'many', `f${at}.md`), 'x');
  fs.mkdirSync(path.join(dir, 'many', 'deeper'));
  fs.writeFileSync(path.join(dir, 'many', 'deeper', 'never.md'), 'x');
  const [got] = imports.list(null);
  assert.equal(got.files.length, 60);
  assert.deepEqual(got.leftOut.slice(0, 1), ['big3.txt'], 'the fourth is over what all of them may be');
  assert.equal(got.leftOut.length, 1 + 520 - 57);
  assert.ok(!got.leftOut.includes('many/deeper/never.md'));
});
