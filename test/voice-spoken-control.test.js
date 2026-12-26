// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a decision that is said does, by what is open: a question of the voice, a
// plan, a list; and what it must not do.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { takeOut } = require('../testing/reasoning');
const { createVoiceApp, settled } = require('../testing/voice-app');
const srcPaths = require('../testing/paths');

const { wordsOf } = require(srcPaths.file('src/main/voice/heard-words'));

const WORK = { project: 'App', prompt: 'Fix the parser' };
const PLAN = { goal: 'A page', steps: [{ text: 'Look', does: ['adds'] }, { text: 'Code', does: ['adds'], sessions: [{ project: 'App', prompt: 'Write it' }] }] };
const ON_SCREEN = { goal: 'A drawing', steps: [{ text: 'Open', does: ['adds'] }, { text: 'Draw', does: ['adds'], apps: ['Figma'] }, { text: 'Save', does: ['adds'], apps: ['Figma'] }] };

/** The voice, with a clock the test moves. `say` speaks now, or began `ago` milliseconds ago. */
function speaking(t) {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout', 'setInterval'], now: 1_000_000 });
  const app = createVoiceApp();
  /** A page that shows something says so again and again. */
  const show = (tell) => { tell(); setInterval(tell, 250); };
  const conversation = app.voice.control.startConversation();
  const say = (said, ago = 0) => app.voice.spoken.hear(said, Date.now() - ago, 'hand');
  const wait = ms => t.mock.timers.tick(ms);
  const question = () => app.confirmations.list().find(({ sessionId }) => sessionId === 'user:voice');
  const ask = async ({ isSeen = true } = {}) => {
    const { value } = await app.voice.control.call('start_session', WORK, conversation);
    const { id } = question();
    if (isSeen) show(() => { app.confirmations.inSight(id, 1, true); });
    wait(1000);
    return value.requestId;
  };
  const propose = (args) => {
    const plan = app.voice.control.propose(args, conversation);
    show(() => { app.voice.plans.inSight(plan, 1, true); });
    wait(1000);
    return plan;
  };
  /** A list on the screen, for as long as it takes to read it. */
  const offer = (count) => {
    const { list } = app.voice.spoken;
    list.offer(count);
    show(() => { list.inSight(1, true); });
    wait(1000);
  };
  t.after(() => { app.confirmations.closeAll(); app.voice.plans.stop(); });
  return { ...app, offer, conversation, say, wait, show, question, ask, propose, outcome: async (id) => { await settled(); return (await app.voice.control.stateOf(id, conversation, { seconds: 0 })).status; } };
}

test('with nothing open, no decision does anything: it is for the model', async (t) => {
  const app = speaking(t);
  for (const said of ['sì', 'no', 'fallo tu', 'guidami', 'pausa', 'riprendi', 'stop', 'annulla', 'togli il passo 1', 'spiega meglio', 'la seconda']) assert.equal(await app.say(said), null, said);
  assert.equal(await app.say('apri le impostazioni'), null);
  assert.deepEqual(app.launches, []);
});

test('a spoken yes starts what was asked, a spoken no does not', async (t) => {
  const app = speaking(t);
  const yes = await app.ask();
  assert.deepEqual(await app.say('Sì.'), { did: 'answered', yes: true });
  assert.equal(await app.outcome(yes), 'done');
  assert.equal(await app.say('sì'), null, 'a second yes finds nothing');
  const no = await app.ask();
  assert.deepEqual(await app.say('no, grazie'), { did: 'answered', yes: false });
  assert.equal(await app.outcome(no), 'refused');
  const did = await app.ask();
  assert.equal(await app.say('guidami'), null, 'no answer to a question');
  assert.deepEqual(await app.say('ok, fallo tu'), { did: 'answered', yes: true });
  assert.equal(await app.outcome(did), 'done');
  assert.equal(app.launches.length, 2);
});

