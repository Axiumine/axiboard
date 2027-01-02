// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What the user is asked before a step uses the screen, and which answer counts.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { allowControl, needsYes } = require(srcPaths.file('src/main/screen-control/question'));
const { Confirmations } = require(srcPaths.file('src/main/manage/confirmations'));

const stepOf = (more = {}) => ({ place: 2, step: { text: 'Write the total', apps: ['Numbers'], marks: [], ...more } });
const local = { provider: 'local', model: 'qwen', effort: '' };
const claude = { provider: 'claude', model: '', effort: '' };

function asking(t, more = {}, signal = new AbortController().signal) {
  const confirmations = new Confirmations({ changed: () => {} });
  t.after(() => {
    confirmations.closeAll();
  });
  const asked = { step: stepOf(more.step), who: more.who ?? local, app: 'Numbers', code: more.code ?? null, isClickOnly: more.isClickOnly ?? false, minutes: more.minutes ?? 15, asksEach: more.asksEach ?? false, canSign: more.canSign ?? false, stops: { pause: 'Touch the mouse.', end: 'Click Stop.' } };
  const allowed = allowControl(confirmations, asked, signal).then(
    () => 'yes',
    (err) => err.message,
  );
  return { confirmations, allowed, question: confirmations.list()[0], said: Object.fromEntries(confirmations.list().flatMap(({ details }) => details.map(({ label, value }) => [label, value]))) };
}

test('the yes to the plan is enough only when nothing leaves the computer, the step is not marked and the system asks nothing', () => {
  const needs = (more) => needsYes({ step: stepOf(), who: local, app: 'Numbers', code: null, ...more });
  assert.deepEqual([needs({}), needs({ who: claude }), needs({ step: stepOf({ marks: ['deletes'] }) }), needs({ step: stepOf({ marks: ['unsure'] }) }), needs({ code: '123' })], [false, true, true, true, true]);
});

test('it says which app, for how long, who looks and what leaves the computer; no paired phone hears of it, or answers it', async (t) => {
  const { confirmations, question, said, allowed } = asking(t, { who: claude });
  assert.deepEqual([question.title, question.answers, question.where, confirmations.forPhones(), confirmations.answerFromPhone(question.id, true)], ['Let Axiboard use "Numbers" for 15 minutes?', 'voice-or-click', 'computer', [], false]);
  assert.equal(said['Step 2'], 'Write the total');
  assert.match(said['Who looks'], /^Claude Code, with your own login\. Before each action it gets the text of the step and a picture of the window/);
  assert.deepEqual([said['To pause it'], said['To end it']], ['Touch the mouse.', 'Click Stop.']);
  assert.match(said['It does'], /It touches no other app/);
  assert.equal(confirmations.answer(question.id, true), true);
  assert.equal(await allowed, 'yes');
});

test('a marked step takes a click, though the plan has its yes, and the question says what it may do', (t) => {
  const { question, said, confirmations } = asking(t, { step: { marks: ['deletes', 'publishes'], apps: ['Numbers', 'Mail'] } });
  assert.deepEqual([question.answers, said['It may']], ['click', 'delete something, send or publish something.']);
  assert.match(said['It does'], /names "Numbers", "Mail", and it touches no other app/);
  assert.match(said['Who looks'], /stay on this computer/);
  assert.equal(confirmations.answerByVoice(question.id, true, Date.now()), 'click-only');
});

test('once a text that others wrote came into the conversation, only a click says yes here too', (t) => {
  assert.equal(asking(t, { who: claude, isClickOnly: true }).question.answers, 'click');
});

test('where the system does not say what is under the mouse, it says that each click is asked about, but in a step that has its own', (t) => {
  assert.equal(asking(t, { who: claude }).said['It asks'], undefined);
  assert.match(asking(t, { who: claude, asksEach: true }).said['It asks'], /^Before each click, drag, Enter or Space/);
  assert.match(asking(t, { asksEach: true, step: { marks: ['deletes', 'moves', 'publishes'] } }).said['It asks'], /Before each click/, 'a mark is no yes to another kind');
  assert.equal(asking(t, { asksEach: true, step: { marks: ['deletes', 'moves', 'overwrites', 'publishes'] } }).said['It asks'], undefined);
});

test('on a Mac that is locked for it, the code of the question that follows comes first, and only the computer has it', (t) => {
  const { question, confirmations } = asking(t, { code: '407' });
  assert.deepEqual([question.where, confirmations.forPhones(), confirmations.answerFromPhone(question.id, true)], ['computer', [], false]);
  assert.equal(question.details[0].label, 'Then your Mac asks');
  assert.match(question.details[0].value, /407/);
});

test('a phone that may sign is asked too: for that app, with the mouse and the keyboard, and never with the code', (t) => {
  const { question, confirmations } = asking(t, { code: '407', canSign: true });
  assert.deepEqual([question.where, confirmations.wishOf(question.id)], ['signed', { app: 'Numbers', hands: true, minutes: 15 }]);
  const [sent] = confirmations.toSign();
  assert.equal(
    sent.details.some(({ label }) => label === 'Then your Mac asks'),
    false,
  );
  // Nor is the code anywhere else in what is signed. The id and the times are left out: they may hold its digits by chance.
  assert.doesNotMatch(JSON.stringify({ ...sent, id: '', askedAt: 0, expiresAt: 0 }), /407/);
  assert.deepEqual([confirmations.forPhones(), confirmations.answerFromPhone(question.id, true)], [[], false]);
});

test('a no, no answer, a stop, or another question that is open: each says why nothing was done', async (t) => {
  const no = asking(t);
  no.confirmations.answer(no.question.id, false);
  assert.match(await no.allowed, /said no/);
  const closed = asking(t);
  closed.confirmations.closeAll();
  assert.match(await closed.allowed, /no answer/);
  const ending = new AbortController();
  const stopped = asking(t, {}, ending.signal);
  ending.abort();
  assert.match(await stopped.allowed, /cancelled/);
  const busy = asking(t);
  await assert.rejects(allowControl(busy.confirmations, { step: stepOf(), who: local, app: 'Numbers', code: null, isClickOnly: false, minutes: 15, asksEach: false, canSign: false, stops: { pause: '', end: '' } }, new AbortController().signal), /Answer that, then press Try again/);
});
