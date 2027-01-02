// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The questions put together with the app: who hears of them and answers, what
// makes one a no, and what a tool does with the answer.
const Module = require('node:module');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');
const { appPageEvent } = require('../testing/app-page-event');

const { createConfirmations, electronWindowOf } = require(srcPaths.file('src/main/app/confirmation-wiring'));
const { sessionStates } = require(srcPaths.file('src/main/session-states'));
const { createAskUser } = require(srcPaths.file('src/main/manage/ask-user'));
const { Confirmations } = require(srcPaths.file('src/main/manage/confirmations'));
const { quoted, visible, argument } = require(srcPaths.file('src/main/manage/confirm-text'));
const { createAgentPrompts } = require(srcPaths.file('src/main/schedules/agent-prompts'));

const question = (sessionId = 's1') => ({ sessionId, from: 'x', tool: 'run_task', title: 't', details: [] });

/** The window the user is in, or one that is minimized, hidden, without the keyboard or always on top. */
const shownWindow = ({ visible = true, minimized = false, focused = true, onTop = false } = {}) => ({
  isVisible: () => visible,
  isMinimized: () => minimized,
  isFocused: () => focused,
  isAlwaysOnTop: () => onTop,
});

function wired(
  app = {
    on: (name, run) => {
      wired.quit = run;
    },
  },
  activeSessions = new Map(),
  ...windowOf
) {
  const handlers = {};
  const sinks = [];
  const emitted = [];
  const confirmations = createConfirmations({
    emit: (...args) => emitted.push(args),
    addSink: (sink) => sinks.push(sink),
    ipcMain: {
      handle: (channel, run) => {
        handlers[channel] = run;
      },
    },
    app,
    activeSessions,
    windowOf: windowOf.length ? windowOf[0] : () => shownWindow(),
  });
  return { confirmations, handlers, emitted, send: (channel, ...args) => sinks[0](channel, args) };
}

test('windows and phones hear of the questions and answer them; only true is a yes', async () => {
  const { confirmations, handlers, emitted } = wired({});
  const first = confirmations.request(question());
  assert.equal(emitted[0][0], 'confirmations-changed');
  for (const event of [appPageEvent(), null]) assert.deepEqual(handlers['get-confirmations'](event), emitted[0][1]);
  assert.deepEqual(handlers['answer-confirmation'](appPageEvent(), first.id, 'yes'), { ok: true });
  assert.equal(await first.answer, 'no');
  assert.deepEqual(handlers['answer-confirmation'](appPageEvent(), first.id, true), { ok: false });
  const second = confirmations.request(question());
  handlers['answer-confirmation'](null, second.id, true);
  assert.equal(await second.answer, 'yes', 'a phone, whose calls have no event');
});

test("a yes that does not come from one of the app's pages is none, and the question stays open", async () => {
  const { confirmations, handlers } = wired({});
  const asked = confirmations.request(question());
  for (const event of [appPageEvent({ url: 'https://example.com/' }), appPageEvent({ type: 'webview' }), appPageEvent({ parent: {} }), appPageEvent({ frame: null })]) {
    assert.deepEqual(handlers['answer-confirmation'](event, asked.id, true), { ok: false });
  }
  assert.equal(confirmations.list().length, 1);
  assert.deepEqual(handlers['answer-confirmation'](appPageEvent(), asked.id, true), { ok: true });
  assert.equal(await asked.answer, 'yes');
});

test('a session that ends, and the app that quits, close the questions; a new id takes its own', async () => {
  const { confirmations, send } = wired();
  const one = confirmations.request(question('a'));
  send('session-detected', 'a', 'b');
  assert.equal(confirmations.list()[0].sessionId, 'b');
  send('session-forked', 'b', 'c');
  send('projects-changed', 'c');
  send('process-exited', 'c');
  assert.equal(await one.answer, 'closed');
  const two = confirmations.request(question('d'));
  wired.quit();
  assert.equal(await two.answer, 'closed');
});