test('a yes that began before the question could be read counts for nothing', async (t) => {
  const app = speaking(t);
  await app.ask({ isSeen: false });
  assert.deepEqual(await app.say('sì'), { did: 'look-first' }, 'no window showed it');
  const { id } = app.question();
  app.show(() => { app.confirmations.inSight(id, 1, true); });
  app.wait(1500);
  assert.deepEqual(await app.say('sì', 600), { did: 'too-soon' });
  assert.deepEqual(await app.say('no', 5000), { did: 'too-soon' });
  await settled();
  assert.deepEqual([app.launches.length, app.confirmations.list().length], [0, 1]);
  assert.deepEqual(await app.say('sì'), { did: 'answered', yes: true });
});

test('"show me where" is for the step to do now of a plan with "Guide me", and says why when it cannot be shown', async (t) => {
  const app = speaking(t);
  assert.equal(await app.say('fammi vedere dove'), null);
  app.propose({ ...ON_SCREEN, steps: ON_SCREEN.steps.slice(1) });
  assert.equal(await app.say('fammi vedere dove'), null, 'nobody approved it yet');
  await app.say('guidami');
  assert.deepEqual(await app.say('show me where'), { did: 'step-just-changed' });
  app.wait(2000);
  const heard = await app.say('fammi vedere dove');
  assert.deepEqual([heard.did, heard.why], ['not-shown', 'Axiboard cannot look at the screen on this system.']);
  assert.deepEqual(wordsOf(heard.did, heard), { action: 'Show me where', outcome: heard.why, state: 'failed' });
  t.mock.method(app.voice.board.where, 'showByVoice', () => ({ did: 'looking', whyNot: '' }));
  const looking = await app.say('fammi vedere dove');
  assert.deepEqual([looking, wordsOf(looking.did, looking).state], [{ did: 'looking' }, 'done']);
});

test('a yes after the minute is over, or on a question closed meanwhile, starts nothing', async (t) => {
  const app = speaking(t);
  const late = await app.ask();
  app.wait(59_000);
  assert.equal(await app.say('sì'), null);
  assert.equal(await app.outcome(late), 'expired');
  const closed = await app.ask();
  const { id } = app.question();
  app.confirmations.closeAll();
  assert.equal(await app.say('sì'), null);
  assert.equal(app.confirmations.answer(id, true), false);
  assert.equal(await app.outcome(closed), 'expired');
  assert.equal(app.launches.length, 0);
});

test('a question that closes between looking and answering is no answer', async (t) => {
  const app = speaking(t);
  await app.ask();
  t.mock.method(app.confirmations, 'answerByVoice', () => 'not-open');
  assert.equal(await app.say('sì'), null);
});

test('the question of a session is not the voice\'s: nothing said answers it', async (t) => {
  const app = speaking(t);
  const asked = app.confirmations.request({ sessionId: 'lead', from: 'x', tool: 'run_task', title: 't', details: [] });
  app.show(() => { app.confirmations.inSight(asked.id, 1, true); });
  app.wait(5000);
  for (const said of ['sì', 'no', 'stop', 'annulla', 'fallo tu']) assert.equal(await app.say(said), null, said);
  assert.equal(app.confirmations.list().length, 1);
});

test('after a text others wrote, a spoken yes answers no question; a no still takes it away', async (t) => {
  const app = speaking(t);
  const id = await app.ask();
  app.conversation.othersTextComesIn();
  assert.deepEqual(await app.say('sì'), { did: 'click-only' });
  assert.equal(app.confirmations.list().length, 1);
  assert.deepEqual(await app.say('no'), { did: 'withdrawn' });
  assert.equal(await app.outcome(id), 'expired');
  app.propose(PLAN);
  assert.deepEqual(await app.say('sì'), { did: 'click-only' });
  assert.equal(app.voice.plans.current().state, 'proposed');
  assert.equal(app.launches.length, 0);
});

test('a no to a question that takes a click only takes that question away, and leaves the plan at work', async (t) => {
  const app = speaking(t);
  app.propose(PLAN);
  await app.say('sì');
  app.conversation.othersTextComesIn();
  const id = await app.ask();
  assert.deepEqual(await app.say('no'), { did: 'withdrawn' });
  assert.deepEqual([await app.outcome(id), app.voice.plans.current().state], ['expired', 'approved']);
});

