// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Always listening takes whatever says the app's name: a video, a page that is
// read aloud, a program that speaks. So what it hears can refuse and stop, and
// never say yes. Every way of a yes is here: one that is new, and is not known
// to these tests, fails them.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { createVoiceApp, settled } = require('../testing/voice-app');
const { talkingTo } = require('../testing/voice-immediate');
const { createToolsApp, worldOnDisk } = require('../testing/voice-tools');
const srcPaths = require('../testing/paths');

/** @type {typeof import('../src/main/voice/spoken-control')} */
const { SpokenControl } = require(srcPaths.file('src/main/voice/spoken-control'));
/** @type {typeof import('../src/main/voice/levels')} */
const { BY_NAME, FREE_BY_NAME } = require(srcPaths.file('src/main/voice/levels'));
/** @type {typeof import('../src/main/voice/thinking')} */
const { Thinking } = require(srcPaths.file('src/main/voice/thinking'));
/** @type {typeof import('../src/main/voice/heard-words')} */
const { wordsOf } = require(srcPaths.file('src/main/voice/heard-words'));

/** Each thing that can be decided, as it is said. */
const SAID = {
  yes: 'sì',
  'do-it': 'fallo tu',
  guide: 'guidami',
  resume: 'riprendi',
  undo: "annulla l'ultima cosa",
  again: 'riprova',
  'show-where': 'fammi vedere dove',
  pick: 'la prima',
  no: 'no',
  stop: 'stop',
  cancel: 'annulla',
  pause: 'aspetta',
  explain: 'spiega meglio',
  'explain-step': 'spiega il passo 1',
  'step-done': 'fatto',
  'remove-step': 'togli il passo 1',
};
/** What has a task thought through, or its plan otherwise. */
const PLANNED = ['aiutami a ragionare su come rifare il menu', 'cambia il piano: usa due passi', 'ragiona con Codex'];
/** What a yes does, whoever says it, and what changes a plan that is there. */
const YES = ['board.again', 'board.change', 'board.thinkWith', 'changes.undoLast', 'confirmations.answerByVoice yes', 'list.pick', 'plans.approveByVoice', 'plans.removeStepByVoice', 'plans.resume', 'where.showByVoice', 'work.stepDoneByVoice', 'work.tryAgain'];
/** Only looked at, to know what a word would do. */
const LOOKS = new Set(['work.doneBeginsNext']);

/** Something is open, and all that is asked of the app is written down: `asked` has a question, `state` a plan, `lines` a list; `thinks`: the next one is thought of. */
function decidingOn({ asked = false, state = '', lines = 0, thinks = false }) {
  const calls = /** @type {string[]} */ ([]);
  const answers = {
    'confirmations.list': () => (asked ? [{ id: 'q', sessionId: 'user:voice', askedAt: 0, answers: 'voice-or-click' }] : []),
    'confirmations.answerByVoice': () => 'taken',
    'plans.current': () => (state ? { state, apps: [], proposedAt: 0, content: { questions: [] } } : null),
    'plans.isOpen': () => ['proposed', 'approved', 'paused'].includes(state),
    'plans.approveByVoice': () => 'approved',
    'plans.removeStepByVoice': () => 'removed',
    'work.stepDoneByVoice': () => 'done',
    'where.showByVoice': () => ({ did: 'looking', whyNot: '' }),
    'board.again': () => 'no-plan',
    'board.explain': () => 'thinking',
    'board.view': () => (state || thinks ? { plan: state ? { state } : null, thinking: thinks ? {} : null } : null),
    'board.isRewriting': () => false,
    'board.think': () => 'thinking',
    'board.change': () => 'thinking',
    'board.thinkWith': () => 'thinking',
    'work.doneBeginsNext': () => true,
  };
  const watched = (/** @type {string} */ of) =>
    new Proxy(
      {},
      {
        get:
          (_, method) =>
          (/** @type {unknown[]} */ ...args) => {
            const call = `${of}.${String(method)}`;
            const answer = args[1] ? 'yes' : 'no';
            if (!LOOKS.has(call)) calls.push(call === 'confirmations.answerByVoice' ? `${call} ${answer}` : call);
            return answers[call]?.();
          },
      },
    );
  const confirmations = watched('confirmations');
  const spoken = new SpokenControl(
    /** @type {any} */ ({
      confirmations: () => confirmations,
      ...Object.fromEntries(['plans', 'changes', 'board', 'work', 'where'].map((of) => [of, watched(of)])),
      projects: () => [],
      byHand: (what) => `Press the keys and say ${what}, or click`,
    }),
  );
  spoken.list.offer(lines);
  const pick = spoken.list.pick.bind(spoken.list);
  spoken.list.pick = (...args) => {
    calls.push('list.pick');
    return pick(...args);
  };
  return { calls, spoken };
}

