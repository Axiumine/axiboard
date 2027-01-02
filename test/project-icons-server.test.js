// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's picture in Axiboard Server, which has no window to draw with: a small one is kept as it is. A file of its
// own, as a process is a server or a desktop app for its whole life.

const srcPaths = require('../testing/paths');
const fs = require('node:fs');
const path = require('node:path');
const { fileURLToPath } = require('node:url');
const { tmpDir, rm } = require('./helpers/projects-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const { setup } = require('../testing/projects-fixture');

const { holdDataFolder } = require(srcPaths.file('src/main/data-lock.ts'));
const { createIconRenderer } = require(srcPaths.file('project-icon-render'));
const projects = require(srcPaths.file('projects'));

const data = tmpDir('axiboard-server-icons-');
process.env.AXIBOARD_DATA_DIR = data;
test.before(() => assert.equal(holdDataFolder('server'), null));
test.after(() => rm(data));

/** A GIF as far as it is checked: the signature, the size of its screen and its trailer. */
function gif(width, height) {
  const bytes = Buffer.alloc(14);
  bytes[13] = 0x3b;
  bytes.write('GIF89a', 'latin1');
  bytes.writeUInt16LE(width, 6);
  bytes.writeUInt16LE(height, 8);
  return bytes.toString('base64');
}

/** A server's window refuses to draw: none is made. */
class NoWindow {
  constructor() {
    throw new Error('A page: not on a server');
  }
}

test('a picture from a file or a phone is kept as it is, with its real type', async () => {
  const t = setup();
  try {
    const render = createIconRenderer({ BrowserWindow: NoWindow });
    assert.deepEqual(await render('logo.gif', gif(64, 48)), { png: gif(64, 48) });

    const { project } = await projects.createProject({ name: 'Served' });
    const set = projects.setProjectIcon(project.id, gif(64, 48)).project;
    assert.match(set.icon, /^[0-9a-f]{16}$/);
    assert.deepEqual(projects.projectIcon(project.id), { ok: true, icon: set.icon, dataUrl: `data:image/gif;base64,${gif(64, 48)}` });

    assert.match(projects.setProjectIcon(project.id, gif(2000, 48)).error, /^The picture is 2000 × 48 pixels\..*at most 1024 × 1024 pixels and 1 MB\.$/);
    assert.match(projects.setProjectIcon(project.id, Buffer.from('<svg/>').toString('base64')).error, /^An SVG picture has to be drawn/);
    assert.equal(projects.projectIcon(project.id).icon, set.icon, 'a refused one leaves what there was');
    assert.equal(projects.setProjectIcon(project.id, null).project.icon, null);
  } finally {
    t.cleanup();
  }
});

test('a damaged picture is not taken, and one kept before that shows the initials', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Damaged' });
    const cut = Buffer.from(gif(8, 8), 'base64').subarray(0, 13);
    assert.match(projects.setProjectIcon(project.id, cut.toString('base64')).error, /^The picture is damaged: a part of it is cut off or wrong\./);

    // As an earlier version kept it: the file of a version the row names.
    const set = projects.setProjectIcon(project.id, gif(8, 8)).project;
    const dir = path.dirname(fileURLToPath(set.iconUrl));
    const version = '0123456789abcdef';
    fs.writeFileSync(path.join(dir, `${project.id}-${version}.png`), cut);
    t.db.updateProject(project.id, { icon: version });
    assert.deepEqual(projects.projectIcon(project.id), { ok: true, icon: null, dataUrl: null });
    assert.deepEqual(projects.projectIcon(project.id), { ok: true, icon: null, dataUrl: null }, 'asked again');
    // One that cannot be read at all shows them too, and is looked at again.
    const folder = 'fedcba9876543210';
    fs.mkdirSync(path.join(dir, `${project.id}-${folder}.png`));
    t.db.updateProject(project.id, { icon: folder });
    assert.deepEqual(projects.projectIcon(project.id), { ok: true, icon: null, dataUrl: null });
  } finally {
    t.cleanup();
  }
});
