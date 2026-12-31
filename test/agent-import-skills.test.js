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
