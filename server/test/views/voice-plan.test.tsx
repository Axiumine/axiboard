// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The board of the voice: all of the plan's text, the yes in a letter and Enter once its end was seen, and the keys
// that do what the desktop's buttons do.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { VoiceBoard } from '../../../src/common/ipc/voice-plan-api';
import { board, openVoice, plan, step, voiceLink, wait } from './voice-fixtures';
import type { Rendered, RenderOptions } from '../support/render-view';
import type { FakeLink, FakeLinkOptions } from '../support/fake-link';

const EXACT = { id: 'p1', revision: 1, hash: 'h1' };

/**
 * Until the end was read and then the engine was told. What is set while a test waits is drawn only as that wait ends,
 * so the telling, which goes by what was drawn, is in a second one.
 */
async function told(screen: Rendered): Promise<void> {
  await wait(screen, 200);
  await wait(screen, 300);
}

/** The view with the keyboard on the plan. */
async function onPlan(shown: VoiceBoard, options: RenderOptions = {}, computer: FakeLinkOptions['computer'] = {}): Promise<{ link: FakeLink; screen: Rendered; acts: () => unknown[] }> {
  const link = voiceLink({ 'get-voice-board': shown, ...computer });
  const screen = await openVoice(link, options);
  await screen.press('tab');
  return { link, screen, acts: () => link.callsOf('act-on-voice-plan').map(([act]) => act) };
}

test('the plan is shown whole: who thought it, the texts that left, each step with all it marks and starts', async () => {
  const { screen } = await onPlan(board({ isInOtherLanguage: true }), { height: 50 });
  await wait(screen, 300);
  // Lines wrap: they are read as one.
  const frame = (await screen.frame()).replace(/\s+/g, ' ');
  for (const words of [
    'Tidy the orders',
    'Thought through by Codex (gpt, high).',
    'One text left this computer:',
    'the text that left',
    'It came in another language',
    '1. do s1',
    'New · Sends or publishes · Uses the screen of Mail',
    'Axiboard never uses Bank: this step is yours. It moves money.',
    'It starts a session',
    'CLI: Claude Code',
    '2. do s2',
    'Yours to do',
    'Look at it twice.',
    'No longer in the plan',
    '- The old step',
    'What may go wrong',
    '• It may break [New]',
    'What it changes',
    'The steps that use the screen are yours. A server has no screen.',
    'y then Enter: do it.',
  ])
    assert.ok(frame.includes(words), `${words}\n${frame}`);
  await screen.destroy();
});

test('who wrote it is said for the local model and for a plan made while talking', async () => {
  const local = await onPlan(board({ by: { provider: 'local', label: 'Local', model: 'qwen', effort: '' }, sent: [] }));
  assert.match(await local.screen.frame(), /Thought through by the local model \(qwen\)/);
  assert.match(await local.screen.frame(), /Nothing left this computer\./);
  await local.screen.destroy();
  const talking = await onPlan(board({ by: null, sent: ['a', 'b'], plan: plan({ added: ['Tidy the orders'] }) }));
  assert.match(await talking.screen.frame(), /Tidy the orders \[New\]/);
  assert.match(await talking.screen.frame(), /Made while you talked/);
  assert.match(await talking.screen.frame(), /2 texts left this computer:/);
  await talking.screen.destroy();
});

test('y then Enter approves only once the end was read; a lone y, another key and a resize do nothing', async () => {
  const { link, screen } = await onPlan(board(), { height: 14 });
  assert.match(await screen.frame(), /There is more below: scroll to the end to approve\./);
  await screen.press('y', 'return');
  assert.deepEqual(link.callsOf('approve-voice-plan'), []);
  assert.deepEqual(link.callsOf('voice-plan-in-sight'), []);
  await screen.press('end');
  await told(screen);
  assert.deepEqual(link.callsOf('voice-plan-in-sight').at(-1), [EXACT, true]);
  await screen.press('y');
  assert.match(await screen.frame(), /Do it: the plan as it is written here\./);
  await screen.press('x', 'return');
  assert.deepEqual(link.callsOf('approve-voice-plan'), []);
  await screen.press('y');
  await screen.paste('yes');
  await screen.press('return', 'y');
  await screen.resize(100, 16);
  await screen.press('return');
  assert.deepEqual(link.callsOf('approve-voice-plan'), []);
  await screen.press('end');
  await told(screen);
  await screen.press('y', 'return');
  await screen.press('m', 'return');
  assert.deepEqual(link.callsOf('approve-voice-plan'), [
    [EXACT, 'do-it'],
    [EXACT, 'guide'],
  ]);
  // Another text is read from its beginning: the end seen of the one before counts for nothing.
  link.answer('get-voice-board', board({ plan: plan({ hash: 'h2' }) }));
  await screen.run(() => link.emit('voice-board-changed'));
  await wait(screen, 300);
  assert.match(await screen.frame(), /There is more below/);
  assert.deepEqual(link.callsOf('voice-plan-in-sight').at(-1), [EXACT, false]);
  await screen.destroy();
});

