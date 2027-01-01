// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A task from the words of the user to the work that is done, in the voice as
// the app puts it together: a CLI thinks, once the user let it, and its plan is
// read, changed and approved. The CLI is a made-up one: none is started.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { appPageEvent } = require('../testing/app-page-event');
const { createVoiceApp, fakeListening, settled } = require('../testing/voice-app');
const { planSaid, session, step } = require('../testing/reasoning');

const TWO = planSaid({ steps: [step({ text: 'Guarda come sono fatti i test di oggi' }), step({ text: 'Scrivi i test in due sessioni', sessions: [session('p1', 'Scrivi quelli della pagina'), session('p1', 'Scrivi quelli del servizio')] })] });

/** The voice with a CLI that thinks: `answers`, one for each time it is asked. */
function thinking(t, answers, settings = {}) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const saved = new Map();
  const asked = [];
  const app = createVoiceApp({
    listening: fakeListening({ workReasoningProvider: 'claude', workReasoningModel: 'opus', ...settings }).listening,
    windowOf: () => ({ isDestroyed: () => false, isVisible: () => true, isMinimized: () => false, isFocused: () => true, isAlwaysOnTop: () => false }),
    windows: {
      createPageWindow: () => {
        throw new Error('no window');
      },
      toolWindowSettings: () => ({}),
    },
    reasoning: {
      tmpDir: require('node:os').tmpdir(),
      getSetting: (key) => saved.get(key),
      setSetting: (key, value) => {
        saved.set(key, value);
      },
      run: async (spec) => {
        asked.push(spec);
        return { code: 0, stdout: JSON.stringify({ type: 'result', subtype: 'success', result: answers.shift() }), stderr: '', timedOut: false, cancelled: false };
      },
    },
  });
  const call = (channel, ...args) => app.handlers.get(channel)(appPageEvent(), ...args);
  const view = () => call('get-voice-board');
  const exact = () => {
    const { id, revision, hash } = view().plan;
    return { id, revision, hash };
  };
  /** The files of a run are real: they take more than a turn. */
  const until = async (holds) => {
    for (const end = performance.now() + 60_000; !holds() && performance.now() < end;)
      await new Promise((resolve) => {
        setImmediate(resolve);
      });
    assert.ok(holds());
  };
  const say = async (said) => {
    await call('say-to-voice', said, Date.now());
    await settled();
    return call('get-voice-turns').at(-1);
  };
  t.after(() => {
    app.confirmations.closeAll();
    app.voice.plans.stop();
  });
  return { ...app, asked, saved, call, view, exact, until, say };
}

test('a task said to the voice: a CLI thinks once the user let it, the plan is changed and approved, and its sessions start together', async (t) => {
  const app = thinking(t, [JSON.stringify(TWO)]);
  const turn = await app.say('Aiutami a ragionare su come aggiungere i test');
  assert.deepEqual([turn.state, app.view().thinking.by.label, app.asked.length], ['done', 'Claude Code', 0]);
  const [question] = app.confirmations.list();
  assert.equal(question.title, 'Let Claude Code think about your tasks?');
  app.confirmations.answer(question.id, true);
  await app.until(() => app.view().plan !== null);
  assert.deepEqual([app.saved.get('voiceThinkersAllowed'), app.asked.length, app.view().sent.length], [['claude'], 1, 1]);
  assert.ok(!app.asked[0].args.join(' ').includes('aggiungere i test'), 'what was said is not on the command line');
  assert.deepEqual(
    app.view().plan.steps.map(({ sessions }) => sessions.length),
    [0, 2],
  );
  assert.equal(app.launches.length, 0, 'nothing is done before the yes');

  const before = app.exact();
  t.mock.timers.tick(1000);
  assert.equal((await app.say('togli il passo 1')).state, 'done');
  assert.deepEqual([app.view().plan.steps.length, app.view().plan.gone], [1, ['Guarda come sono fatti i test di oggi']]);
  assert.match(await app.call('approve-voice-plan', before, 'do-it'), /changed|new/i);
  assert.equal(app.launches.length, 0);
  app.call('voice-plan-in-sight', app.exact(), true);
  t.mock.timers.tick(1000);
  app.call('voice-plan-in-sight', app.exact(), true);
  assert.equal((await app.say('fallo tu')).state, 'done');
  await settled();
  assert.deepEqual(
    app.launches.map(({ spec }) => spec.initialPrompt),
    ['Task:\nScrivi quelli della pagina', 'Task:\nScrivi quelli del servizio'],
  );
  assert.deepEqual(
    app.view().plan.steps[0].sessions.map(({ sessionId, state }) => [sessionId, state]),
    [
      ['new-1', 'working'],
      ['new-2', 'working'],
    ],
  );
});

test('"stop" ends the thinking, and nothing comes of what was asked', async (t) => {
  const app = thinking(t, []);
  await app.say('Aiutami a ragionare su come aggiungere i test');
  await app.say('stop');
  await settled();
  assert.deepEqual([app.confirmations.list().length, app.asked.length, app.view()?.thinking ?? null], [0, 0, null]);
});

test('the board is for the pages of the app alone, and says a state again when a session of the plan is at something else', async (t) => {
  const app = thinking(t, []);
  const { control } = app.voice;
  assert.equal(app.handlers.get('get-voice-board')({ ...appPageEvent(), senderFrame: { url: 'https://example.com', parent: null } }), null);
  control.propose({ goal: 'x', steps: [{ text: 'Look', does: ['adds'] }] }, control.startConversation());
  assert.deepEqual([app.view().by, app.view().plan.goal], [null, 'x']);
});