test('"no, wait" with nothing to pause is a no to what is open', async (t) => {
  const app = speaking(t);
  const id = await app.ask();
  assert.equal(await app.say('aspetta'), null, 'a wait alone answers nothing');
  assert.deepEqual(await app.say('no, aspetta', 5000), { did: 'too-soon' });
  assert.deepEqual(await app.say('No, aspetta.'), { did: 'answered', yes: false });
  assert.equal(await app.outcome(id), 'refused');
  assert.equal(await app.say('no, wait'), null);
  app.propose(PLAN);
  assert.deepEqual(await app.say('no, wait'), { did: 'withdrawn' });
});

test('stop and cancel close the question, whenever they were said', async (t) => {
  const app = speaking(t);
  for (const said of ['stop', 'annulla', 'fermati', 'lascia stare']) {
    const id = await app.ask({ isSeen: false });
    assert.deepEqual(await app.say(said, 60_000), { did: 'withdrawn' }, said);
    assert.equal(await app.outcome(id), 'expired');
  }
});

test('a plan without apps is approved with a yes; one that uses the screen needs who does it', async (t) => {
  const app = speaking(t);
  app.propose(PLAN);
  assert.deepEqual(await app.say('sì'), { did: 'approved', mode: 'do-it' });
  assert.deepEqual(await app.say('stop'), { did: 'stopped' });
  app.propose(ON_SCREEN);
  assert.deepEqual(await app.say('ok, sono d\'accordo'), { did: 'who-does-it', how: 'Press the microphone and say “do it” or “guide me”, or click' });
  assert.equal(app.voice.plans.current().state, 'proposed');
  assert.deepEqual(await app.say('ok, sono d\'accordo, fallo tu'), { did: 'approved', mode: 'do-it' });
  assert.deepEqual(await app.say('annulla'), { did: 'stopped' });
  app.propose(ON_SCREEN);
  assert.deepEqual(await app.say('guidami'), { did: 'approved', mode: 'guide' });
});

test('a yes said before the plan was there, and a no', async (t) => {
  const app = speaking(t);
  app.propose(PLAN);
  assert.deepEqual([await app.say('sì', 500), await app.say('no', 1500)], [{ did: 'too-soon' }, { did: 'too-soon' }]);
  assert.deepEqual(await app.say('no'), { did: 'withdrawn' });
  assert.equal(app.voice.plans.current().state, 'withdrawn');
});

test('a plan at work: pause, go on, stop', async (t) => {
  const app = speaking(t);
  app.propose(PLAN);
  assert.equal(await app.say('pausa'), null, 'it is not at work yet');
  await app.say('sì');
  assert.equal(await app.say('no'), null);
  assert.deepEqual([await app.say('no, aspetta'), await app.say('riprendi'), await app.say('stop!')], [{ did: 'paused' }, { did: 'resumed' }, { did: 'stopped' }]);
  assert.equal(await app.say('riprendi'), null);
});

test('a step taken out by its number: the plan has to be approved again', async (t) => {
  const app = speaking(t);
  app.propose(ON_SCREEN);
  assert.deepEqual(await app.say('togli il passo 3'), { did: 'step-removed', step: 3 });
  assert.deepEqual(await app.say('fallo tu'), { did: 'look-first' }, 'nobody saw the new text yet');
  assert.deepEqual(await app.say('togli il passo 2'), { did: 'step-just-changed' }, 'said of the text before');
  app.wait(1000);
  assert.deepEqual([await app.say('togli il passo 7'), await app.say('remove step two')], [{ did: 'no-step', step: 7 }, { did: 'step-removed', step: 2 }]);
  app.wait(1000);
  assert.deepEqual(await app.say('togli il primo passo'), { did: 'only-step', step: 1 });
});