test('why a yes or an act did not count is said', async () => {
  const untold = () => {
    throw new Error('the engine is gone');
  };
  const spoken = plan({ answers: 'voice-or-click', steps: [step('s1')] });
  const { link, screen } = await onPlan(board({ plan: spoken }), {}, { 'approve-voice-plan': 'It changed.', 'voice-plan-in-sight': untold });
  await told(screen);
  assert.ok(link.callsOf('voice-plan-in-sight').length > 0);
  assert.doesNotMatch(await screen.frame(), /may not come back|use the screen/);
  await screen.press('y', 'return');
  assert.match(await screen.frame(), /It changed\./);
  await screen.destroy();
  const failing = await onPlan(
    board(),
    {},
    {
      'act-on-voice-plan': () => {
        throw new Error('the board is gone');
      },
    },
  );
  await failing.screen.press('n');
  assert.match(await failing.screen.frame(), /the board is gone/);
  await failing.screen.destroy();
});

test('a click on the plan gives it the keyboard, and a withdrawn one takes nothing', async () => {
  const link = voiceLink({ 'get-voice-board': board() });
  const screen = await openVoice(link);
  await screen.click('Tidy the orders');
  await screen.press('s');
  assert.deepEqual(link.callsOf('act-on-voice-plan'), [[{ act: 'stop' }]]);
  link.answer('get-voice-board', board({ plan: plan({ state: 'withdrawn' }) }));
  await screen.run(() => link.emit('voice-board-changed'));
  await screen.press('s', 'y');
  assert.match(await screen.frame(), /The plan was withdrawn\./);
  assert.equal(link.callsOf('act-on-voice-plan').length, 1);
  await screen.destroy();
});

test('n and s stop the plan, e explains, x takes the step under the cursor out', async () => {
  const { screen, acts } = await onPlan(board(), { height: 50 });
  await screen.press('n', 's', 'shift+e', 'e', 'x', 'down', 'e', 'k', 'x', 'j', 'x', 'g', 'shift+g', 'pageup', 'pagedown', 'home', 'end', 'up', 'up', 'down', 'down', 'down');
  assert.deepEqual(acts(), [{ act: 'stop' }, { act: 'stop' }, { act: 'explain-all' }, { act: 'explain', step: 1 }, { act: 'remove-step', plan: EXACT, stepId: 's1' }, { act: 'explain', step: 2 }, { act: 'remove-step', plan: EXACT, stepId: 's1' }, { act: 'remove-step', plan: EXACT, stepId: 's2' }]);
  await screen.destroy();
});

test('a step that is yours is done, and one that failed tried again, each with Enter', async () => {
  const steps = [step('s1', { state: 'failed' }), step('s2', { isYours: true }), step('s3', { state: 'done' })];
  const { screen, acts } = await onPlan(board({ plan: plan({ state: 'approved', steps }) }), { height: 50 });
  await wait(screen, 200);
  await screen.press('d', 'return', 'a', 'return', 'down', 'd', 'return', 'a', 'return', 'down', 'd', 'return', 'e', 'x', 'p', 'c');
  assert.deepEqual(acts(), [{ act: 'step-done', plan: EXACT, stepId: 's1' }, { act: 'try-again' }, { act: 'step-done', plan: EXACT, stepId: 's2' }, { act: 'pause' }]);
  await screen.destroy();
});

test('a paused plan goes on with Enter, and is changed in the words written for it', async () => {
  const { screen, acts } = await onPlan(board({ plan: plan({ state: 'paused' }) }), { height: 50 });
  assert.match(await screen.frame(), /It waits\. The sessions that have started/);
  await screen.press('r', 'return', 'c');
  await screen.type('only the orders');
  await screen.press('return', 'c', 'escape', 't');
  await screen.press('y');
  assert.deepEqual(acts(), [{ act: 'resume' }, { act: 'change', wanted: 'only the orders' }]);
  await screen.destroy();
});

