// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The voice as Axiboard Server has it, through the door of its terminal (src/main/app/voice-computer.ts): what is typed
// is no yes and a press is one, there is no window and no screen, and a file keeps its path.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const srcPaths = require('../testing/paths');
const { appPageEvent } = require('../testing/app-page-event');
const { addSession } = require('../testing/manage-app');
const { MODEL, startOllama } = require('../testing/ollama-fake');
const { FakeChild } = require('../testing/speech-fakes');
const { createVoiceApp, fakeListening } = require('../testing/voice-app');
const { GIRASOLE, worldOf } = require('../testing/voice-immediate');

const { screenlessPrompt } = require(srcPaths.file('src/main/app/screenless-prompt'));
const { ENGINES, storedName, VOICE_DETECTOR } = require(srcPaths.file('src/main/speech/catalog'));
const { rowFromText } = require(srcPaths.file('shared/src/tui-prompt-reader'));
const { wordsOf } = require(srcPaths.file('src/main/voice/heard-words'));

/** The voice of a server, with a clock the test moves. */
function server(t, options = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = createVoiceApp({ isServer: true, ...options });
  const { computer } = app.voice;
  t.after(() => {
    app.confirmations.closeAll();
    app.voice.plans.stop();
  });
  const exact = () => {
    const { id, revision, hash } = computer.board().plan;
    return { id, revision, hash };
  };
  return { ...app, computer, exact, say: (text) => computer.say(text, Date.now()), last: () => computer.turns().at(-1) };
}

const propose = ({ voice }) => voice.control.propose({ goal: 'A page', steps: [{ text: 'Look', does: ['adds'] }] }, voice.control.startConversation());

test('what is typed is no yes: a question and a plan stay as they were', async (t) => {
  const app = server(t);
  propose(app);
  app.confirmations.request({ sessionId: 'user:voice', from: 'Voice', tool: 'start_session', title: 'Start?', details: [], answers: 'voice-or-click' });
  for (const said of ['do it', 'yes', 'fallo tu']) {
    await app.say(said);
    assert.equal(app.last().outcome, 'The yes is a press: answer with the buttons of the question or of the plan, or press the line of the list.', said);
  }
  assert.deepEqual([app.computer.board().plan.state, app.confirmations.list().length, app.launches], ['proposed', 1, []]);
  assert.equal(wordsOf('by-press', { did: 'by-press', isOnServer: false }).outcome, 'From a device the yes is a press: answer with the buttons of the question or of the plan.');
});

test('the yes to a plan is a press, once all of it is in sight', async (t) => {
  const app = server(t);
  propose(app);
  const exact = app.exact();
  assert.match(app.computer.approve(exact, 'do-it'), /in sight/);
  app.computer.planInSight(exact, true);
  app.computer.planInSight(exact, false);
  assert.match(app.computer.approve(exact, 'do-it'), /in sight/);
  app.computer.planInSight(exact, true);
  assert.equal(app.computer.approve(exact, 'do-it'), '');
  assert.notEqual(app.computer.board().plan.state, 'proposed');
});

test('there is no window of the voice, no screen to show a place of and no microphone to say yes with', async (t) => {
  // A window that were asked for would throw (testing/voice-app.js).
  const app = server(t, { world: worldOf(GIRASOLE) });
  app.handlers.get('open-voice-window')(appPageEvent());
  await app.say('show me where');
  assert.equal(app.last().outcome, 'A server has no screen, so Axiboard cannot show you where.');
  await app.say('apri una nuova sessione?');
  assert.deepEqual([app.last().outcome, app.launches], ['On the screen, press it.', []]);
});

test('a number typed for a list that only opens things needs the list in sight, and a press does not', async (t) => {
  const app = server(t, { world: worldOf(GIRASOLE) });
  await app.say('vai alla sessione login');
  const { id, card } = app.last();
  assert.equal(card.title, 'Which one?');
  await app.say('la seconda');
  assert.match(app.last().outcome, /^Look at it first/);
  for (let time = 0; time < 5; time++) {
    app.computer.listInSight(id, true);
    t.mock.timers.tick(250);
  }
  await app.say('la seconda');
  assert.equal(app.computer.turns().find((turn) => turn.id === id).card, null);
  await app.say('vai alla sessione login');
  const again = app.last().id;
  assert.equal(await app.computer.pick(again, 1), true);
  assert.notEqual(app.last().state, 'asks');
});

test('closing the view takes the list away', async (t) => {
  const app = server(t, { world: worldOf(GIRASOLE) });
  await app.say('vai alla sessione login');
  const { id } = app.last();
  app.computer.closed();
  assert.equal(await app.computer.pick(id, 1), false);
  assert.equal(app.last().outcome, 'Nothing was chosen.');
});

test('a command of the app that the terminal did is answered by its number', async (t) => {
  const asked = [];
  const win = {
    isDestroyed: () => false,
    webContents: {
      send: (_channel, id) => {
        asked.push(id);
      },
    },
  };
  const app = server(t, { mainWindow: () => win });
  const running = app.voice.commands.run({ kind: 'settings' });
  app.computer.answerCommand(asked[0], true);
  assert.deepEqual(await running, { outcome: 'done' });
});