test('a question and a plan both wait: a yes or a no is for neither, a stop is for both', async (t) => {
  const app = speaking(t);
  app.propose(PLAN);
  const id = await app.ask();
  for (const said of ['sì', 'no', 'fallo tu']) assert.deepEqual(await app.say(said), { did: 'which-one' }, said);
  assert.deepEqual([app.confirmations.list().length, app.voice.plans.current().state], [1, 'proposed']);
  assert.deepEqual(await app.say('spiega meglio'), { did: 'explain' });
  assert.deepEqual(await app.say('stop'), { did: 'withdrawn' });
  assert.deepEqual([await app.outcome(id), app.voice.plans.current().state], ['expired', 'withdrawn']);
  app.propose(PLAN);
  assert.deepEqual(await app.say('spiega meglio'), { did: 'thinking', at: 'explanation' });
});

test('one of the list on the screen, once, and only one there is', async (t) => {
  const app = speaking(t);
  const { list } = app.voice.spoken;
  const { offer } = app;
  list.offer(2);
  assert.deepEqual(await app.say('la seconda'), { did: 'look-first' });
  offer(2);
  assert.deepEqual(await app.say('la seconda', 1), { did: 'too-soon' });
  assert.deepEqual(await app.say('la seconda', 1001), { did: 'too-soon' });
  assert.equal(await app.say('la terza'), null);
  assert.deepEqual(await app.say('la seconda'), { did: 'picked', place: 2 });
  assert.equal(await app.say('la seconda'), null);
  offer(2);
  assert.equal(await app.say('sì'), null, 'a yes picks none of two');
  assert.deepEqual(await app.say('annulla'), { did: 'withdrawn' });
  offer(1);
  assert.equal(await app.say('guidami'), null);
  assert.deepEqual(await app.say('sì'), { did: 'picked', place: 1 }, 'the only one');
  offer(2);
  list.offer(0);
  assert.equal(await app.say('la prima'), null);
  offer(2);
  app.wait(59_000);
  assert.equal(await app.say('la prima'), null, 'its minute is over');
});

test('a list that came after the plan takes the yes and the no: neither is for the plan', async (t) => {
  const app = speaking(t);
  const { list } = app.voice.spoken;
  app.propose(PLAN);
  const { offer } = app;
  const state = () => app.voice.plans.current().state;
  offer(1);
  assert.deepEqual([await app.say('sì'), state()], [{ did: 'picked', place: 1 }, 'proposed']);
  offer(2);
  assert.deepEqual([await app.say('sì'), state()], [{ did: 'which-one' }, 'proposed']);
  assert.deepEqual([await app.say('no'), state(), list.count()], [{ did: 'withdrawn' }, 'proposed', 0]);
  offer(2);
  assert.deepEqual(await app.say('fallo tu'), { did: 'approved', mode: 'do-it' }, 'this is said of a plan');
});

test('a change that may be for the board or for the project is asked about', async (t) => {
  const app = speaking(t);
  assert.equal(await app.say('aggiungi al piano i test'), null, 'no plan is on the board');
  app.propose({ ...PLAN, questions: ['Quale framework di test?'] });
  assert.deepEqual(await app.say('aggiungi al piano i test'), { did: 'which-plan' });
  assert.equal(await app.say('aggiungi al piano di App i test'), null, 'a project by its name');
  assert.equal(app.voice.board.board.view().thinking, null);
  assert.deepEqual(await app.say('usa un framework di test leggero'), { did: 'thinking', at: 'change' }, 'it answers the board');
});

test('while the plan is written again a yes is for nothing, and nobody else can be asked to think', async (t) => {
  const app = speaking(t);
  const { board } = app.voice.board;
  assert.deepEqual(await app.say('ragionaci con Codex'), { did: 'nobody-thinks' }, 'there is no task on the board');
  app.propose(PLAN);
  t.mock.method(board, 'isRewriting', () => true);
  assert.deepEqual(await app.say('sì'), { did: 'rewriting' });
  assert.equal(app.voice.plans.current().state, 'proposed');
  t.mock.method(board, 'thinkWith', () => 'at-work');
  assert.deepEqual(await app.say('ragionaci con Codex'), { did: 'at-work' });
});

