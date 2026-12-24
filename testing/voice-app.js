// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The voice (src/main/app/voice-wiring.ts) over the world of manage-app.js: its
// services are the real ones, put together as the app does it, and so are the
// questions, the log of changes and the undo. What starts a session is a fake
// one, that puts it in the world. A test that waits or speaks moves the clock
// with node's own mock timers.
const srcPaths = require('./paths');
const { addSession, createManageApp, createWorld } = require('./manage-app');

/** @type {typeof import('../src/main/app/voice-wiring')} */
const { createVoice } = require(srcPaths.file('src/main/app/voice-wiring'));
/** @type {typeof import('../src/main/manage/change-view')} */
const { createChangeView } = require(srcPaths.file('src/main/manage/change-view'));

/** @typedef {Pick<import('../src/main/app/voice-wiring').VoiceDeps, 'db' | 'net' | 'utilityProcess'>} Dictation */
/** The tests of the voice's tools dictate nothing: an engine that starts, or a download, is an error.
 * @type {Dictation} */
const NO_DICTATION = {
  db: { DATA_DIR: '/nowhere', listProjects: () => [] },
  net: { fetch: () => { throw new Error('no download here'); } },
  utilityProcess: { fork: () => { throw new Error('no engine here'); } },
};

/** @typedef {{ spec: Record<string, unknown>; trusted: { origin: 'voice' } }} Launched */

/**
 * `answer`: what the launcher answers for the nth session, when it does not start it.
 * @param {{ world?: ReturnType<typeof createWorld>; answer?: (nth: number) => { error?: string } | null; dictation?: Dictation }} [options]
 */
function createVoiceApp({ world = createWorld({ permissionMode: null }), answer = () => null, dictation = NO_DICTATION } = {}) {
  const app = createManageApp(world);
  const launches = /** @type {Launched[]} */ ([]);
  const logged = /** @type {string[]} */ ([]);
  /** @type {import('../src/main/voice/voice-sessions').VoiceLauncher} */
  const launcher = {
    async launch(spec, trusted) {
      launches.push({ spec, trusted });
      const refused = answer(launches.length);
      if (refused) return refused;
      const sessionId = `new-${launches.length}`;
      addSession(world, sessionId, { launchedBy: 'user:voice', live: { busy: true } });
      return { sessionId };
    },
  };
  const changeView = createChangeView({
    log: () => app.host.app.changes(),
    names: { session: id => world.rows.get(id)?.name || world.cached.get(id)?.aiTitle || id, project: id => world.projects.find(row => row.id === id)?.name, track: () => null },
    undo: (sessionId, id) => (world.userUndo ? world.userUndo(sessionId, id) : Promise.resolve({ ok: false, error: 'none' })),
  });
  const handlers = /** @type {Map<string, (...args: any[]) => unknown>} */ (new Map());
  const voice = createVoice({
    ipcMain: { on() {}, handle: (channel, handler) => { handlers.set(channel, handler); } }, mainWindow: () => null, focusedWindow: () => null, isPlace: () => false, bringForward() {},
    sessionTools: { control: app.control, host: app.host, changeView }, launcher,
    ...dictation,
    log: { info: (...args) => { logged.push(args.map(String).join(' ')); }, error: (...args) => { world.errors.push(args); } },
  });
  const confirmations = app.host.app.confirmations();
  return { ...app, voice, handlers, launches, logged, confirmations, changes: app.host.app.changes() };
}

/** The calls that wait for one another are over, whatever the clock says. */
const settled = async () => { for (let turn = 0; turn < 20; turn++) await Promise.resolve(); };

module.exports = { createVoiceApp, settled };
