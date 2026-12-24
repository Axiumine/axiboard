// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The microphone in the app: what the settings turn on, what the pages ask for and are told, and that nothing of what
// is said is ever written down.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('node:fs');
const path = require('node:path');
const { pathToFileURL } = require('node:url');

const { createListening } = require(srcPaths.file('src/main/app/listening-wiring'));
const { page } = require(srcPaths.file('src/main/app-paths'));
const broadcast = require(srcPaths.file('src/main/broadcast'));
const { createRemoteApi } = require(srcPaths.file('src/main/remote-api'));
const { fakeElectron } = require('../testing/listening-fakes');

const LOUD = new Float32Array(160).fill(0.5);
const settled = async () => { for (let turn = 0; turn < 4; turn += 1) await new Promise((resolve) => { setImmediate(resolve); }); };

/** The speech service, made up: `ready` are the engines that are downloaded, `streams` what was opened on it. */
function fakeSpeech(ready, settings) {
  const streams = [];
  const waiting = new Map();
  const engines = ['one', 'two'];
  return {
    streams, ready, waiting,
    isReady: async () => ready.has(settings.global.voiceEngine || 'one'),
    warmUp: async () => {},
    status: async () => ({ unavailable: null, engines: engines.map((id) => ({ id, state: ready.has(id) ? 'ready' : 'missing' })) }),
    download: (id) => new Promise((resolve, reject) => { waiting.set(id, { finish: () => { ready.add(id); resolve(); }, fail: reject }); }),
    cancelDownload: (id) => { waiting.get(id).fail(Object.assign(new Error('Cancelled'), { code: 'cancelled' })); },
    remove: async (id) => {
      if (id === 'broken') throw new Error('It is in use');
      ready.delete(id);
    },
    open: ({ mode, onEvent }) => {
      const stream = { mode, tell: onEvent, heard: 0, isCancelled: false };
      const text = new Promise((resolve) => { stream.write = resolve; });
      streams.push(stream);
      return { push: (samples) => { stream.heard += samples.length; }, close: () => text, cancel: () => { stream.isCancelled = true; } };
    },
  };
}

/** The app around it. `global` are the settings, `sessions` the open sessions, `access` what macOS says of the microphone. */
async function setUp(t, { global = {}, downloaded = ['one'], platform = 'linux', access = 'granted', asked = true, sessions = {}, env = {}, isDrawn = true, chat = true, terminal = { ok: true } } = {}) {
  const electron = fakeElectron();
  const settings = { global: { ...global } };
  const speech = fakeSpeech(new Set(downloaded), settings);
  const handlers = new Map();
  const sinks = [];
  const keys = new Map();
  const permissions = {};
  const put = [];
  const logged = [];
  const powerMonitor = Object.assign(new EventEmitter(), { getSystemIdleState: () => 'active' });
  const desktop = { isLocked: false };
  const saveSettings = async (patch) => {
    Object.assign(settings.global, patch);
    for (const sink of sinks) sink('global-settings-changed', [{ settings: settings.global, changed: Object.keys(patch) }]);
  };
  const on = (channel, handler) => { handlers.set(channel, handler); };
  const listening = createListening({
    ipcMain: { handle: on, on },
    ...electron.deps,
    globalShortcut: { register: (accelerator, pressed) => keys.set(accelerator, pressed) === keys, unregister: (accelerator) => { keys.delete(accelerator); } },
    powerMonitor, platform, env, speech,
    run: async () => ({ stdout: desktop.isLocked ? 'yes\n' : 'no\n' }),
    systemPreferences: { getMediaAccessStatus: () => access, askForMediaAccess: async () => asked },
    session: { defaultSession: { setPermissionRequestHandler: (handler) => { permissions.request = handler; }, setPermissionCheckHandler: () => {} } },
    getSettings: () => settings.global, saveSettings,
    addSink: (sink) => { sinks.push(sink); },
    sessionOf: (id) => sessions[id],
    inChat: async (id, text, kind) => {
      if (chat) put.push(['chat', id, text, kind]);
      return chat;
    },
    inTerminal: async (request) => { put.push(['terminal', request.sessionId, request.text]); return terminal; },
    log: Object.fromEntries(['info', 'warn', 'error'].map((level) => [level, (...args) => { logged.push(args); }])),
  });
  listening.start();
  const main = electron.openWindow();
  if (isDrawn) main.webContents.emit('did-finish-load');
  await settled();
  t.after(() => { listening.dispose(); });
  const call = (win, channel, ...args) => handlers.get(channel)({ sender: win.webContents, senderFrame: { url: pathToFileURL(page('index.html')).href, parent: null } }, ...args);
  const told = (win, channel) => win.sent.filter(([name]) => name === channel).map(([, value]) => value);
  return {
    listening, speech, settings, saveSettings, sinks, desktop, keys, permissions, put, logged, powerMonitor, electron, main, handlers,
    ask: (channel, ...args) => call(main, channel, ...args), call, told: (channel) => told(main, channel),
    now: () => call(main, 'get-listening'),
    indicator: () => electron.windows.at(-1), wanted: () => told(electron.windows.at(-1), 'microphone-wanted').at(-1),
    speak: (samples = LOUD) => { call(electron.windows.at(-1), 'microphone-heard', samples); },
  };
}