const OPEN = [{}, { asked: true }, { state: 'proposed' }, { state: 'approved' }, { state: 'paused' }, { lines: 1 }, { lines: 2 }, { state: 'proposed', lines: 1 }, { state: 'proposed', asked: true }];

/** All that is asked of the app by every word, with anything open, when the microphone was opened so. */
async function askedBy(/** @type {'hand' | 'name' | 'device'} */ by) {
  const all = new Set();
  for (const open of OPEN) {
    for (const said of [...Object.values(SAID), ...PLANNED]) {
      const { calls, spoken } = decidingOn(open);
      await spoken.hear(said, Date.now(), by);
      for (const call of calls) all.add(call);
    }
  }
  return all;
}

test('of all that the words can do, what always listening cannot is each way of a yes, and no other', async () => {
  assert.deepEqual(Object.keys(SAID).sort(), Object.keys(BY_NAME).sort(), 'a new word: say here how it is said, and whether it is a yes');
  const [byHand, byName] = [await askedBy('hand'), await askedBy('name')];
  assert.deepEqual([...byHand].filter((call) => !byName.has(call)).sort(), YES);
  assert.deepEqual(
    [...byName].filter((call) => !byHand.has(call)),
    [],
  );
});

test('words from a device are commands, and no yes: it has something thought through, and nothing that waits is answered', async () => {
  const [byHand, byDevice] = [await askedBy('hand'), await askedBy('device')];
  const may = new Set(['board.again', 'board.change', 'board.thinkWith', 'changes.undoLast', 'work.tryAgain']);
  assert.deepEqual(
    [...byHand].filter((call) => !byDevice.has(call)).sort(),
    YES.filter((call) => !may.has(call)),
  );
});

test("what always listening hears goes to the voice's words and to what stops the screen, and to nobody else", () => {
  const files = fs.readdirSync(srcPaths.file('src/main'), { recursive: true, encoding: 'utf8' }).filter((file) => file.endsWith('.ts'));
  const heardIn = files.filter((file) => /\b(?:listening|listener)\.(?:onCommand|during)\(/i.test(fs.readFileSync(path.join(srcPaths.file('src/main'), file), 'utf8')));
  assert.deepEqual(heardIn.map((file) => file.split(path.sep).join('/')).sort(), ['app/screen-control-wiring.ts', 'app/voice-wiring.ts', 'listening/service.ts']);
});

const WORK = { project: 'App', prompt: 'Fix the parser' };
const PLAN = {
  goal: 'A page',
  steps: [
    { text: 'Look', does: ['adds'] },
    { text: 'Read', does: ['adds'] },
  ],
};

/** The voice with its real questions and plans, all in sight. */
function speaking(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = createVoiceApp();
  const { control, plans, spoken } = app.voice;
  const conversation = control.startConversation();
  t.after(() => {
    app.confirmations.closeAll();
    plans.stop();
  });
  const inSight = (tell) => {
    for (let time = 0; time < 5; time++) {
      tell();
      t.mock.timers.tick(250);
    }
  };
  return {
    ...app,
    say: (said, by) => spoken.hear(said, Date.now(), by),
    ask: async () => {
      await control.call('start_session', WORK, conversation);
      const [{ id }] = app.confirmations.list();
      inSight(() => {
        app.confirmations.inSight(id, 1, true);
      });
    },
    propose: (asked = PLAN) => {
      const plan = control.propose(asked, conversation);
      inSight(() => {
        plans.inSight(plan, 1, true);
      });
    },
  };
}
const BY_HAND = { did: 'by-hand', how: 'Press the microphone and say it, or click' };

test('"Axiboard, yes" answers no question: with the microphone opened by hand it does', async (t) => {
  const app = speaking(t);
  await app.ask();
  for (const said of ['sì', 'yes', 'fallo tu']) assert.deepEqual(await app.say(said, 'name'), BY_HAND, said);
  await settled();
  assert.deepEqual([app.launches.length, app.confirmations.list().length], [0, 1]);
  assert.deepEqual(await app.say('sì', 'hand'), { did: 'answered', yes: true });
  await settled();
  assert.equal(app.launches.length, 1);
});

test('"Axiboard, no" and "Axiboard, stop" take a question away', async (t) => {
  const app = speaking(t);
  await app.ask();
  assert.deepEqual(await app.say('no', 'name'), { did: 'answered', yes: false });
  await app.ask();
  assert.deepEqual(await app.say('annulla', 'name'), { did: 'withdrawn' });
  assert.deepEqual([app.launches, app.confirmations.list()], [[], []]);
});

test('a plan is neither approved nor gone on with by the name; it is held and stopped', async (t) => {
  const app = speaking(t);
  const state = () => app.voice.plans.current()?.state;
  app.propose();
  for (const said of ['sì', 'fallo tu', 'guidami']) assert.deepEqual([await app.say(said, 'name'), state()], [BY_HAND, 'proposed'], said);
  await app.say('guidami', 'hand');
  assert.deepEqual([await app.say('aspetta', 'name'), state()], [{ did: 'paused' }, 'paused']);
  assert.deepEqual([await app.say('riprendi', 'name'), state()], [BY_HAND, 'paused']);
  assert.deepEqual([await app.say('riprendi', 'hand'), state()], [{ did: 'resumed' }, 'approved']);
  assert.deepEqual([await app.say('stop', 'name'), state()], [{ did: 'stopped' }, 'stopped']);
});

test('with nothing to say yes to, the words go on as any others', async (t) => {
  const app = speaking(t);
  for (const said of ['sì', 'fallo tu', 'guidami', 'riprendi', 'la prima']) assert.equal(await app.say(said, 'name'), null, said);
  app.propose();
  t.mock.timers.tick(31 * 60_000);
  assert.deepEqual(await app.say('sì', 'name'), { did: 'expired' });
});

test('a list that starts something is chosen from by hand; one that only opens what there is takes its number from anybody', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = talkingTo();
  await app.say('nuova sessione?', 'name');
  assert.equal(app.turn().outcome, 'Press the microphone and say yes, or click it.');
  app.read(t);
  for (const said of ['sì', 'la prima']) await app.say(said, 'name');
  assert.deepEqual([app.launches.length, app.turn().state, app.turn().outcome], [0, 'asks', wordsOf('by-hand', BY_HAND).outcome]);
  await app.say('la prima', 'hand');
  assert.equal(app.launches.length, 1);
  app.ran.length = 0;
  await app.say('vai alla sessione login', 'name');
  assert.equal(app.turn().outcome, 'Say its number, or click it.');
  app.read(t);
  await app.say('la seconda', 'name');
  assert.deepEqual(app.ran, [{ kind: 'session', sessionId: 'login' }]);
});