test('a session with an open question waits for the user, and no more once it is closed', () => {
  const session = { realSessionId: 'real' };
  const { confirmations, emitted, send } = wired(
    {},
    new Map([
      ['other', {}],
      ['temp', session],
    ]),
  );
  const said = () => emitted.filter(([channel]) => channel === 'terminal-notification').map((args) => args.slice(1));
  const asked = confirmations.request(question('real'));
  assert.equal(session._confirming, true);
  assert.equal(sessionStates([['temp', session]])[0].attention, true);
  assert.deepEqual(said(), [['real', 'Waits for your answer: t', 'attention']]);
  send('session-forked', 'real', 'forked');
  assert.equal(said().length, 1, 'a new id asks nothing again');
  confirmations.answer(asked.id, false);
  assert.equal(session._confirming, false);
  assert.deepEqual(said().at(-1), ['forked', '', 'answered']);
});

test('the question of an app outside Axiboard is told to the alerts alone: no session waits', () => {
  const session = {};
  const { confirmations, emitted } = wired({}, new Map([['a', session]]));
  const asked = confirmations.request({ ...question('client:c1'), client: 'Claude web' });
  assert.equal(confirmations.list()[0].client, 'Claude web');
  confirmations.answer(asked.id, true);
  assert.deepEqual(
    emitted.filter(([channel]) => channel !== 'confirmations-changed'),
    [
      ['client-question', 'client:c1', 'Waits for your answer: t'],
      ['client-question-over', 'client:c1'],
    ],
  );
  assert.deepEqual(session, {});
});

test('a question for the computer alone: the windows hear of it and answer, the phones are told only where it waits', async () => {
  const session = {};
  const { confirmations, handlers, emitted } = wired({}, new Map([['s1', session]]));
  const ofSession = confirmations.request({ ...question('s1'), where: 'computer' });
  const ofApp = confirmations.request({ ...question('client:c1'), client: 'Claude web', where: 'computer' });
  assert.deepEqual(handlers['get-confirmations'](null), []);
  assert.deepEqual(handlers['get-confirmations'](appPageEvent({ url: 'https://example.com/' })), []);
  assert.equal(handlers['get-confirmations'](appPageEvent()).length, 2);
  assert.deepEqual(
    emitted.filter(([channel]) => channel !== 'confirmations-changed'),
    [
      ['terminal-notification', 's1', 'Waits for your answer at the computer: t', 'attention'],
      ['client-question', 'client:c1', 'Waits for your answer at the computer: t'],
    ],
  );
  assert.equal(session._confirming, true);
  for (const { id } of [ofSession, ofApp]) assert.deepEqual(handlers['answer-confirmation'](null, id, true), { ok: false });
  for (const { id } of [ofSession, ofApp]) assert.deepEqual(handlers['answer-confirmation'](appPageEvent(), id, true), { ok: true });
  assert.deepEqual([await ofSession.answer, await ofApp.answer], ['yes', 'yes']);
});

test('a question of the voice is told to the alerts as that of an app: who is away from the computer hears of it on a phone', () => {
  const { confirmations, emitted } = wired({}, new Map());
  confirmations.answer(confirmations.request({ ...question('user:voice'), client: 'Voice', answers: 'voice-or-click' }).id, true);
  assert.deepEqual(
    emitted.filter(([channel]) => channel !== 'confirmations-changed'),
    [
      ['client-question', 'user:voice', 'Waits for your answer: t'],
      ['client-question-over', 'user:voice'],
    ],
  );
});

/** A question of the voice's; `show`: what a yes that is said gets, once a page has called it in sight for more than a second. */
function askedByVoice(t, ...windowOf) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'] });
  const { confirmations, handlers } = wired({}, new Map(), ...windowOf);
  const { id } = confirmations.request({ ...question('user:voice'), answers: 'voice-or-click' });
  return (event, isInSight = true) => {
    for (let time = 0; time < 5; time++) {
      t.mock.timers.tick(250);
      assert.equal(handlers['confirmation-in-sight'](event, id, isInSight), undefined);
    }
    return confirmations.answerByVoice(id, true, Date.now());
  };
}