test('until an engine is downloaded the shortcut is off, no window is made and no microphone opens', async (t) => {
  const { keys, electron, now, listening, speech } = await setUp(t, { downloaded: [], global: { voiceAlwaysListening: true } });
  assert.deepEqual([keys.size, electron.windows.length, now().hasEngine, now().state.mode], [0, 0, false, 'off']);
  listening.openCommand();
  await settled();
  assert.equal(speech.streams.length, 0);
  assert.match(now().state.problem, /Download an engine/);
});

test('the app\'s own window comes first: the microphone\'s is made once it is drawn, and once only', async (t) => {
  const { keys, electron, main, permissions } = await setUp(t, { isDrawn: false });
  assert.deepEqual([keys.size, electron.windows.length, typeof permissions.request], [0, 0, 'function']);
  main.webContents.emit('did-finish-load');
  await settled();
  assert.deepEqual([keys.size, electron.windows.length], [1, 1]);
  const other = electron.openWindow();
  for (const win of [main, other]) win.webContents.emit('did-finish-load');
  await settled();
  assert.deepEqual([keys.size, electron.windows.length], [1, 1]);
});

test('the shortcut opens the microphone, and what is said is a command', async (t) => {
  const { keys, listening, speech, indicator, wanted, speak, now, told } = await setUp(t, { global: { voiceMicrophone: 'USB' } });
  const commands = [];
  listening.onCommand((command) => { commands.push(command); });
  assert.deepEqual([...keys.keys()], ['Control+Alt+V']);
  assert.equal(indicator().isShown, false, 'made ahead, and not seen');
  keys.get('Control+Alt+V')();
  await settled();
  assert.deepEqual([wanted(), indicator().isShown, now().state.mode], [{ isWanted: true, name: 'USB' }, true, 'command']);
  speak();
  const [stream] = speech.streams;
  assert.equal(stream.heard, 160);
  stream.tell({ type: 'text', text: 'apri il terminale', startedAt: 7 });
  keys.get('Control+Alt+V')();
  assert.equal(wanted().isWanted, false);
  stream.write('apri il terminale');
  await settled();
  assert.deepEqual(commands, [{ text: 'apri il terminale', startedAt: 7 }]);
  assert.equal(indicator().isShown, false);
  assert.ok(told('listening-changed').length > 2);
});

test('the settings are followed as they change', async (t) => {
  const { keys, saveSettings, speech, now, wanted, indicator } = await setUp(t);
  await saveSettings({ voiceShortcut: 'F6' });
  await settled();
  assert.deepEqual([[...keys.keys()], now().shortcut], [['F6'], { keys: 'F6', isOn: true, problem: null }]);
  await saveSettings({ voiceAlwaysListening: true });
  await settled();
  assert.deepEqual([speech.streams.length, speech.streams[0].mode, indicator().isShown], [1, 'calls', true]);
  await saveSettings({ voiceMicrophone: 'USB' });
  await settled();
  assert.deepEqual([wanted(), speech.streams.length], [{ isWanted: true, name: 'USB' }, 1], 'another microphone, the same engine');
  await saveSettings({ voiceLanguage: 'it' });
  await settled();
  assert.deepEqual([speech.streams.length, speech.streams[0].isCancelled], [2, true]);
  await saveSettings({ appTheme: 'dark' });
  await settled();
  assert.equal(speech.streams.length, 2);
  await saveSettings({ voiceEngine: 'two' });
  await settled();
  assert.deepEqual([now().hasEngine, now().state.mode, keys.size, wanted().isWanted], [false, 'off', 0, false]);
});