test('whoever said yes by the name is told how to, with the question in front of them', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = talkingTo();
  app.confirmations.request({ sessionId: 'user:voice', from: 'Voice', tool: 'start_session', title: 'Start?', details: [], answers: 'voice-or-click' });
  await app.say('sì', 'name');
  assert.deepEqual([app.turn().state, app.turn().outcome, app.shown.times], ['asks', 'A sound of the computer can say this too, so it does not count. Press the microphone and say it, or click.', 1]);
  app.confirmations.closeAll();
});

test('"Axiboard, done" has nothing of the app\'s begin: it counts where the step after is the user\'s too, or there is none', async (t) => {
  const app = speaking(t);
  const code = { text: 'Code', does: ['adds'], sessions: [WORK] };
  const steps = () => app.voice.plans.current()?.steps.map(({ state }) => state);
  app.propose({ goal: 'A page', steps: [{ text: 'Look', does: ['adds'] }, { text: 'Read', does: ['adds'] }, code] });
  await app.say('fallo tu', 'hand');
  t.mock.timers.tick(5000);
  assert.deepEqual([await app.say('fatto', 'name'), steps()], [{ did: 'step-done' }, ['done', 'waiting', 'waiting']]);
  t.mock.timers.tick(5000);
  assert.deepEqual([await app.say('fatto', 'name'), steps()], [BY_HAND, ['done', 'waiting', 'waiting']]);
  await settled();
  assert.equal(app.launches.length, 0);
  assert.deepEqual(await app.say('fatto', 'hand'), { did: 'step-done' });
  await settled();
  assert.equal(app.launches.length, 1);
  // One that begins is not the user's to say of.
  assert.equal(await app.say('fatto', 'name'), null);
  app.voice.plans.stop();
  app.propose({ goal: 'A page', steps: [code, { text: 'Look', does: ['adds'] }] });
  await app.say('guidami', 'hand');
  for (const left of [
    ['done', 'waiting'],
    ['done', 'done'],
  ]) {
    t.mock.timers.tick(5000);
    assert.deepEqual([await app.say('fatto', 'name'), steps()], [{ did: 'step-done' }, left]);
  }
});

