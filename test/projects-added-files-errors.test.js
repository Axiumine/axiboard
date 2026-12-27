// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

test('an added-files that is a file, not a folder, is reported for each upload and each dropped file', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Blocked' });
    const dir = path.join(project.root, 'added-files');
    fs.rmSync(dir, { recursive: true, force: true });
    fs.writeFileSync(dir, 'a file where the folder should be');

    const uploaded = await projects.addProjectFileBytes(project.id, 'a.txt', Buffer.from('x'));
    assert.deepEqual(uploaded.added, []);
    assert.equal(uploaded.errors.length, 1);
    assert.match(uploaded.errors[0], /^a\.txt: /);

    const source = path.join(project.root, 'source.txt');
    fs.writeFileSync(source, 'x');
    const dropped = await projects.addProjectFiles(project.id, [source]);
    assert.deepEqual(dropped.added, []);
    assert.equal(dropped.errors.length, 1);
    assert.match(dropped.errors[0], /^source\.txt: /);
    assert.equal(fs.readFileSync(dir, 'utf8'), 'a file where the folder should be');
  } finally {
    t.cleanup();
  }
});
