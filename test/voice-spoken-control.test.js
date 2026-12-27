// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a decision that is said does, by what is open: a question of the voice, a
// plan, a list; and what it must not do.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { settled } = require('../testing/voice-app');
const srcPaths = require('../testing/paths');
const { speaking, PLAN } = require('./helpers/voice-spoken-control-world');

const { wordsOf } = require(srcPaths.file('src/main/voice/heard-words'));
const ON_SCREEN = {
  goal: 'A drawing',
  steps: [
    { text: 'Open', does: ['adds'] },
    { text: 'Draw', does: ['adds'], apps: ['Figma'] },
    { text: 'Save', does: ['adds'], apps: ['Figma'] },
  ],
};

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
  app.show(() => {
    app.confirmations.inSight(id, 1, true);
  });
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

test("the question of a session is not the voice's: nothing said answers it", async (t) => {
  const app = speaking(t);
  const asked = app.confirmations.request({ sessionId: 'lead', from: 'x', tool: 'run_task', title: 't', details: [] });
  app.show(() => {
    app.confirmations.inSight(asked.id, 1, true);
  });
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
  assert.deepEqual(await app.say("ok, sono d'accordo"), { did: 'who-does-it', how: 'Press the microphone and say “do it” or “guide me”, or click' });
  assert.equal(app.voice.plans.current().state, 'proposed');
  assert.deepEqual(await app.say("ok, sono d'accordo, fallo tu"), { did: 'approved', mode: 'do-it' });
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
  assert.deepEqual(
    [await app.say('togli il passo 7'), await app.say('remove step two')],
    [
      { did: 'no-step', step: 7 },
      { did: 'step-removed', step: 2 },
    ],
  );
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