test('the sessions of an approved step start as they were approved, once the step before is done', async (t) => {
  const app = speaking(t);
  const plan = app.propose(PLAN);
  assert.throws(() => app.voice.plans.begin(plan, 'step-1'), /has not approved/);
  assert.equal(await app.say('fatto'), null, 'no step is being done');
  await app.say('sì');
  await settled();
  assert.deepEqual([app.launches.length, app.voice.board.board.view().plan.steps[0].isYours], [0, true]);
  app.wait(1000);
  assert.deepEqual(await app.say('fatto'), { did: 'step-done' });
  await settled();
  assert.deepEqual([app.launches[0].spec.initialPrompt, app.launches[0].trusted], ['Task:\nWrite it', { origin: 'voice' }]);
  const [{ sessionId, state }] = app.voice.board.board.view().plan.steps[1].sessions;
  assert.deepEqual([sessionId, state, app.launches.length], ['new-1', 'working', 1]);
});

test('a folder that changed after the approval, or a plan that was stopped: the session of the step does not start', async (t) => {
  const app = speaking(t);
  app.propose({ goal: 'x', steps: [{ text: 'Code', does: ['adds'], sessions: [{ project: 'App', prompt: 'a' }, { project: 'App', prompt: 'b' }] }] });
  app.world.settings.permissionMode = 'bypassPermissions';
  await app.say('sì');
  await settled();
  const [{ state, note }] = app.voice.board.board.view().plan.steps;
  assert.deepEqual([state, app.launches.length], ['failed', 0]);
  assert.match(note, /changed after the user was asked/);
  app.world.settings.permissionMode = null;
  assert.deepEqual(await app.say('riprova'), { did: 'began-again' });
  assert.deepEqual(await app.say('stop'), { did: 'stopped' });
  await settled();
  assert.ok(app.launches.length < 2);
  assert.equal(await app.say('riprova'), null);
});

test('a session of a step that did not start is started again, those that did are not', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const app = createVoiceApp({ answer: nth => (nth === 2 ? { error: 'No room.' } : null) });
  const { control, plans, board: { board } } = app.voice;
  const code = { text: 'Code', does: ['adds'], sessions: [{ project: 'App', prompt: 'a' }, { project: 'App', prompt: 'b' }] };
  const click = async (plan) => {
    plans.inSight(plan, 1, true);
    plans.approve(plan, 'do-it');
    // Two sessions, one after the other.
    await settled();
    await settled();
  };
  await click(control.propose({ goal: 'x', steps: [code, { text: 'Look', does: ['adds'] }] }, control.startConversation()));
  assert.deepEqual([board.view().plan.steps[0].state, board.view().plan.steps[0].note], ['failed', 'The session did not start. No room.']);
  assert.equal(takeOut(plans, 2), 'removed', 'a new text to approve, with the step as it was');
  await click(plans.current());
  assert.deepEqual(board.view().plan.steps[0].sessions.map(({ sessionId }) => sessionId), ['new-1', 'new-3']);
  assert.deepEqual(app.launches.map(({ spec }) => spec.initialPrompt), ['Task:\na', 'Task:\nb', 'Task:\nb']);
  plans.stop();
});

test('where the user does the steps, the app starts no session', async (t) => {
  const app = speaking(t);
  const { plans, sessions } = app.voice;
  const plan = app.propose({ goal: 'x', steps: [{ text: 'Code', does: ['adds'], sessions: [WORK] }] });
  assert.deepEqual(await app.say('guidami'), { did: 'approved', mode: 'guide' });
  await assert.rejects(sessions.startThoseOf(plans.begin(plan, 'step-1')), /The user does the steps of this plan/);
  assert.deepEqual(app.launches, []);
});

test('the model\'s other text for a plan is to be approved again', async (t) => {
  const app = speaking(t);
  app.propose(PLAN);
  await app.say('sì');
  const next = app.voice.control.revise({ ...PLAN, goal: 'Another' }, app.conversation);
  assert.deepEqual([next.revision, next.state], [2, 'proposed']);
  assert.throws(() => app.voice.control.propose({ goal: 'x', steps: [{ text: 'x', does: ['adds'], sessions: [{ project: 'Nowhere', prompt: 'x' }] }] }, app.conversation), /No project named/);
});