test('a click on what shows the microphone closes it, and always listening stays off', async (t) => {
  const { call, indicator, settings, wanted, now } = await setUp(t, { global: { voiceAlwaysListening: true } });
  assert.equal(now().state.mode, 'always');
  call(indicator(), 'close-microphone');
  await settled();
  assert.deepEqual([wanted().isWanted, now().state.mode, settings.global.voiceAlwaysListening], [false, 'off', false]);
});

test('a dictation goes back to the page that opened it, and to no other', async (t) => {
  const { ask, told, speech, electron, now, put } = await setUp(t);
  const other = electron.openWindow();
  const commands = [];
  const id = ask('open-dictation', {});
  assert.equal(now().state.mode, 'dictation');
  speech.streams[0].tell({ type: 'text', text: 'Axiboard, ferma tutto', startedAt: 1 });
  await settled();
  ask('end-dictation', id);
  speech.streams[0].write('Axiboard, ferma tutto');
  await settled();
  assert.deepEqual(told('dictation-heard'), [{ id, type: 'text', text: 'Axiboard, ferma tutto' }, { id, type: 'end', problem: null }]);
  assert.deepEqual([other.sent.filter(([channel]) => channel === 'dictation-heard'), commands, put], [[], [], []]);
  ask('end-dictation', id);
  ask('end-dictation', 99);
});

test('a dictation for a session is put there, and what cannot be is given back to be copied', async (t) => {
  const sessions = { s1: { cliHarness: 'claude' } };
  const { ask, told, speech, put } = await setUp(t, { sessions });
  const id = ask('open-dictation', { sessionId: 's1' });
  speech.streams[0].tell({ type: 'text', text: 'Correggi\nil test', startedAt: 1 });
  await settled();
  sessions.s1._needsAttention = true;
  speech.streams[0].tell({ type: 'text', text: 'uno', startedAt: 2 });
  ask('end-dictation', id);
  speech.streams[0].write('');
  await settled();
  assert.deepEqual(put, [['chat', 's1', 'Correggi il test', 'said']]);
  const [kept, end] = told('dictation-heard');
  assert.deepEqual([kept.type, kept.text, end], ['kept', 'uno', { id, type: 'end', problem: null }]);
  assert.match(kept.why, /waits for your answer/);
});

test('with no Chat open the words go to the terminal, whose answer is told as it is', async (t) => {
  const sessions = { s1: { cliHarness: 'claude' } };
  const { listening, put } = await setUp(t, { sessions, chat: false });
  assert.deepEqual(await listening.putInSession('s1', 'togli\nil flag'), { ok: true });
  assert.deepEqual(put, [['terminal', 's1', 'togli il flag']]);
  const menu = await setUp(t, { sessions, chat: false, terminal: { ok: false, error: 'The terminal shows a menu.' } });
  assert.deepEqual(await menu.listening.putInSession('s1', 'sì'), { ok: false, error: 'The terminal shows a menu.' });
  const silent = await setUp(t, { sessions, chat: false, terminal: {} });
  assert.deepEqual(await silent.listening.putInSession('s1', 'sì'), { ok: false, error: 'The terminal did not take it.' });
});

test('the rest of the app is told of the microphone while it asks to be, and where its sign is', async (t) => {
  const { listening, keys, indicator } = await setUp(t);
  const modes = [];
  const stop = listening.onChange(({ state }) => { modes.push(state.mode); });
  assert.equal(listening.bounds(), null);
  keys.get('Control+Alt+V')();
  await settled();
  assert.deepEqual([modes.at(-1), listening.bounds()], ['command', indicator().getBounds()]);
  stop();
  const told = modes.length;
  listening.close();
  await settled();
  assert.equal(modes.length, told);
});