test('an empty session opens with the name alone, one every five minutes: counted for all that is said, whoever understands it', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = createVoiceApp();
  t.after(() => {
    app.confirmations.closeAll();
  });
  const { control, immediate } = app.voice;
  const say = async (said, by) => {
    void immediate.said(said, Date.now(), by);
    await settled();
    return [app.launches.length, app.confirmations.list().length, immediate.turns().at(-1)?.outcome];
  };
  const model = async (by) => {
    const conversation = control.startConversation();
    conversation.hears('open a session in app', by);
    await control.call('start_session', { project: 'App' }, conversation);
    await settled();
    return [app.launches.length, app.confirmations.list().map(({ tool }) => tool)];
  };
  const NEW = 'nuova sessione in app';
  assert.deepEqual((await say(NEW, 'name')).slice(0, 2), [1, 0]);
  assert.deepEqual(await say(NEW, 'name'), [1, 1, 'With the name alone, one is opened every five minutes. Press the microphone and say yes, or click Allow.']);
  app.confirmations.closeAll();
  assert.deepEqual(await model('name'), [1, ['start_empty_session']]);
  app.confirmations.closeAll();
  assert.deepEqual(
    [(await say(NEW, 'hand')).slice(0, 2), (await say(NEW, 'hand')).slice(0, 2), await model('hand')],
    [
      [2, 0],
      [3, 0],
      [4, []],
    ],
  );
  t.mock.timers.tick(5 * 60_000 - 1);
  assert.deepEqual((await say(NEW, 'name')).slice(0, 2), [4, 1]);
  app.confirmations.closeAll();
  t.mock.timers.tick(1);
  assert.deepEqual(await model('name'), [5, []]);
  assert.deepEqual((await say(NEW, 'name')).slice(0, 2), [5, 1]);
});

test('with the name alone a note and a draft are asked about; what only reads, opens or watches is not', async (t) => {
  assert.deepEqual(FREE_BY_NAME, { open: 'free', watch: 'free', start_empty_session: 'now-and-then', add_note: 'asks', put_draft: 'asks' });
  const { world } = worldOnDisk(t);
  const app = createToolsApp({ world });
  // The session that is watched finishes: nothing waits for it any more.
  t.after(() => {
    world.live.set('menu', { busy: false });
    app.core.live.onEvent('cli-busy-state', ['menu', false]);
  });
  const CALLS = [
    ['add_note', { text: 'Buy bread' }, 'write in the notes: buy bread'],
    ['put_draft', { text: 'Buy bread' }, 'write a draft: buy bread'],
    ['watch', { session: 'Menu' }, 'tell me when menu is done'],
    ['run_app_command', { command: 'settings' }, 'open the settings'],
  ];
  const asked = async (by) => {
    const names = [];
    for (const [name, args, said] of CALLS) {
      app.conversation.hears(said, by);
      await app.call(name, args);
      if (app.question()) names.push(name);
      app.host.app.confirmations().closeAll();
    }
    return names;
  };
  assert.deepEqual([await asked('hand'), await asked('name')], [[], ['add_note', 'put_draft']]);
  // Not said how it was heard, it is as the name alone.
  assert.deepEqual(await asked(undefined), ['add_note', 'put_draft']);
});

test('the model is told how what it hears was heard, also of what the user then chose by hand', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const asked = [];
  const app = talkingTo({
    ask: async (said, by) => {
      asked.push([said, by]);
    },
  });
  for (const by of ['name', 'hand']) await app.say('scrivi in note: compra il pane', by);
  app.voice.control.propose(PLAN, app.voice.control.startConversation());
  // It may be for the plan on the board or for the project: the user says which.
  const CHANGE = 'aggiungi un passo alla fase uno';
  await app.say(CHANGE, 'name');
  app.read(t);
  await app.say('la seconda', 'hand');
  assert.deepEqual(asked, [
    ['scrivi in note: compra il pane', 'name'],
    ['scrivi in note: compra il pane', 'hand'],
    [CHANGE, 'name'],
  ]);
  app.voice.plans.stop();
});

