// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The git-mq the packed app carries (src/main/merge-queue/git-mq-bundled.ts): used before an installed one, and copied
// out of an AppImage, whose folder changes at every start.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { bundledGitMq } = require('../src/main/merge-queue/git-mq-bundled');
const { locateGitMq } = require('../src/main/merge-queue/git-mq-program');

function folder(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-mq-bundled-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function app(t) {
  const resources = folder(t);
  fs.mkdirSync(path.join(resources, 'bin'));
  const program = path.join(resources, 'bin', 'git-mq');
  fs.writeFileSync(program, 'the program\n');
  return { resources, program };
}

test('the app\'s program, or none when this copy of the app carries none', (t) => {
  const { resources, program } = app(t);
  assert.equal(bundledGitMq({}, resources), program);
  assert.equal(bundledGitMq({}, folder(t)), null);
  assert.equal(bundledGitMq({}, ''), null);
  assert.equal(bundledGitMq({}), null);
});

test('from an AppImage it runs from the data folder, copied once for each run', (t) => {
  const { resources, program } = app(t);
  const data = folder(t);
  const env = { APPIMAGE: '/tmp/App.AppImage', AXIBOARD_DATA_DIR: data };
  const kept = path.join(data, 'bin', 'git-mq');
  assert.equal(bundledGitMq(env, resources), kept);
  assert.equal(fs.readFileSync(kept, 'utf8'), 'the program\n');
  if (process.platform !== 'win32') assert.equal(fs.statSync(kept).mode & 0o100, 0o100);
  fs.writeFileSync(program, 'newer\n');
  assert.equal(bundledGitMq(env, resources), kept);
  assert.equal(fs.readFileSync(kept, 'utf8'), 'the program\n');
  fs.rmSync(kept);
  bundledGitMq(env, resources);
  assert.equal(fs.readFileSync(kept, 'utf8'), 'newer\n');
});

test('without a data folder of its own the copy is in ~/.axiboard, and one that cannot be written leaves the app\'s', (t) => {
  const { resources, program } = app(t);
  const home = folder(t);
  const saved = { HOME: process.env.HOME, USERPROFILE: process.env.USERPROFILE };
  t.after(() => Object.assign(process.env, saved));
  Object.assign(process.env, { HOME: home, USERPROFILE: home });
  assert.equal(bundledGitMq({ APPIMAGE: 'x' }, resources), path.join(home, '.axiboard', 'bin', 'git-mq'));
  const blocked = path.join(home, 'a-file');
  fs.writeFileSync(blocked, '');
  assert.equal(bundledGitMq({ APPIMAGE: 'x', AXIBOARD_DATA_DIR: blocked }, resources), program);
});

test('it comes before an installed one, and AXIBOARD_GIT_MQ before both', (t) => {
  const { resources, program } = app(t);
  const installed = app(t).program;
  const before = process.resourcesPath;
  t.after(() => { process.resourcesPath = before; });
  process.resourcesPath = resources;
  assert.equal(locateGitMq({ PATH: path.dirname(installed) }), program);
  assert.equal(locateGitMq({ PATH: '', AXIBOARD_GIT_MQ: installed }), installed);
});