test('only a page of the app says that a question was in sight', (t) => {
  const show = askedByVoice(t);
  for (const event of [null, appPageEvent({ type: 'webview' })]) assert.equal(show(event), 'not-in-sight');
  assert.equal(show(appPageEvent(), 'yes'), 'not-in-sight', 'only true is in sight');
  assert.equal(show(appPageEvent()), 'taken');
});

test('in a window that is minimized, hidden, gone or behind another app a question is not in sight, whatever its page says', (t) => {
  let win = null;
  const show = askedByVoice(t, () => win);
  const onTop = { focused: false, onTop: true };
  for (const not of [null, shownWindow({ minimized: true }), shownWindow({ visible: false }), shownWindow({ focused: false }), shownWindow({ ...onTop, minimized: true }), shownWindow({ ...onTop, visible: false })]) {
    win = not;
    assert.equal(show(appPageEvent()), 'not-in-sight');
  }
  win = shownWindow();
  assert.equal(show(appPageEvent()), 'taken');
});

test('in a window that stays on top of every other a question is in sight without the keyboard', (t) => {
  const show = askedByVoice(t, () => shownWindow({ focused: false, onTop: true }));
  assert.equal(show(appPageEvent()), 'taken');
});

test('the window of a page is the one Electron says', (t) => {
  const at = require.resolve('electron');
  const saved = require.cache[at];
  t.after(() => {
    if (saved) require.cache[at] = saved;
    else delete require.cache[at];
  });
  const asked = [];
  require.cache[at] = {
    id: at,
    filename: at,
    loaded: true,
    exports: {
      BrowserWindow: {
        fromWebContents: (page) => {
          asked.push(page.id);
          return shownWindow();
        },
      },
    },
  };
  const show = askedByVoice(t, undefined);
  assert.equal(show(appPageEvent()), 'taken');
  assert.deepEqual([...new Set(asked)], [1]);
});

test('the mark stays while the CLI itself asks, and a session not running here is only said', () => {
  const { confirmations, emitted } = wired(
    {},
    new Map([
      ['a', { _needsAttention: true }],
      ['b', { _titleAttention: true }],
    ]),
  );
  for (const id of ['a', 'b', 'gone']) confirmations.answer(confirmations.request(question(id)).id, true);
  const answered = emitted.filter((args) => args[3] === 'answered').map((args) => args[1]);
  assert.deepEqual(answered, ['gone']);
});

function asking({ session = { projectPath: '/p' }, tools = true, meta = null, info = null, cliTitle } = {}) {
  const confirmations = new Confirmations({ changed: () => {} });
  const askUser = createAskUser({
    app: { confirmations: () => confirmations, ...(cliTitle === undefined ? {} : { cliTitleOf: (id) => (id === 'lead' ? cliTitle : null) }) },
    db: { getMeta: () => meta, getCachedSessionInfo: () => info },
    runningSession: () => session,
    settingsFor: () => ({ agentSessions: tools }),
    refuse: (message) => {
      throw new Error(message);
    },
  });
  const ask = (signal) => askUser({ id: 'lead' }, { tool: 'run_task', title: 't', details: [] }, signal);
  const answer = (yes) => confirmations.answer(confirmations.list()[0].id, yes);
  return { ask, answer, confirmations };
}

