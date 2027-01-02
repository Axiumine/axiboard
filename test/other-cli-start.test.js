// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/other-cli-start.ts: the start of a CLI the user added that Axiboard Server's terminal asks, with no window.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { LOCAL_INTERFACE, otherCliStartOf } = require(srcPaths.file('src/main/other-cli-start.ts'));

function setup(answer) {
  const opened = [];
  const emitted = [];
  const fn = (...args) => {
    opened.push(args);
    return answer;
  };
  const start = otherCliStartOf({ getHandler: (channel) => (channel === 'open-terminal' && answer !== undefined ? { fn } : null), emit: (...args) => emitted.push(args) });
  return { start, opened, emitted };
}

test('it opens a terminal of the folder as a window does, marked as this computer, and says the lists changed', async () => {
  const { start, opened, emitted } = setup({ ok: true });
  const started = await start('mine', { projectPath: '/p/app', projectId: 'p', trackId: 'k', command: 'evil' });
  assert.match(started.sessionId, /^[0-9a-f-]{36}$/);
  const [[event, sessionId, projectPath, isNew, options]] = opened;
  assert.equal(event, LOCAL_INTERFACE);
  assert.deepEqual([sessionId, projectPath, isNew], [started.sessionId, '/p/app', true]);
  assert.deepEqual(options, { type: 'terminal', projectId: 'p', trackId: 'k', otherCliId: 'mine' }, 'and nothing else of what was asked');
  assert.deepEqual(emitted, [['projects-changed', 'sessions']]);
});

test('with no project it is filed nowhere, and an id that is none still starts no shell', async () => {
  const { start, opened } = setup({ ok: true });
  await start(undefined, { projectPath: '/p/app' });
  assert.deepEqual(opened[0][4], { type: 'terminal', projectId: null, trackId: null, otherCliId: '' });
});

test('with no folder nothing is asked of open-terminal', async () => {
  const { start, opened, emitted } = setup({ ok: true });
  for (const place of [undefined, null, {}, { projectPath: '' }, { projectPath: 7 }]) assert.deepEqual(await start('mine', place), { error: 'A new session needs a folder' });
  assert.deepEqual([opened, emitted], [[], []]);
});

test("why it does not start is said in open-terminal's words, or in its own when there are none", async () => {
  const gone = setup({ ok: false, error: 'This CLI is gone.' });
  assert.deepEqual(await gone.start('x', { projectPath: '/p' }), { error: 'This CLI is gone.' });
  assert.deepEqual(gone.emitted, []);
  assert.deepEqual(await setup({ ok: false }).start('x', { projectPath: '/p' }), { error: 'Could not start the session' });
  assert.deepEqual(await setup(undefined).start('x', { projectPath: '/p' }), { error: 'Could not start the session' });
});
