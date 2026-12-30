// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// open_in_axiboard, over testing/manage-app.js with folders that are real.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { addSession, createManageApp, createWorld } = require('../testing/manage-app');

const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-open-')));
process.on('exit', () => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const root = path.join(dir, 'app');
const attached = path.join(dir, 'api');
const outside = path.join(dir, 'outside');
for (const folder of [path.join(root, 'src'), attached, outside]) fs.mkdirSync(folder, { recursive: true });
fs.writeFileSync(path.join(root, 'src', 'main.js'), 'one\ntwo\n');
fs.writeFileSync(path.join(attached, 'notes.md'), '# Notes\n');
// nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- a made-up file of a temporary folder that the tool must not open
fs.writeFileSync(path.join(outside, 'secret.txt'), 'no\n');
fs.writeFileSync(path.join(root, 'data.bin'), Buffer.from([0, 1, 2, 0, 3]));
fs.symlinkSync(path.join(outside, 'secret.txt'), path.join(root, 'way-out.txt'));

const NOT_LOOKING = 'The user is not looking at this session, so nothing was opened.';
const OUTSIDE = 'Only files in the folders of the projects can be opened.';

function appWith(settings) {
  const world = createWorld(settings);
  world.projects[0].root = root;
  world.folders.app = [{ path: attached, mode: 'in-place' }];
  world.live.get('lead').projectPath = root;
  world.looking = 'lead';
  const app = createManageApp(world);
  const open = (args) => app.use('open_in_axiboard', args);
  const no = (args) => app.refused('open_in_axiboard', args);
  return { ...app, open, no };
}

test('nothing opens unless the user looks at the session that asks', async () => {
  const { world, open } = appWith();
  world.looking = 'child';
  for (const args of [
    { op: 'file', path: 'src/main.js' },
    { op: 'project_tab', tab: 'plan' },
    { op: 'session', sessionId: 'child' },
  ]) {
    assert.deepEqual(await open(args), { opened: false, why: NOT_LOOKING });
  }
  assert.deepEqual(world.shown, []);
});

test('a file of a project opens at its line in the panel beside the terminal', async () => {
  const { world, open } = appWith();
  assert.deepEqual(await open({ op: 'file', path: 'src/main.js', line: 2 }), { opened: true });
  assert.deepEqual(await open({ op: 'file', path: path.join(attached, 'notes.md') }), { opened: true });
  const [[channel, sessionId, first], [, , second]] = world.shown;
  assert.deepEqual([channel, sessionId, first.filePath, first.content, first.line], ['mcp-open-file', 'lead', path.join(root, 'src', 'main.js'), 'one\ntwo\n', 2]);
  assert.equal(second.content, '# Notes\n');
  assert.equal('line' in second, false);
});

test('only a file that is in a project, can be shown and hides no diff', async () => {
  const { world, no } = appWith();
  assert.equal(await no({ op: 'file' }), '"file" needs "path".');
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- the path of a made-up file that the tool must refuse, not a secret
  assert.equal(await no({ op: 'file', path: path.join(outside, 'secret.txt') }), OUTSIDE);
  assert.equal(await no({ op: 'file', path: 'way-out.txt' }), OUTSIDE);
  // nosemgrep: ajinabraham.njsscan.generic.hardcoded_secrets.node_secret -- the path of a made-up file that the tool must refuse, not a secret
  assert.equal(await no({ op: 'file', path: '../outside/secret.txt' }), OUTSIDE);
  assert.equal(await no({ op: 'file', path: 'missing.js' }), 'There is no file at this path.');
  assert.equal(await no({ op: 'file', path: 'src' }), 'That is not a file.');
  assert.equal(await no({ op: 'file', path: 'data.bin' }), 'File type cannot be previewed');
  world.pendingDiffs = ['lead'];
  assert.equal(await no({ op: 'file', path: 'src/main.js' }), 'A diff waits for the user in that panel: nothing was opened, so that it stays.');
  assert.deepEqual(world.shown, []);
});

test('a relative path needs a folder of the session, a full one does not', async () => {
  const { world, open, no } = appWith();
  world.live.get('lead').projectPath = null;
  world.cached.get('lead').projectPath = null;
  assert.equal(await no({ op: 'file', path: 'src/main.js' }), 'This session has no folder: give a full path.');
  assert.deepEqual(await open({ op: 'file', path: path.join(root, 'src', 'main.js') }), { opened: true });
});

test('a tab of its project, or of the one it names, opens', async () => {
  const { world, open, no } = appWith();
  assert.deepEqual(await open({ op: 'project_tab', tab: 'plan' }), { opened: true });
  assert.deepEqual(await open({ op: 'project_tab', tab: 'todos', project: 'shop' }), { opened: true });
  assert.deepEqual(world.shown, [
    ['open-in-app', { kind: 'project_tab', projectId: 'app', tab: 'plan' }],
    ['open-in-app', { kind: 'project_tab', projectId: 'shop', tab: 'todos' }],
  ]);
  assert.equal(await no({ op: 'project_tab' }), '"project_tab" needs "tab".');
  assert.equal(await no({ op: 'project_tab', tab: 'plan', project: 'nowhere' }), 'No project named "nowhere".');
  world.rows.get('lead').projectId = null;
  world.cached.get('lead').projectPath = '/tmp/elsewhere';
  world.live.get('lead').projectPath = '/tmp/elsewhere';
  assert.equal(await no({ op: 'project_tab', tab: 'plan' }), 'This session is not in a project: name one with "project".');
});

test('a session it may name opens', async () => {
  const { world, open, no } = appWith();
  addSession(world, 'ended', { live: null });
  assert.deepEqual(await open({ op: 'session', sessionId: 'ended' }), { opened: true });
  assert.deepEqual(await open({ op: 'session', sessionId: 'child' }), { opened: true });
  assert.deepEqual(world.shown.at(-1), ['open-in-app', { kind: 'session', sessionId: 'child' }]);
  assert.equal(await no({ op: 'session' }), '"session" needs "sessionId".');
  assert.equal(await no({ op: 'session', sessionId: 'nobody' }), 'There is no session with this id that you can open.');
  assert.equal(await no({ op: 'session', sessionId: 'stranger' }), 'There is no session with this id that you can open.');
});

test('from a window of its own a session opens files there, and moves the main window nowhere', async () => {
  const { world, open } = appWith();
  world.ownWindows = ['lead'];
  const why = 'This session is in a window of its own: only a file can be opened from there.';
  assert.deepEqual(await open({ op: 'project_tab', tab: 'plan' }), { opened: false, why });
  assert.deepEqual(await open({ op: 'session', sessionId: 'child' }), { opened: false, why });
  assert.deepEqual(await open({ op: 'file', path: 'src/main.js' }), { opened: true });
});

test('a session is opened under the id it has now', async () => {
  const { world, open, control } = appWith();
  control.onLiveEvent('session-forked', ['child', 'child2']);
  world.live.set('child2', { ...world.live.get('child'), sessionId: 'child2' });
  world.rows.set('child2', { ...world.rows.get('child'), sessionId: 'child2' });
  world.live.delete('child');
  assert.deepEqual(await open({ op: 'session', sessionId: 'child' }), { opened: true });
  assert.deepEqual(world.shown, [['open-in-app', { kind: 'session', sessionId: 'child2' }]]);
});

test('one the user gave to read is opened as it was given, after its id moved on', async () => {
  const { world, open, control } = appWith();
  world.activity = { service: { store: { reviewed: () => ['stranger'], continuedFrom: () => [] } } };
  control.onLiveEvent('session-forked', ['stranger', 'stranger2']);
  world.live.delete('stranger');
  assert.deepEqual(await open({ op: 'session', sessionId: 'stranger' }), { opened: true });
  assert.deepEqual(world.shown, [['open-in-app', { kind: 'session', sessionId: 'stranger' }]]);
});
