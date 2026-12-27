// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session's agent tells the user (session-control.ts): notify_user, and a
// message to "owner". notification-center.ts keeps them (notification-center.test.js).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { createSessionControl } = require(paths.file('session-control'));
const { createSquadStore } = require(paths.file('squad-store'));

const OFF = 'The user has turned off notifications.';

/** One running session, 'alone', and what the user is told: refused with `error`, when there is one. */
function setup(t, { error } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-notify-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const told = [];
  const rows = new Map();
  const state = { sessionId: 'alone', type: 'cli', runtime: 'claude', projectPath: '/demo', exited: false };
  const control = createSessionControl({
    db: {
      getMeta: (id) => rows.get(id),
      getCachedSessionInfo: () => null,
      setSessionLaunch: (id, link) => {
        rows.set(id, link);
      },
      squadMembers: () => [{ sessionId: 'alone', squadName: 'lead' }],
    },
    projects: { listProjects: () => [], listProjectFolders: () => [], listTracks: () => [] },
    liveState: (id) => (id === 'alone' ? state : null),
    liveStates: () => [state],
    settingsFor: () => ({ agentSessions: true }),
    newId: () => 'squad',
    log: { error: (...args) => assert.fail(args.join(' ')) },
    squads: createSquadStore({ dir }),
    notify: (id, sent) => {
      told.push([id, sent]);
      return error ? { error } : { id: 1 };
    },
  });
  return { told, rows, call: (tool, args) => control.call('alone', tool, args), story: () => fs.readFileSync(control.squadStory('alone').file, 'utf8') };
}

test('notify_user tells the user, and the session stays alone', async (t) => {
  const { call, told, rows } = setup(t);
  assert.deepEqual(await call('notify_user', { title: ' Tests\n pass ', message: ' All 120. ' }), { ok: true, value: { notified: true } });
  assert.deepEqual(await call('notify_user', { title: 'Build done' }), { ok: true, value: { notified: true } });
  assert.deepEqual(told, [
    ['alone', { kind: 'agent', title: 'Tests pass', body: 'All 120.' }],
    ['alone', { kind: 'agent', title: 'Build done', body: '' }],
  ]);
  assert.equal(rows.size, 0, 'no squad is made for it');
});

test('notify_user takes a title of 1 to 120 characters, and a message of up to 2000', async (t) => {
  const { call, told } = setup(t);
  assert.deepEqual(await call('notify_user', { title: ' \n ' }), { ok: false, error: '"title" must not be blank.' });
  for (const args of [{}, { title: '' }, { title: 'x'.repeat(121) }, { title: 'T', message: 'x'.repeat(2001) }]) assert.equal((await call('notify_user', args)).ok, false);
  assert.deepEqual(told, []);
});

test('an agent hears why the user was not told', async (t) => {
  const { call } = setup(t, { error: OFF });
  assert.deepEqual(await call('notify_user', { title: 'Build done' }), { ok: false, error: OFF });
});

test('a message to "owner" is told as a message', async (t) => {
  const { call, told } = setup(t);
  assert.deepEqual(await call('send_message', { to: 'owner', subject: 'Which colour?', body: 'Blue or red.' }), { ok: true, value: { number: 1 } });
  assert.deepEqual(told, [['alone', { kind: 'message', title: 'Which colour?', body: 'Blue or red.' }]]);
});

test('one that could not be told is kept with the squad, and the sender knows', async (t) => {
  const { call, story } = setup(t, { error: OFF });
  assert.deepEqual(await call('send_message', { to: 'owner', subject: 'Which colour?', body: 'Blue or red.' }), { ok: true, value: { number: 1, notNotified: OFF } });
  assert.match(story(), /0001 · lead → owner: Which colour\?/);
});