test('tried again, a session of a step that was closed starts anew, and the others stay', async (t) => {
  const app = speaking(t);
  app.propose({ goal: 'x', steps: [{ text: 'Code', does: ['adds'], sessions: [{ project: 'App', prompt: 'a' }, { project: 'App', prompt: 'b' }] }] });
  await app.say('fallo tu');
  await settled();
  Object.assign(app.world.live.get('new-1'), { busy: false, exited: true });
  Object.assign(app.world.live.get('new-2'), { busy: false });
  app.control.shared.live.onEvent('process-exited', ['new-1', 1]);
  app.control.shared.live.onEvent('cli-busy-state', ['new-2', false]);
  for (let turn = 0; turn < 5; turn++) await settled();
  const { board } = app.voice.board;
  assert.deepEqual(board.view().plan.steps[0].state, 'failed');
  assert.deepEqual(await app.say('riprova'), { did: 'began-again' });
  await settled();
  assert.deepEqual(app.launches.map(({ spec }) => spec.initialPrompt), ['Task:\na', 'Task:\nb', 'Task:\na']);
  assert.deepEqual(board.view().plan.steps[0].sessions.map(({ sessionId }) => sessionId), ['new-3', 'new-2']);
});

test('a yes to a plan that waited too long is told so; once the board is cleared it is for the model', async (t) => {
  const app = speaking(t);
  app.propose(PLAN);
  app.voice.plans.inSight(app.voice.plans.current(), 1, false);
  t.mock.timers.tick(31 * 60_000);
  assert.deepEqual([await app.say('fallo tu'), await app.say('sì')], [{ did: 'expired' }, { did: 'expired' }]);
  app.voice.board.board.windowClosed();
  assert.equal(await app.say('fallo tu'), null);
});

test('a step is explained by its number, when the plan has it', async (t) => {
  const app = speaking(t);
  assert.equal(await app.say('spiega meglio il passo 2'), null, 'no plan');
  app.propose(PLAN);
  assert.deepEqual([await app.say('spiega meglio il passo 2'), await app.say('explain step 9')], [{ did: 'thinking', at: 'explanation' }, { did: 'no-step-to-explain', step: 9 }]);
  assert.deepEqual(await app.say('annulla'), { did: 'left-thinking' });
  assert.equal(app.voice.plans.current().state, 'proposed');
});

test('the effort of a session in a plan is part of what is approved, and a start that failed without a word is told all the same', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const app = createVoiceApp({ answer: () => ({}) });
  const { control, plans, board: { board } } = app.voice;
  control.propose({ goal: 'x', steps: [{ text: 'Code', does: ['adds'], sessions: [{ ...WORK, cli: 'claude', model: 'opus', effort: 'high' }] }] }, control.startConversation());
  plans.inSight(plans.current(), 1, true);
  plans.approve(plans.current(), 'do-it');
  await settled();
  const [{ note, sessions: [{ details }] }] = board.view().plan.steps;
  assert.match(details.map(({ value }) => value).join(' '), /high/i);
  assert.equal(note, 'The session did not start.');
  plans.stop();
});

test('"done" said of a step that failed does not go on: its work may not be there', async (t) => {
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: 1_000_000 });
  const app = createVoiceApp({ answer: () => ({ error: 'No room.' }) });
  const { control, plans, spoken } = app.voice;
  control.propose({ goal: 'x', steps: [{ text: 'Code', does: ['adds'], sessions: [{ project: 'App', prompt: 'a' }] }, { text: 'Look', does: ['adds'] }] }, control.startConversation());
  plans.inSight(plans.current(), 1, true);
  plans.approve(plans.current(), 'do-it');
  await settled();
  await settled();
  t.mock.timers.tick(5000);
  assert.deepEqual([await spoken.hear('fatto', Date.now(), 'hand'), plans.current().steps.map(({ state }) => state)], [{ did: 'step-failed' }, ['failed', 'waiting']]);
  plans.stop();
});