test('what the model does of a sentence is held to how that sentence was heard', async (t) => {
  const { world } = worldOnDisk(t);
  const app = createToolsApp({ world });
  const step = async () => ({ text: '', isCut: false, calls: [{ name: 'add_note', args: { text: 'Buy bread' } }] });
  const thinking = new Thinking({
    model: { isChosen: () => true, note: () => '', warm: async () => {}, step },
    control: app.control,
    now: () => 0,
    log: {
      error: (...args) => {
        throw new Error(args.join(' '));
      },
    },
  });
  const outcomes = [];
  const audience = {
    signal: new AbortController().signal,
    show: ({ outcome }) => {
      outcomes.push(outcome);
    },
    choose() {},
    look() {},
    offer() {},
  };
  await thinking.ask({ text: 'write in the notes: buy bread', by: 'name' }, audience);
  assert.deepEqual([app.question()?.tool, outcomes.at(-1)], ['add_note', 'It waits for your answer: the question is on the screen.']);
  app.host.app.confirmations().closeAll();
  await thinking.ask({ text: 'write in the notes: buy bread', by: 'hand' }, audience);
  assert.deepEqual([app.question(), outcomes.at(-1)], [undefined, 'At the end of its notes: "Buy bread"']);
});

test('the name alone has a task thought through where no plan waits or is at work, and touches none that is there', async () => {
  const [TASK, CHANGE, WITH] = PLANNED;
  // One that is over takes nobody's place.
  for (const state of ['', 'done', 'stopped', 'withdrawn', 'expired']) {
    const { spoken, calls } = decidingOn({ state });
    assert.deepEqual([await spoken.hear(TASK, 0, 'name'), calls.includes('board.think')], [{ did: 'thinking', at: 'plan' }, true], state);
  }
  for (const open of [{ state: 'proposed' }, { state: 'approved' }, { state: 'paused' }, { thinks: true }, { state: 'done', thinks: true }]) {
    const { spoken, calls } = decidingOn(open);
    for (const said of [TASK, WITH]) assert.equal((await spoken.hear(said, 0, 'name'))?.did, 'by-hand', `${JSON.stringify(open)}: ${said}`);
    assert.deepEqual(
      calls.filter((call) => /think/i.test(call)),
      [],
      JSON.stringify(open),
    );
  }
  const { spoken } = decidingOn({ state: 'proposed' });
  for (const said of [CHANGE, 'togli il passo 1']) assert.equal((await spoken.hear(said, 0, 'name'))?.did, 'by-hand', said);
  assert.deepEqual(await spoken.hear('aiutami a ragionare', 0, 'name'), { did: 'no-task' });
  // With no plan there is no step to take out: it is for the model.
  assert.equal(await decidingOn({}).spoken.hear('togli il passo 1', 0, 'name'), null);
});

test('once a plan is over, "Axiboard, help me think" has another one thought of', async (t) => {
  const app = speaking(t);
  const [TASK] = PLANNED;
  app.propose();
  assert.deepEqual(await app.say(TASK, 'name'), BY_HAND);
  await app.say('guidami', 'hand');
  for (let step = 0; step < PLAN.steps.length; step += 1) {
    assert.deepEqual(await app.say(TASK, 'name'), BY_HAND);
    t.mock.timers.tick(5000);
    await app.say('fatto', 'name');
  }
  assert.equal(app.voice.plans.current()?.state, 'done');
  assert.deepEqual(await app.say(TASK, 'name'), { did: 'thinking', at: 'plan' });
  assert.equal(app.voice.board.board.cancel(), true);
});

test('no terminal opens by voice, whoever asks for it', async () => {
  const { immediate } = createVoiceApp().voice;
  for (const by of /** @type {('name' | 'hand')[]} */ (['name', 'hand'])) {
    await immediate.said('apri un nuovo terminale', Date.now(), by);
    assert.deepEqual([immediate.turns().at(-1)?.state, immediate.turns().at(-1)?.outcome], ['failed', 'The voice does not do this. It starts a terminal.'], by);
  }
});

test('where the keys would not do either, nobody is told to press them; where they do, the keys are named', async (t) => {
  const app = speaking(t);
  await app.ask();
  app.confirmations.clickOnly('user:voice');
  assert.deepEqual(await app.say('sì', 'name'), { did: 'click-only' });
  app.propose();
  assert.deepEqual(await app.say('sì', 'name'), { did: 'which-one' });
  app.confirmations.closeAll();
  app.voice.plans.clickOnly();
  assert.deepEqual([await app.say('fallo tu', 'name'), await app.say('riprova', 'name')], [{ did: 'click-only' }, BY_HAND]);
  app.voice.plans.stop();
  app.propose({ goal: 'x', steps: [{ text: 'Open it', does: ['adds'], apps: ['Numbers'] }] });
  const heard = await app.say('sì', 'hand');
  assert.equal(heard && wordsOf(heard.did, heard).outcome, 'It uses the screen. Press the microphone and say “do it” or “guide me”, or click.');
});
