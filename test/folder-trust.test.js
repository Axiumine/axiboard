// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/app/folder-trust.ts, renewFolderTrust: before a session that another one or a schedule starts, the trust of
// its project's attached folders is recorded again.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { createFolderTrust } = require(srcPaths.file('src/main/app/folder-trust.ts'));

/** A project with one attached folder, and a Claude config of its own: the real one is never touched. */
function setup(t, listProjectFolders) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-renew-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const file = path.join(temp, 'claude.json');
  fs.writeFileSync(file, '{}');
  const folder = path.join(temp, 'docs');
  fs.mkdirSync(folder);
  const said = [];
  const trust = createFolderTrust({
    claudeAccounts: { each: give => [{ id: 'default', path: give('default') }], configFile: () => file },
    listProjectFolders: listProjectFolders || (id => (id === 'p' ? [{ path: folder }] : [])),
    log: { info: line => said.push(line), warn: line => said.push(line) },
    dialog: {},
  });
  return { trust, folder, said, read: () => JSON.parse(fs.readFileSync(file, 'utf8')) };
}

test('the attached folders of the project are trusted again', async t => {
  const { trust, folder, said, read } = setup(t);
  await trust.renewFolderTrust('p');
  assert.equal(read().projects[folder].hasTrustDialogAccepted, true);
  assert.equal(said.length, 1);
});

test('no project, a project with no folders, or a database that fails: nothing is written', async t => {
  const none = setup(t);
  await none.trust.renewFolderTrust(null);
  await none.trust.renewFolderTrust('other');
  assert.deepEqual(none.read(), {});
  const broken = setup(t, () => { throw new Error('no db'); });
  await broken.trust.renewFolderTrust('p');
  assert.deepEqual(broken.read(), {});
});