test('without an engine no dictation is opened, and an end of none is nothing', async (t) => {
  const { ask, speech, now } = await setUp(t, { downloaded: [] });
  assert.equal(ask('open-dictation', {}), null);
  for (const id of [undefined, 'one', 7]) ask('end-dictation', id);
  await settled();
  assert.deepEqual([speech.streams.length, now().state.mode], [0, 'off']);
  assert.match(now().state.problem, /Download an engine/);
});

test('of settings that change one after the other the last ones count, and other news is not for the microphone', async (t) => {
  const { keys, saveSettings, sinks } = await setUp(t);
  await Promise.all([saveSettings({ voiceShortcut: 'F6' }), saveSettings({ voiceShortcut: 'F7' })]);
  for (const sink of sinks) sink('sessions-changed', [null]);
  for (const sink of sinks) sink('global-settings-changed', [{ changed: 'voiceShortcut' }]);
  await settled();
  assert.deepEqual([...keys.keys()], ['F7']);
});

test('a page that closes ends its dictation', async (t) => {
  const { electron, call, speech, wanted } = await setUp(t);
  const win = electron.openWindow();
  call(win, 'open-dictation', { isTest: true });
  await settled();
  assert.equal(wanted().isWanted, true);
  win.contents.emit('destroyed');
  assert.equal(wanted().isWanted, false);
  win.destroy();
  speech.streams[0].write('');
  await settled();
  assert.deepEqual(win.sent.filter(([channel]) => channel === 'dictation-heard'), []);
});

test('only a page of the app may open the microphone, and only the one that has it is listened to', async (t) => {
  const { handlers, speech, main, ask, speak, indicator, call } = await setUp(t);
  const stranger = { sender: main.webContents, senderFrame: { url: 'https://example.com/', parent: null } };
  for (const channel of ['open-dictation', 'open-voice-command', 'download-speech-engine', 'delete-speech-engine', 'get-listening', 'get-speech', 'close-microphone', 'cancel-speech-download']) {
    await handlers.get(channel)(stranger, 'one');
    await handlers.get(channel)(null, 'one');
  }
  assert.deepEqual([speech.streams.length, speech.waiting.size, speech.ready.has('one')], [0, 0, true]);
  ask('open-voice-command');
  await settled();
  ask('microphone-heard', LOUD);
  assert.equal(speech.streams[0].heard, 0, 'not from another page');
  speak();
  speak('not audio');
  assert.equal(speech.streams[0].heard, 160);
  ask('microphone-lost', 'unplugged');
  assert.equal(speech.streams[0].isCancelled, false);
  call(indicator(), 'microphone-lost', 'unplugged');
  assert.equal(speech.streams[0].isCancelled, true);
  assert.equal(ask('get-microphone-wanted'), null);
  assert.deepEqual(call(indicator(), 'get-microphone-wanted'), { isWanted: false, name: '' });
});

test('why the microphone does not open is said in the words of the user', async (t) => {
  for (const [why, words] of [['denied', /does not let/], ['missing', /No microphone/], ['unplugged', /unplugged/], ['busy', /does not open/], [undefined, /does not open/]]) {
    const { ask, call, indicator, now } = await setUp(t);
    ask('open-voice-command');
    await settled();
    call(indicator(), 'microphone-lost', why);
    await settled();
    assert.match(now().state.problem, words);
  }
});

test('a microphone plugged in is taken at once by always listening', async (t) => {
  const { call, indicator, wanted } = await setUp(t, { global: { voiceAlwaysListening: true } });
  call(indicator(), 'microphone-devices-changed');
  assert.equal(wanted().isWanted, true);
  call(indicator(), 'microphone-lost', 'unplugged');
  assert.equal(wanted().isWanted, false);
  call(indicator(), 'microphone-devices-changed');
  await settled();
  assert.equal(wanted().isWanted, true);
});

test('a page that falls is made again', async (t) => {
  const { electron, indicator, now, ask, wanted } = await setUp(t);
  ask('open-voice-command');
  await settled();
  indicator().contents.emit('render-process-gone', {});
  assert.match(now().state.problem, /stopped/);
  ask('open-voice-command');
  await settled();
  assert.deepEqual([electron.windows.length, wanted().isWanted], [2, true]);
});