test('t asks which other may think it through, saying that the task leaves the computer', async () => {
  const { screen, acts } = await onPlan(board(), { height: 40 });
  await screen.press('t');
  assert.match(await screen.frame(), /the task leaves this computer/);
  await screen.press('return');
  await screen.press('t', 'escape');
  assert.deepEqual(acts(), [{ act: 'think-with', provider: 'claude' }]);
  await screen.destroy();
});

test('a problem is said, and the task is thought through again with Enter or by another', async () => {
  const { screen, acts } = await onPlan(board({ problem: 'Codex did not answer.', plan: null }));
  assert.match(await screen.frame(), /Codex did not answer\./);
  await screen.press('f', 'return', 't', 'return', 's', 'n', 'y', 'e');
  assert.deepEqual(acts(), [{ act: 'think-again' }, { act: 'think-with', provider: 'claude' }]);
  await screen.destroy();
});

test('a plan nobody answered in time is thought through again by who wrote it', async () => {
  const { screen, acts } = await onPlan(board({ plan: plan({ state: 'expired' }) }));
  assert.match(await screen.frame(), /Nobody answered for half an hour/);
  await screen.press('f', 'return', 's', 'y');
  assert.deepEqual(acts(), [{ act: 'think-with', provider: 'codex' }]);
  await screen.destroy();
});

test('while another text is written no yes and no change is taken, and who thinks is said', async () => {
  const by = { provider: 'codex', label: 'Codex', model: '', effort: '' };
  const { link, screen, acts } = await onPlan(board({ thinking: { by, at: 'change', since: Date.now() - 3000, asks: false } }), { height: 50 });
  assert.match(await screen.frame(), /Codex is writing the plan again… \d s \(z cancels\)/);
  assert.match(await screen.frame(), /Another text is being written/);
  await screen.press('y', 'return', 'c', 't', 'f', 'z');
  assert.deepEqual(link.callsOf('approve-voice-plan'), []);
  assert.deepEqual(acts(), [{ act: 'cancel-thinking' }]);
  link.answer('get-voice-board', board({ plan: null, thinking: { by, at: 'plan', since: Date.now(), asks: true } }));
  await screen.run(() => link.emit('voice-board-changed'));
  assert.match(await screen.frame(), /Nothing has left this computer: Codex waits for your yes\./);
  await screen.destroy();
});

test('Enter opens a session a step started, asking which where it started several', async () => {
  const started = (sessionId: string) => ({ details: [{ label: 'CLI', value: sessionId }], sessionId, state: 'working' });
  // What a newer engine may say is shown as it says it.
  const odd = step('s1', { marks: ['encrypts'], sessions: [{ details: [], sessionId: 'a', state: 'resting' }] });
  const newer = await onPlan(board({ plan: plan({ state: 'approved', steps: [odd] }) }), { height: 40 });
  assert.match(await newer.screen.frame(), /encrypts/);
  assert.match(await newer.screen.frame(), /resting · enter opens it/);
  await newer.screen.destroy();
  const one = await onPlan(board({ plan: plan({ state: 'approved', steps: [step('s1', { sessions: [started('a')] })] }) }), { height: 40 });
  assert.match(await one.screen.frame(), /At work · enter opens it/);
  await one.screen.press('return');
  assert.deepEqual(one.acts(), [{ act: 'open-session', sessionId: 'a' }]);
  await one.screen.destroy();
  const two = await onPlan(board({ plan: plan({ state: 'approved', steps: [step('s1', { sessions: [started('a'), started('b')] })] }) }), { height: 40 });
  await two.screen.press('return', 'down', 'return');
  await two.screen.press('return', 'escape');
  assert.deepEqual(two.acts(), [{ act: 'open-session', sessionId: 'b' }]);
  await two.screen.destroy();
});

test("the model's free explanation is shown as words, and nothing of it acts", async () => {
  const plain = await onPlan(board({ explanation: { step: 2, source: 'Because it is safer.', isUi: false } }), { height: 60 });
  assert.match(await plain.screen.frame(), /Step 2 explained · the model's words, nothing here can be pressed/);
  assert.match(await plain.screen.frame(), /Because it is safer\./);
  await plain.screen.destroy();
  const drawn = await onPlan(board({ explanation: { step: null, source: 'root = TextContent("Drawn words")', isUi: true } }), { height: 60 });
  await wait(drawn.screen, 200);
  assert.match(await drawn.screen.frame(), /The plan explained/);
  assert.match(await drawn.screen.frame(), /Drawn words/);
  await drawn.screen.destroy();
  const broken = await onPlan(board({ explanation: { step: 1, source: 'only some words', isUi: true } }), { height: 60 });
  assert.match(await broken.screen.frame(), /only some words/);
  await broken.screen.destroy();
});
