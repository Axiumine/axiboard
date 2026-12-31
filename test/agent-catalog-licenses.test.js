// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/agent-catalog-licenses.js: the repositories the agent catalog was made from, each once in the notices.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { RULE, components, licenceOf, repositoryOf } = require('../scripts/agent-catalog-licenses');

const COMMIT = 'a'.repeat(40);
const source = (repository, name) => `https://github.com/${repository}/tree/${COMMIT}/skills/${name}`;

/** A catalog of skills given as [name, repository, licence, text of its LICENSE.txt]. */
function made(t, skills) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'catalog-licenses-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, , , text] of skills) {
    fs.mkdirSync(path.join(dir, 'skills', name), { recursive: true });
    fs.writeFileSync(path.join(dir, 'skills', name, 'LICENSE.txt'), text);
  }
  const list = skills.map(([name, repository, license]) => ({ name, source: source(repository, name), license }));
  fs.writeFileSync(path.join(dir, 'catalog.json'), JSON.stringify({ upstream: { repository: 'https://github.com/demo/agents', commit: COMMIT, license: 'MIT' }, skills: list }));
  fs.writeFileSync(path.join(dir, 'NOTICE.txt'), 'The texts of some agents. MIT.');
  return dir;
}

const text = (licence, about = 'about') => `${about}\n\n${RULE}\n\n${licence}\n`;

test('the skills of a repository under one text are one work, and the texts of the agents another', (t) => {
  const dir = made(t, [
    ['one', 'demo/skills', 'MIT', text('MIT of demo', 'about one')],
    ['two', 'other/skills', 'Apache-2.0', text(`Apache\n${RULE}\nand its notice`)],
    ['three', 'demo/skills', 'MIT', text('MIT of demo', 'about three')],
    ['four', 'demo/skills', 'MIT', text('MIT of somebody else')],
  ]);
  const works = components(dir);
  assert.deepEqual(
    works.map(({ name, license, url, text: licence }) => [name, license, url, licence]),
    [
      ['demo/agents', 'MIT', 'https://github.com/demo/agents', 'The texts of some agents. MIT.'],
      ['demo/skills', 'MIT', 'https://github.com/demo/skills', 'MIT of demo'],
      ['other/skills', 'Apache-2.0', 'https://github.com/other/skills', `Apache\n${RULE}\nand its notice`],
      ['demo/skills', 'MIT', 'https://github.com/demo/skills', 'MIT of somebody else'],
    ],
  );
  assert.match(works[1].note, /^Skills of the agent catalog: one, three\./);
});

test('a skill with no licence below the line, or from no commit of a repository, stops the build', (t) => {
  const dir = made(t, [['bare', 'demo/skills', 'MIT', `about\n\n${RULE}\n\n`]]);
  assert.throws(() => licenceOf(dir, 'bare'), /bare: its LICENSE\.txt has no licence below the line/);
  assert.throws(() => repositoryOf({ name: 'x', source: 'https://github.com/demo/skills/tree/main/x', license: 'MIT' }), /x: its source is no folder/);
});

test('the catalog of the app is read when no folder is given', () => {
  assert.equal(components()[0].name, 'msitarzewski/agency-agents');
});