test('on the Mac the user is asked for the microphone, and a no is told with where to change it', async (t) => {
  const no = await setUp(t, { platform: 'darwin', access: 'denied' });
  no.ask('open-voice-command');
  await settled();
  assert.match(no.now().state.problem, /System Settings › Privacy & Security › Microphone/);
  const first = await setUp(t, { platform: 'darwin', access: 'not-determined' });
  first.ask('open-voice-command');
  await settled();
  assert.equal(first.wanted().isWanted, true);
  const refused = await setUp(t, { platform: 'darwin', access: 'not-determined', asked: false });
  refused.ask('open-voice-command');
  refused.ask('close-microphone');
  await settled();
  assert.equal(refused.now().state.problem, null, 'closed before the answer came');
});

test('a locked screen and a computer asleep close it, and it opens again after', async (t) => {
  const { powerMonitor, wanted } = await setUp(t, { global: { voiceAlwaysListening: true } });
  for (const [closes, opens] of [['lock-screen', 'unlock-screen'], ['suspend', 'resume']]) {
    powerMonitor.emit(closes);
    assert.equal(wanted().isWanted, false, closes);
    powerMonitor.emit(opens);
    await settled();
    assert.equal(wanted().isWanted, true, opens);
  }
});

test('on Linux nobody says that the screen is locked: it is asked, and the microphone closes all the same', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { desktop, wanted } = await setUp(t, { global: { voiceAlwaysListening: true } });
  for (const isLocked of [true, false]) {
    desktop.isLocked = isLocked;
    t.mock.timers.tick(5000);
    await settled();
    assert.equal(wanted().isWanted, !isLocked);
  }
});

test('where the system says it, the screen is not asked about', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { desktop, wanted } = await setUp(t, { platform: 'win32', global: { voiceAlwaysListening: true } });
  desktop.isLocked = true;
  t.mock.timers.tick(5000);
  await settled();
  assert.equal(wanted().isWanted, true);
});

test('an engine that is downloaded is the one in use when there was none, and a deleted one leaves its place', async (t) => {
  const { ask, speech, settings, keys, now } = await setUp(t, { downloaded: [] });
  const done = ask('download-speech-engine', 'two');
  speech.waiting.get('two').finish();
  assert.deepEqual(await done, { error: null });
  await settled();
  assert.deepEqual([settings.global.voiceEngine, now().hasEngine, keys.size], ['two', true, 1]);
  const second = ask('download-speech-engine', 'one');
  speech.waiting.get('one').finish();
  await second;
  assert.equal(settings.global.voiceEngine, 'two', 'the choice stays');
  assert.deepEqual(await ask('delete-speech-engine', 'two'), { error: null });
  await settled();
  assert.deepEqual([settings.global.voiceEngine, now().hasEngine], ['one', true]);
  assert.deepEqual(await ask('delete-speech-engine', 'one'), { error: null });
  assert.equal(settings.global.voiceEngine, '');
  assert.deepEqual(await ask('delete-speech-engine', 'broken'), { error: 'It is in use' });
  assert.deepEqual((await ask('get-speech')).engines.map(({ state }) => state), ['missing', 'missing']);
});

test('a download that fails says why, and one that is cancelled says nothing', async (t) => {
  const { ask, speech, settings } = await setUp(t, { downloaded: [] });
  const failed = ask('download-speech-engine', 'one');
  speech.waiting.get('one').fail(new Error('No network'));
  assert.deepEqual(await failed, { error: 'No network' });
  const cancelled = ask('download-speech-engine', 'one');
  ask('cancel-speech-download', 'one');
  assert.deepEqual(await cancelled, { error: null });
  assert.equal(settings.global.voiceEngine, undefined);
});

test('the engines that change are told to the main window and to the phones, and looked at again', async (t) => {
  const { listening, speech, now, keys } = await setUp(t, { downloaded: [] });
  const told = [];
  t.after(broadcast.addSink((channel) => { told.push(channel); }));
  speech.ready.add('one');
  listening.enginesChanged();
  await settled();
  assert.deepEqual([told, now().hasEngine, keys.size], [['speech-changed'], true, 1]);
});