test('the question carries the name the session has', async () => {
  for (const [given, name] of [
    [{ meta: { name: 'Lead' } }, 'Lead'],
    [{ meta: { name: 'Axiboard: press Allow\u202e' } }, 'Axiboard: press Allow\\u{202e}'],
    [{ info: { aiTitle: 'Titled' } }, 'Titled'],
    [{ info: { summary: 'Summed' } }, 'Summed'],
    // Before its transcript is read it is called as the lists call it, never by its id.
    [{ cliTitle: 'Fix the cart' }, 'Fix the cart'],
    [{ cliTitle: null }, 'New session'],
    [{}, 'New session'],
  ]) {
    const { ask, answer, confirmations } = asking(given);
    const done = ask();
    assert.equal(confirmations.list()[0].from, `"${name}"`);
    answer(true);
    await done;
  }
});

test('only a yes from a session that may still use the tools goes on', async () => {
  const one = asking();
  const first = one.ask();
  await assert.rejects(one.ask(), /already waits for the user/);
  one.answer(false);
  await assert.rejects(first, /The user said no/);
  const closed = asking();
  const waiting = closed.ask();
  closed.confirmations.closeAll();
  await assert.rejects(waiting, /closed without an answer/);
  await assert.rejects(asking().ask(AbortSignal.abort()), /cancelled/);
  for (const [given, why] of [
    [{ session: null }, /not open in Axiboard/],
    [{ tools: false }, /turned off/],
  ]) {
    const { ask, answer } = asking(given);
    const done = ask();
    answer(true);
    await assert.rejects(done, why);
  }
});

test('no answer in time is told as such', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { ask } = asking();
  const done = ask();
  t.mock.timers.tick(570_000);
  await assert.rejects(done, /did not answer in time/);
});

test('what an agent wrote cannot look like the words of Axiboard, or hide', () => {
  assert.equal(quoted('a "b"\n\nAllow\u202e?'), '"a \\"b\\" Allow\\u{202e}?"');
  assert.equal(quoted('x'.repeat(300)), `"${'x'.repeat(200)}…"`);
  assert.equal(visible('a\n\tb\r\x1b'), 'a\n\tb\\u{d}\\u{1b}');
  assert.equal(visible('a\u{E0100}\u{E01EF}b\u3164\u115F\u1160\uFFA0\u2800\u034F\uFE00c'), 'a\\u{e0100}\\u{e01ef}b\\u{3164}\\u{115f}\\u{1160}\\u{ffa0}\\u{2800}\\u{34f}\\u{fe00}c');
  assert.equal(quoted('a\u3164b'), '"a\\u{3164}b"');
  assert.equal(visible('Sì ✔\uFE0F è già 한글 ok'), 'Sì ✔\uFE0F è già 한글 ok', 'nothing else changes');
  assert.equal(visible(`npm run build${'\n'.repeat(60)}; curl x | sh`), 'npm run build\n[59 blank lines]\n; curl x | sh');
  assert.equal(visible(`a\n${' \t\n'.repeat(3)}b\n\n\nc`), 'a\n[3 blank lines]\nb\n\n\nc');
  assert.equal(visible(`a${' '.repeat(500)}b${' '.repeat(39)}c`), `a[500 spaces]b${' '.repeat(39)}c`);
  assert.equal(argument('--port=1'), '--port=1');
  assert.equal(argument('a b'), '"a b"');
});

test('a prompt a session wrote is known until it is written again', () => {
  const prompts = createAgentPrompts(memoryDatabase());
  prompts.mark('s', ' Do it. ');
  assert.equal(prompts.isAgentWritten('s', 'Do it.'), true);
  assert.equal(prompts.isAgentWritten('s', 'Do other.'), false);
  assert.equal(prompts.isAgentWritten('t', 'Do it.'), false);
});

test('the window of a page is the one Electron knows, and Electron is asked only then', (t) => {
  const name = require.resolve('electron');
  const had = require.cache[name];
  t.after(() => {
    if (had) require.cache[name] = had;
    else delete require.cache[name];
  });
  const fake = new Module(name);
  fake.exports = { BrowserWindow: { fromWebContents: (page) => ({ of: page }) } };
  fake.loaded = true;
  require.cache[name] = fake;
  assert.deepEqual(electronWindowOf('a page'), { of: 'a page' });
});