test('a yes while the plan is thought of again is for the question that is open: the plan takes none then', async (t) => {
  const app = thinking(t, [JSON.stringify(TWO), JSON.stringify(planSaid({ goal: 'Un altro' }))]);
  app.saved.set('voiceThinkersAllowed', ['claude']);
  await app.say('Aiutami a ragionare su come aggiungere i test');
  await app.until(() => app.view().plan !== null);
  assert.equal(await app.call('act-on-voice-plan', { act: 'think-with', provider: 'opencode' }), '');
  await settled();
  const [question] = app.confirmations.list();
  app.confirmations.inSight(question.id, 1, true);
  t.mock.timers.tick(1000);
  app.confirmations.inSight(question.id, 1, true);
  assert.deepEqual([(await app.say('sì')).outcome, app.saved.get('voiceThinkersAllowed')], ['The question has your yes.', ['claude', 'opencode']]);
  assert.equal(app.view().plan.state, 'proposed');
});

test('a session of the plan that is at something else has the board said again, once for all that comes together', (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const sinks = [];
  const { listening } = fakeListening();
  const app = createVoiceApp({
    listening: {
      ...listening,
      addSink: (sink) => {
        sinks.push(sink);
      },
    },
  });
  const { control, plans, sessions } = app.voice;
  const shown = () => app.world.shown.filter(([channel]) => channel === 'voice-board-changed').length;
  const tell = (channel) => {
    for (const sink of sinks) sink(channel, ['new-1', false]);
  };
  tell('global-settings-changed');
  assert.equal(shown(), 0, 'there is no board');
  control.propose({ goal: 'x', steps: [{ text: 'Code', does: ['adds'], sessions: [{ project: 'App', prompt: 'a' }] }] }, control.startConversation());
  const before = shown();
  tell('cli-busy-state');
  t.mock.timers.tick(1000);
  assert.equal(shown(), before, 'none of its sessions has started');
  t.mock.method(sessions, 'startedFor', () => [{ sessionId: 'new-1' }]);
  for (const channel of ['cli-busy-state', 'process-exited', 'terminal-data']) tell(channel);
  t.mock.timers.tick(1000);
  assert.equal(shown(), before + 1);
  // Who looks at the screen, and whether anyone may, is on the board too.
  const looking = t.mock.method(app.voice.board.where, 'settingsChanged');
  tell('global-settings-changed');
  assert.deepEqual([shown(), looking.mock.callCount()], [before + 2, 1]);
  plans.stop();
});

test('what the board asks is for the computer: a paired phone does not hear of it, and its answer is for nothing', async (t) => {
  const app = thinking(t, []);
  await app.say('Aiutami a ragionare su come aggiungere i test');
  const [question] = app.confirmations.list();
  assert.deepEqual([question.where, app.confirmations.forPhones()], ['computer', []]);
  assert.equal(app.confirmations.answerFromPhone(question.id, true), false);
  await settled();
  assert.deepEqual([app.confirmations.list().length, app.saved.has('voiceThinkersAllowed'), app.asked.length], [1, false, 0]);
});

test('a CLI is no longer let think: what it thinks of ends, and the next time it is asked about again', async (t) => {
  const app = thinking(t, [JSON.stringify(TWO)]);
  app.saved.set('voiceThinkersAllowed', ['claude', 'codex']);
  const outside = { ...appPageEvent(), senderFrame: { url: 'https://example.com', parent: null } };
  assert.deepEqual([app.handlers.get('get-voice-thinkers')(outside), app.call('get-voice-thinkers').map(({ label }) => label)], [[], ['Claude Code', 'Codex']]);
  app.handlers.get('disallow-voice-thinker')(outside, 'claude');
  assert.deepEqual(app.saved.get('voiceThinkersAllowed'), ['claude', 'codex']);
  await app.say('Aiutami a ragionare su come aggiungere i test');
  app.call('disallow-voice-thinker', 'codex');
  assert.equal(app.view().thinking.by.provider, 'claude', 'it was not the one that thinks');
  app.call('disallow-voice-thinker', 'claude');
  assert.deepEqual([app.saved.get('voiceThinkersAllowed'), app.view()?.thinking ?? null], [[], null]);
  assert.deepEqual(app.world.shown.filter(([channel]) => channel === 'voice-thinkers-changed').at(-1)[1], []);
  await app.say('Aiutami a ragionare su come aggiungere i test');
  assert.equal(app.confirmations.list()[0].title, 'Let Claude Code think about your tasks?');
});

test('what the local model saw of the screen is forgotten once the plan is over, was changed or has a step that failed, and not between two steps or in a pause', (t) => {
  const app = thinking(t, []);
  const { control, plans, board, model } = app.voice;
  const forget = t.mock.method(model, 'forgetPictures', async () => {});
  const times = () => forget.mock.callCount();
  const approved = () => {
    control.propose({ goal: 'x', steps: [step({ text: 'One' }), step({ text: 'Two' })] }, control.startConversation());
    const plan = plans.current();
    plans.inSight(plan, 1, true);
    t.mock.timers.tick(1000);
    plans.inSight(plan, 1, true);
    plans.approve(plan, 'guide');
    forget.mock.resetCalls();
    return plan;
  };
  const plan = approved();
  const [one, two] = plan.content.steps;
  plans.pause();
  plans.resume();
  assert.equal(board.work.stepDone(plan, one.id), true);
  assert.equal(times(), 0);
  const failing = plans.begin(plan, two.id);
  assert.equal(times(), 0);
  plans.finish(failing, 'failed');
  assert.equal(times(), 1);
  board.work.stepDone(plan, two.id);
  assert.deepEqual([plans.current().state, times()], ['done', 2]);
  approved();
  plans.stop();
  assert.equal(times(), 1);
});
