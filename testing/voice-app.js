// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// The voice (src/main/app/voice-wiring.ts) over the world of manage-app.js: its
// services are the real ones, put together as the app does it, and so are the
// questions, the log of changes and the undo. What starts a session is a fake
// one, that puts it in the world. A test that waits or speaks moves the clock
// with node's own mock timers.
const srcPaths = require('./paths');
const { fakeElectron } = require('./listening-fakes');
const { addSession, createManageApp, createWorld } = require('./manage-app');

/** @type {typeof import('../src/main/app/voice-wiring')} */
const { createVoice } = require(srcPaths.file('src/main/app/voice-wiring'));
/** @type {typeof import('../src/main/manage/change-view')} */
const { createChangeView } = require(srcPaths.file('src/main/manage/change-view'));

/** @typedef {Pick<import('../src/main/app/voice-wiring').VoiceDeps, 'db' | 'net' | 'utilityProcess' | 'systemLanguages'>} Dictation */
/** The tests of the voice's tools dictate nothing: an engine that starts, or a download, is an error.
 * @type {Dictation} */
const NO_DICTATION = {
  systemLanguages: () => ['en-US'],
  db: { DATA_DIR: '/nowhere', listProjects: () => [] },
  net: {
    fetch: () => {
      throw new Error('no download here');
    },
  },
  utilityProcess: {
    fork: () => {
      throw new Error('no engine here');
    },
  },
};

/** No window opens for the tests that only look at what is done.
 * @type {import('../src/main/app/voice-wiring').VoiceDeps['windows']} */
const NO_WINDOWS = {
  createPageWindow: () => {
    throw new Error('no window here');
  },
  toolWindowSettings: () => ({}),
};

/** No CLI is asked anything by the tests that do not say what it answers.
 * @type {import('../src/main/app/voice-wiring').VoiceDeps['reasoning']} */
const NO_REASONING = {
  contextOf: async () => ({ launch: { shell: '/bin/sh', args: () => [] }, env: {} }),
  run: () => {
    throw new Error('no CLI here');
  },
  newOpencodeId: () => 'ses_1',
  hideSession() {},
  tmpDir: '/nowhere',
  isCliEnabled: () => true,
  getSetting: () => undefined,
  setSetting() {},
};

/** A computer with a microphone, whose settings are `settings`: its windows, its screen and its keys are made up. */
function fakeListening(/** @type {Record<string, unknown>} */ settings = {}) {
  const { deps, windows, openWindow } = fakeElectron();
  const keys = /** @type {Map<string, () => void>} */ (new Map());
  /** @type {import('../src/main/app/voice-wiring').VoiceDeps['listening']} */
  const listening = {
    ...deps,
    platform: 'linux',
    env: {},
    globalShortcut: {
      register: (accelerator, pressed) => keys.set(accelerator, pressed) === keys,
      unregister: (accelerator) => {
        keys.delete(accelerator);
      },
    },
    powerMonitor: { on() {}, getSystemIdleState: () => 'active' },
    systemPreferences: { getMediaAccessStatus: () => 'granted', askForMediaAccess: async () => true },
    session: { defaultSession: { setPermissionRequestHandler() {}, setPermissionCheckHandler() {} } },
    // No test asks the Ollama of the computer it runs on: one that needs a model says which, and where it answers.
    getSettings: () => ({ voiceModel: '', ...settings }),
    saveSettings: async (patch) => Object.assign(settings, patch),
    addSink() {},
    sessionOf: () => undefined,
    inChat: async () => false,
    inTerminal: async ({ how }) => ({ ok: how === 'look' }),
    notifications: { send() {} },
  };
  /** The app's first window is drawn: the microphone's service waits for it. */
  return {
    listening,
    keys,
    windows,
    drawWindow: () => {
      openWindow().webContents.emit('did-finish-load');
    },
  };
}

/** @typedef {{ spec: Record<string, unknown>; trusted: { origin: 'voice' } }} Launched */

/**
 * `answer`: what the launcher answers for the nth session, when it does not start it. `windowOf`: null for Electron's own.
 * `isServer`: the voice of Axiboard Server. `mainWindow`: the app's, for its commands; none unless a test gives one.
 * @param {{ world?: ReturnType<typeof createWorld>; answer?: (nth: number) => { error?: string } | null; dictation?: Dictation; listening?: ReturnType<typeof fakeListening>['listening']; windowOf?: import('../src/main/app/voice-wiring').VoiceDeps['windowOf'] | null; windows?: import('../src/main/app/voice-wiring').VoiceDeps['windows']; reasoning?: Partial<import('../src/main/app/voice-wiring').VoiceDeps['reasoning']>; isServer?: boolean; mainWindow?: import('../src/main/app/voice-wiring').VoiceDeps['mainWindow'] }} [options]
 */
function createVoiceApp({ world = createWorld({ permissionMode: null }), answer = () => null, dictation = NO_DICTATION, listening = fakeListening().listening, windowOf = () => null, windows = NO_WINDOWS, reasoning = {}, isServer = false, mainWindow = () => null } = {}) {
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
    names: { session: (id) => world.rows.get(id)?.name || world.cached.get(id)?.aiTitle || id, project: (id) => world.projects.find((row) => row.id === id)?.name, track: () => null },
    undo: (sessionId, id) => (world.userUndo ? world.userUndo(sessionId, id) : Promise.resolve({ ok: false, error: 'none' })),
  });
  const sent = /** @type {[string, string][]} */ ([]);
  /** @type {import('../src/main/app/voice-wiring').VoiceDeps['sessionTools']['delivery']} */
  const delivery = {
    enqueue() {},
    onStateChange() {},
    onUserInput() {},
    rekey() {},
    hasDraft: () => false,
    canSendNow: () => null,
    sendNow: async (id, text) => {
      sent.push([id, text]);
      return 'sent';
    },
  };
  const handlers = /** @type {Map<string, (...args: any[]) => unknown>} */ (new Map());
  const voice = createVoice({
    ipcMain: {
      on() {},
      handle: (channel, handler) => {
        handlers.set(channel, handler);
      },
    },
    isServer,
    mainWindow,
    focusedWindow: () => null,
    isPlace: () => false,
    bringForward() {},
    sessionTools: { control: app.control, host: app.host, changeView, delivery },
    launcher,
    ...dictation,
    listening,
    ...(windowOf ? { windowOf } : {}),
    windows,
    reasoning: { ...NO_REASONING, ...reasoning },
    log: {
      info: (...args) => {
        logged.push(args.map(String).join(' '));
      },
      error: (...args) => {
        world.errors.push(args);
      },
    },
  });
  const confirmations = app.host.app.confirmations();
  return { ...app, voice, handlers, sent, launches, logged, confirmations, changes: app.host.app.changes() };
}

/** The calls that wait for one another are over, whatever the clock says. */
const settled = async () => {
  for (let turn = 0; turn < 20; turn++) await Promise.resolve();
};

module.exports = { createVoiceApp, fakeListening, settled };
