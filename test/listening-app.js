// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone in the app, for its tests: Electron, the settings, the sessions and the speech service around it are
// made up, and what the settings and a paired phone ask goes through the app's own handlers.
const srcPaths = require('../testing/paths');
const { EventEmitter } = require('node:events');
const { pathToFileURL } = require('node:url');

const { createListening } = require(srcPaths.file('src/main/app/listening-wiring'));
const { page } = require(srcPaths.file('src/main/app-paths'));
const { createRemoteApi } = require(srcPaths.file('src/main/remote-api'));
const { fakeElectron } = require('../testing/listening-fakes');

const LOUD = new Float32Array(160).fill(0.5);
const settled = async () => {
  for (let turn = 0; turn < 4; turn += 1)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
};

/** The speech service, made up: `ready` are the engines that are downloaded, `streams` what was opened on it. */
function fakeSpeech(ready, settings) {
  const streams = [];
  const waiting = new Map();
  const engines = ['one', 'two'];
  const speech = {
    /** Which engine the next dictation takes cannot be told. */
    isUnknown: false,
    streams,
    ready,
    waiting,
    /** The app's, once it is made: the list changed. */
    onChange: () => {},
    engineState: async () => {
      if (speech.isUnknown) return 'unknown';
      return ready.has(settings.global.voiceEngine || 'one') ? 'ready' : 'missing';
    },
    isReady: async () => (await speech.engineState()) === 'ready',
    warmUp: async () => {},
    /** Those that another app of the computer has. */
    shared: new Set(),
    status: async () => ({ unavailable: null, detector: null, prepared: null, engines: speech.atRest().engines }),
    /** What the first dictation downloads. */
    first: null,
    atRest: () => ({ used: null, first: ready.has(speech.first?.id) ? null : speech.first, engines: engines.map((id) => ({ id, state: ready.has(id) ? 'ready' : 'missing', ...(speech.shared.has(id) && { sharedBy: { app: 'Another app', toDownload: 0 } }) })) }),
    download: (id) =>
      new Promise((resolve, reject) => {
        waiting.set(id, {
          finish: () => {
            ready.add(id);
            speech.onChange();
            resolve();
          },
          fail: reject,
        });
      }),
    cancelDownload: (id) => {
      waiting.get(id).fail(Object.assign(new Error('Cancelled'), { code: 'cancelled' }));
    },
    remove: async (id) => {
      if (id === 'broken') throw new Error('It is in use');
      ready.delete(id);
      speech.onChange();
    },
    open: ({ mode, onEvent }) => {
      const stream = { mode, tell: onEvent, heard: 0, isCancelled: false };
      const text = new Promise((resolve) => {
        stream.write = resolve;
      });
      streams.push(stream);
      return {
        push: (samples) => {
          stream.heard += samples.length;
        },
        close: () => text,
        cancel: () => {
          stream.isCancelled = true;
        },
      };
    },
  };
  return speech;
}

/** The app around it. `global` are the settings, which `saves` holds back or refuses to save, `sessions` the open sessions, `access` what macOS says of the microphone. */
async function setUp(t, { global = {}, downloaded = ['one'], platform = 'linux', access = 'granted', asked = true, sessions = {}, env = {}, isDrawn = true, isUnknown = false, chat = true, terminal = { ok: true }, isServer = false } = {}) {
  const electron = fakeElectron();
  const settings = { global: { ...global } };
  const speech = fakeSpeech(new Set(downloaded), settings);
  speech.isUnknown = isUnknown;
  const handlers = new Map();
  const sinks = [];
  const keys = new Map();
  const permissions = {};
  const put = [];
  const logged = [];
  const notified = [];
  const powerMonitor = Object.assign(new EventEmitter(), { getSystemIdleState: () => 'active' });
  const desktop = { isLocked: false };
  const saves = { why: null, until: null };
  const saveSettings = async (patch) => {
    await saves.until;
    if (saves.why) throw new Error(saves.why);
    Object.assign(settings.global, patch);
    for (const sink of sinks) sink('global-settings-changed', [{ settings: settings.global, changed: Object.keys(patch) }]);
  };
  const on = (channel, handler) => {
    handlers.set(channel, handler);
  };
  const listening = createListening({
    ipcMain: { handle: on, on },
    ...electron.deps,
    globalShortcut: {
      register: (accelerator, pressed) => keys.set(accelerator, pressed) === keys,
      unregister: (accelerator) => {
        keys.delete(accelerator);
      },
    },
    powerMonitor,
    platform,
    env,
    isServer,
    speech,
    run: async () => ({ stdout: desktop.isLocked ? 'yes\n' : 'no\n' }),
    systemPreferences: { getMediaAccessStatus: () => access, askForMediaAccess: async () => asked },
    session: {
      defaultSession: {
        setPermissionRequestHandler: (handler) => {
          permissions.request = handler;
        },
        setPermissionCheckHandler: () => {},
      },
    },
    getSettings: () => settings.global,
    saveSettings,
    addSink: (sink) => {
      sinks.push(sink);
    },
    sessionOf: (id) => sessions[id],
    inChat: async (id, text, kind) => {
      if (chat) put.push(['chat', id, text, kind]);
      return chat;
    },
    inTerminal: async (request) => {
      put.push(['terminal', request.sessionId, request.text]);
      return terminal;
    },
    notifications: {
      send: (sessionId, { title }, { always }) => {
        notified.push([sessionId, title, always]);
      },
    },
    log: Object.fromEntries(
      ['info', 'warn', 'error'].map((level) => [
        level,
        (...args) => {
          logged.push(args);
        },
      ]),
    ),
  });
  speech.onChange = () => {
    listening.enginesChanged();
  };
  listening.start();
  const main = electron.openWindow();
  if (isDrawn) main.webContents.emit('did-finish-load');
  await settled();
  t.after(() => {
    listening.dispose();
  });
  const call = (win, channel, ...args) => handlers.get(channel)({ sender: win.webContents, senderFrame: { url: pathToFileURL(page('index.html')).href, parent: null } }, ...args);
  const told = (win, channel) => win.sent.filter(([name]) => name === channel).map(([, value]) => value);
  return {
    listening,
    speech,
    settings,
    saves,
    saveSettings,
    sinks,
    desktop,
    keys,
    permissions,
    put,
    logged,
    notified,
    powerMonitor,
    electron,
    main,
    handlers,
    ask: (channel, ...args) => call(main, channel, ...args),
    call,
    told: (channel) => told(main, channel),
    now: () => call(main, 'get-listening'),
    indicator: () => electron.windows.at(-1),
    wanted: () => told(electron.windows.at(-1), 'microphone-wanted').at(-1),
    speak: (samples = LOUD) => {
      call(electron.windows.at(-1), 'microphone-heard', samples);
    },
  };
}

/** A paired phone: what it asks, and what it is answered. */
function phoneOf() {
  const api = createRemoteApi({ getHandler: () => null });
  return async (method, ...params) => (await api.call(method, params, { device: { id: 'phone', name: 'Phone' } })).result;
}

module.exports = { LOUD, phoneOf, settled, setUp };