test('a phone downloads an engine as the settings do, and the microphone that waited for one stays closed', async (t) => {
  const { speech, settings, now } = await setUp(t, { downloaded: [], global: { voiceAlwaysListening: true } });
  const api = createRemoteApi({ getHandler: () => null });
  const phone = async (method, ...params) => (await api.call(method, params, { device: { id: 'phone', name: 'Phone' } })).result;
  assert.deepEqual((await phone('get-speech')).engines.map(({ state }) => state), ['missing', 'missing']);
  assert.deepEqual(await phone('download-speech-engine', 'two'), { error: null });
  speech.waiting.get('two').finish();
  await settled();
  assert.deepEqual([settings.global.voiceEngine, settings.global.voiceAlwaysListening, now().hasEngine], ['two', false, true]);
  assert.equal(speech.streams.length, 0);
});

test('other pages of the app open the microphone through the same guard', async (t) => {
  const { permissions } = await setUp(t);
  const answers = [];
  const contents = { getType: () => 'window' };
  permissions.request(contents, 'media', (isGranted) => { answers.push(isGranted); }, { isMainFrame: true, requestingUrl: 'https://example.com', mediaTypes: ['audio'] });
  assert.deepEqual(answers, [false]);
});

test('on Wayland the keys come with a word on who decides', async (t) => {
  const { now } = await setUp(t, { env: { XDG_SESSION_TYPE: 'wayland' } });
  assert.match(now().shortcut.problem, /Wayland/);
});

test('what is said is in no log and in no file, and its audio neither', async (t) => {
  const written = [];
  const spies = [];
  const spy = (object, name) => { const real = object[name]; spies.push(() => { object[name] = real; }); object[name] = (...args) => { written.push(args); return real.apply(object, args); }; };
  for (const name of ['log', 'info', 'warn', 'error', 'debug']) spy(console, name);
  for (const name of ['writeFile', 'writeFileSync', 'appendFile', 'appendFileSync', 'createWriteStream', 'write', 'writeSync']) spy(fs, name);
  for (const name of ['writeFile', 'appendFile', 'open']) spy(fs.promises, name);
  t.after(() => { for (const undo of spies) undo(); });
  const { keys, listening, speech, speak, ask, logged, settings, told } = await setUp(t, { global: { voiceAlwaysListening: true }, sessions: { s1: { _needsAttention: true } } });
  listening.onCommand(() => {});
  const say = async (words) => {
    speak();
    speech.streams.at(-1).tell({ type: 'text', text: words, startedAt: 1 });
    speech.streams.at(-1).write(words);
    await settled();
  };
  speech.streams[0].tell({ type: 'called', text: 'segreto uno', startedAt: 1 });
  keys.get('Control+Alt+V')();
  await say('segreto due');
  keys.get('Control+Alt+V')();
  await settled();
  const field = ask('open-dictation', {});
  await say('segreto tre');
  ask('end-dictation', field);
  const session = ask('open-dictation', { sessionId: 's1' });
  await say('segreto quattro');
  speech.streams.at(-1).tell({ type: 'failed', code: 'engine-failed', message: 'It stopped' });
  ask('end-dictation', session);
  await settled();
  assert.equal(told('dictation-heard').filter(({ text }) => text?.startsWith('segreto')).length, 2, 'they did reach the page');
  const all = JSON.stringify([written, logged, settings, told('listening-changed')], (_key, value) => (ArrayBuffer.isView(value) ? 'AUDIO' : value));
  assert.doesNotMatch(all, /segreto|AUDIO/);
});

test('no module that has the audio or the words of a voice writes to the disk, and what it logs is not them', () => {
  const root = path.join(srcPaths.ROOT, 'src/main');
  const files = ['listening', 'speech'].flatMap((folder) => fs.readdirSync(path.join(root, folder)).map((name) => path.join(root, folder, name)));
  const writes = /\b(?:writeFile|appendFile|createWriteStream|writeSync|openSync|copyFile)\w*\(/;
  // They write the models they download, and hear nothing.
  const ofModels = new Set(['download.ts', 'models.ts']);
  for (const file of files.filter((name) => !ofModels.has(path.basename(name)))) {
    const code = fs.readFileSync(file, 'utf8');
    assert.doesNotMatch(code, writes, file);
    for (const [line] of code.matchAll(/^.*\b(?:console|log)\.\w+\(.*$/gm)) assert.doesNotMatch(line, /\b(?:text|said|samples|words|event)\b/, `${file}: ${line}`);
  }
});