test('a CLI that was let think is listed, and is no longer after it is turned away', async (t) => {
  const saved = new Map([['voiceThinkersAllowed', ['claude']]]);
  const reasoning = {
    getSetting: (key) => saved.get(key),
    setSetting: (key, value) => {
      saved.set(key, value);
    },
  };
  const { computer } = server(t, { reasoning });
  assert.deepEqual(computer.thinkers(), [{ provider: 'claude', label: 'Claude Code' }]);
  computer.disallow('claude');
  assert.deepEqual([computer.thinkers(), saved.get('voiceThinkersAllowed')], [[], []]);
});

/** A data folder of its own, and the speech process that is made up. */
function dictating(t) {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-computer-'));
  t.after(() => {
    fs.rmSync(dataDir, { recursive: true, force: true });
  });
  const child = new FakeChild();
  const post = child.postMessage.bind(child);
  child.postMessage = (message) => {
    post(message);
    if (message.type === 'probe')
      queueMicrotask(() => {
        child.answer({ type: 'probed', gpu: true });
      });
  };
  const settings = {};
  const app = createVoiceApp({
    isServer: true,
    listening: fakeListening(settings).listening,
    dictation: {
      systemLanguages: () => ['en-US'],
      db: { DATA_DIR: dataDir, listProjects: () => [] },
      net: {
        fetch: async () => {
          throw new Error('offline');
        },
      },
      utilityProcess: { fork: () => child },
    },
  });
  t.after(() => {
    app.voice.listening.dispose();
    app.voice.speech.dispose();
  });
  const models = path.join(dataDir, 'speech-models');
  fs.mkdirSync(models, { recursive: true });
  const [engine] = ENGINES;
  const files = [VOICE_DETECTOR, engine.file].map((file) => {
    const at = path.join(models, storedName(file));
    fs.writeFileSync(at, '');
    fs.truncateSync(at, file.bytes);
    return at;
  });
  return { computer: app.voice.computer, settings, engine, files };
}

test('the engines of dictation are listed with the paths of their files, and are deleted here', async (t) => {
  const { computer, settings, engine, files } = dictating(t);
  const [detector, model] = files;
  const status = await computer.speech();
  assert.equal(status.detector.path, detector);
  assert.deepEqual(
    status.engines.find(({ id }) => id === engine.id).files.map((file) => file.path),
    [model],
  );
  // As a phone leaves it once it has chosen this one (remote-speech.ts).
  settings.voiceEngine = engine.id;
  const other = status.engines.find(({ state }) => state === 'missing');
  assert.match((await computer.downloadEngine(other.id)).error, /offline/);
  computer.cancelDownload(other.id);
  assert.deepEqual(await computer.deleteEngine(engine.id), { error: null });
  assert.deepEqual([fs.existsSync(model), settings.voiceEngine], [false, '']);
});

test('the local models are listed with the paths of their files', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'voice-computer-model-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const weights = path.join(dir, 'weights');
  fs.writeFileSync(weights, 'some');
  const ollama = await startOllama(t, [{ name: MODEL, size: 1, shown: { modelfile: `FROM ${weights}` } }]);
  const app = createVoiceApp({ isServer: true, listening: { ...fakeListening({ voiceModel: MODEL }).listening, env: { OLLAMA_HOST: ollama.address } } });
  const { models } = await app.voice.computer.localModel();
  assert.deepEqual(models.find(({ name }) => name === MODEL).files, [{ path: weights, bytes: 4 }]);
});

/** A server with the session "Login page" at work, whose screen is `screen`. */
function writing(screen) {
  const world = worldOf(GIRASOLE);
  addSession(world, 'page', { project: 'girasole', title: 'Login page', live: {} });
  const sessions = { page: { runtime: 'claude', pty: { write() {} } } };
  const sessionOf = (id) => sessions[id];
  const inTerminal = screenlessPrompt({ sessionOf, screenRows: () => async () => screen, delivery: { onUserInput() {} } });
  return createVoiceApp({ isServer: true, world, listening: { ...fakeListening().listening, sessionOf, inTerminal } });
}

test('what is typed for a session reaches it once the user pressed yes, where its screen shows an empty prompt', async (t) => {
  const rule = '─'.repeat(40);
  const app = writing([rule, '❯ ', rule].map((line) => rowFromText(line)));
  t.after(() => {
    app.confirmations.closeAll();
  });
  const saying = app.voice.computer.say("di' a Login page che vada avanti", Date.now());
  for (const end = performance.now() + 60_000; !app.confirmations.list().length && performance.now() < end;)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  app.confirmations.answer(app.confirmations.list()[0].id, true);
  // It is over once the question is there: what is sent after the yes is waited for.
  await saying;
  for (const end = performance.now() + 60_000; !app.sent.length && performance.now() < end;)
    await new Promise((resolve) => {
      setImmediate(resolve);
    });
  assert.deepEqual(app.sent, [['page', 'vada avanti']]);

  const blind = writing([]);
  await blind.voice.computer.say("di' a Login page che vada avanti", Date.now());
  assert.match(blind.voice.computer.turns().at(-1).outcome, /could not be read/);
  assert.deepEqual([blind.sent, blind.confirmations.list()], [[], []]);
});
