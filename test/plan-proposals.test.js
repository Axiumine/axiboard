// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plans the user approves: what one may say, and that only what was
// approved is done, as it was approved and while it is.
const { afterEach, test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { takeOut } = require('../testing/reasoning');

const { PlanProposals, PLAN_MS } = require(srcPaths.file('src/main/manage/plan-proposals'));
const { planContent, PLAN_TOOL } = require(srcPaths.file('src/main/manage/plan-content'));
const { Refusal } = require(srcPaths.file('session-control-messages'));

const does = ['adds'];
const STEPS = [
  { text: 'Open the board', does },
  { text: 'Draw', does, apps: ['Figma'] },
  { text: 'Ask for the code', does, sessions: [{ project: 'App', prompt: 'Write it' }] },
];
const resolve = ({ project }) => ({ details: [{ label: 'Project', value: project }], seal: `seal of ${project}` });
const contentOf = (more = {}) => planContent({ goal: 'A new page', steps: STEPS, ...more }, resolve);

const made = [];
afterEach(() => {
  for (const plans of made.splice(0)) plans.stop();
});

/** A plan in front of the user, with a clock a test moves. */
function proposed({ answers = 'voice-or-click', content = contentOf() } = {}) {
  const world = { now: 1_000_000, told: [] };
  const plans = new PlanProposals({ changed: (plan) => world.told.push([plan.state, plan.revision]), now: () => world.now });
  made.push(plans);
  const plan = plans.propose(content, answers);
  const states = () => plans.current().steps.map(({ state }) => state);
  return Object.assign(world, { plans, plan, states });
}
/** A click on a text that is all in sight. */
function click(plans, plan, mode = 'do-it') {
  plans.inSight(plan, 1, true);
  return plans.approve(plan, mode);
}
/** The same, approved with a click. */
function approved(mode = 'do-it', options = {}) {
  const world = proposed(options);
  assert.equal(click(world.plans, world.plan, mode), 'approved');
  const run = (id, outcome = 'done') => world.plans.finish(world.plans.begin(world.plan, id), outcome);
  return Object.assign(world, { run });
}
/** Its steps, by what the user sees of them. */
const stepsOf = (plans) => plans.current().steps.map(({ id, state }) => ({ id, state }));

const NOT_APPROVED = /The user has not approved this plan as it is now/;

test('a device approves the text it shows, which no window here has to show, and the plan keeps whose yes it was', () => {
  const { plans, plan } = proposed({ answers: 'click' });
  assert.equal(plans.approveFromDevice({ ...plan, hash: 'another' }, 'do-it'), 'changed');
  assert.deepEqual([plan.isFromDevice, plans.approveFromDevice(plan, 'do-it'), plans.current().isFromDevice, plans.current().state], [false, 'approved', true, 'approved']);
  assert.equal(plans.approveFromDevice(plan, 'do-it'), 'not-open');
  plans.pause();
  assert.equal(plans.revise(contentOf({ goal: 'Another page' }), 'click').isFromDevice, true, 'another text of it too');
  plans.stop();
  plans.goesOnFromDevice();
  assert.equal(plans.propose(contentOf(), 'click').isFromDevice, false, 'not another plan');
});

test('a plan that was approved here and goes on from a device is as one that was approved there', () => {
  const { plans, plan } = approved();
  assert.equal(plans.current().isFromDevice, false);
  plans.goesOnFromDevice();
  assert.deepEqual([plans.current().isFromDevice, plans.current().hash], [true, plan.hash]);
});

test('a plan says what for, step by step, with its limits', () => {
  const content = contentOf({ risks: ['It may\n  take   long'], touches: ['The folder app'], alternatives: null, questions: ['Which colour?'] });
  assert.deepEqual(
    content.steps.map(({ id, apps, sessions }) => [id, apps, sessions.length]),
    [
      ['step-1', [], 0],
      ['step-2', ['Figma'], 0],
      ['step-3', [], 1],
    ],
  );
  assert.deepEqual(content.steps[2].sessions[0], { project: 'App', prompt: 'Write it', details: [{ label: 'Project', value: 'App' }], seal: 'seal of App' });
  assert.deepEqual([content.risks, content.touches, content.alternatives, content.questions], [['It may take long'], ['The folder app'], [], ['Which colour?']]);
  const full = contentOf({ steps: [{ text: 'a', apps: null, sessions: [{ project: 'App', cli: 'codex', model: 'm', effort: 'high', prompt: 'x' }] }] });
  assert.deepEqual(Object.keys(full.steps[0].sessions[0]), ['project', 'cli', 'model', 'effort', 'prompt', 'details', 'seal']);
});

test('what is not a plan, or too much of one, is refused', () => {
  const many = (count, of) => Array.from({ length: count }, () => of);
  for (const wrong of [
    { goal: '' },
    { goal: '   ' },
    { goal: 'x'.repeat(401) },
    { goal: 3 },
    { steps: [] },
    { steps: many(13, { text: 'x' }) },
    { steps: 'all of them' },
    { steps: [{ text: ' ' }] },
    { steps: [{ text: 'x'.repeat(401) }] },
    { steps: [{ text: 'x', apps: many(6, 'Figma') }] },
    { steps: [{ text: 'x', apps: ['x'.repeat(81)] }] },
    { steps: [{ text: 'x', apps: [' '] }] },
    { steps: [{ text: 'x', sessions: many(4, { project: 'App', prompt: 'x' }) }] },
    { steps: [{ text: 'x', sessions: [{ project: 'App' }] }] },
    { steps: [{ text: 'x', sessions: [{ project: 'App', prompt: 'x', cli: 'bash' }] }] },
    { steps: [{ text: 'x', sessions: [{ project: 'App', prompt: 'x'.repeat(20001) }] }] },
    { steps: [{ text: 'x', approved: true }] },
    { steps: [{ text: 'x', sessions: [{ project: 'App', prompt: 'x', seal: 'mine' }] }] },
    { risks: many(9, 'x') },
    { risks: ['x'.repeat(401)] },
    { questions: [''] },
  ])
    assert.throws(() => contentOf(wrong), Refusal, JSON.stringify(wrong).slice(0, 80));
  assert.throws(() => planContent(null, resolve), Refusal);
  assert.throws(
    () =>
      planContent({ goal: 'x', steps: STEPS }, () => {
        throw new Refusal('This project is closed.');
      }),
    /This project is closed/,
  );
  assert.equal(PLAN_TOOL.inputSchema.additionalProperties, false);
});

test('nothing in a plan hides from who reads it, or changes after', () => {
  const content = contentOf({ goal: 'Safe\u202e step', steps: [{ text: 'x', sessions: [{ project: 'App', prompt: `Do it${'\n'.repeat(60)}rm -rf` }] }] });
  assert.equal(content.goal, 'Safe\\u{202e} step');
  assert.equal(content.steps[0].sessions[0].prompt, 'Do it\n[59 blank lines]\nrm -rf', 'the session gets what the user reads');
  assert.throws(() => {
    'use strict';
    content.steps.push({});
  }, TypeError);
  assert.throws(() => {
    'use strict';
    content.steps[0].sessions[0].details[0].value = 'other';
  }, TypeError);
});

test('a step that deletes, moves, overwrites or publishes is marked by the app: by what was said of it, by its words, and when nothing was said', () => {
  const marks = (...steps) => contentOf({ steps }).steps.map((step) => step.marks);
  const asks = (prompt) => ({ text: 'Ask a session', does, sessions: [{ project: 'App', prompt }] });
  assert.deepEqual(marks({ text: 'Look', does: ['reads'] }, { text: 'Look' }, { text: 'Tidy up', does: ['reads', 'publishes', 'deletes'] }), [[], ['unsure'], ['deletes', 'publishes']]);
  for (const [mark, ...said] of [
    ['deletes', 'Togli le cartelle .git', 'Svuota il cestino', 'Clean up the disk', 'Run rm -rf build', 'È da eliminare'],
    ['moves', 'Sposta le foto', 'Rinomina i file', 'Rename the module', 'Move it to src', 'mv a b'],
    ['overwrites', 'Sovrascrivi il file', 'Sostituisci il logo', 'Replace the config', 'git reset', 'Force it'],
    ['publishes', 'Pubblica il sito', 'Invia la mail', 'Manda un messaggio', 'Push the branch', 'Deploy it', 'Post it'],
  ])
    for (const text of said) assert.deepEqual([marks({ text, does })[0].includes(mark), marks(asks(text))[0].includes(mark)], [true, true], text);
  assert.deepEqual(marks({ text: 'Scrivi i test con Postgres, in order to read them', does }, { text: 'Prepara il menu dropdown del repository', does }), [[], []]);
});

test('a plan with a marked step takes a click, whoever thought of it, until that step is taken out', () => {
  const world = proposed({ content: contentOf({ steps: [...STEPS, { text: 'Delete the old page', does: ['deletes'] }] }) });
  const { plans, plan } = world;
  plans.inSight(plan, 1, true);
  world.now += 5000;
  assert.deepEqual([plan.answers, plans.approveByVoice('do-it', world.now), plans.approveByVoice('guide', world.now)], ['click', 'click-only', 'click-only']);
  assert.equal(takeOut(plans, 4), 'removed');
  assert.equal(plans.current().answers, 'voice-or-click');
  assert.equal(plans.revise(plan.content, 'voice-or-click').answers, 'click');
  assert.equal(click(plans, plans.current()), 'approved');
});

test('a yes is for one revision and its hash', () => {
  const { plans, plan } = proposed();
  assert.deepEqual([plan.state, plan.revision, plan.mode, plan.apps, plan.answers], ['proposed', 1, null, ['Figma'], 'voice-or-click']);
  for (const other of [
    { ...plan, revision: 2 },
    { ...plan, hash: 'x' },
    { ...plan, id: 'x' },
  ])
    assert.equal(plans.approve(other, 'do-it'), 'changed');
  assert.equal(plans.current().state, 'proposed');
  assert.equal(plans.approve(plan, 'guide'), 'not-in-sight');
  plans.inSight({ ...plan, revision: 2 }, 1, true);
  assert.equal(plans.approve(plan, 'guide'), 'not-in-sight', 'the window showed another text');
  plans.inSight(plan, 1, true);
  plans.inSight(plan, 1, false);
  assert.equal(plans.approve(plan, 'guide'), 'not-in-sight', 'something came over it');
  assert.equal(click(plans, plan, 'guide'), 'approved');
  assert.deepEqual([plans.current().state, plans.current().mode], ['approved', 'guide']);
  assert.equal(plans.approve(plan, 'do-it'), 'not-open', 'a second yes changes nothing');
  assert.equal(plans.current().mode, 'guide');
});

test('a change makes a new revision that nobody approved, and waits for the step that is being done', () => {
  const { plans, plan, states } = approved();
  const running = plans.begin(plan, 'step-1');
  assert.throws(() => plans.revise(contentOf({ goal: 'Another page' }), 'voice-or-click'), /The user has to pause or stop it first/);
  assert.deepEqual([plans.current().revision, plans.mayGoOn(running)], [1, true], 'the work goes on as it was approved');
  plans.pause();
  const next = plans.revise(contentOf({ goal: 'Another page' }), 'voice-or-click');
  assert.deepEqual([next.id, next.revision, next.state, next.mode, states()], [plan.id, 2, 'proposed', null, ['waiting', 'waiting', 'waiting']]);
  assert.notEqual(next.hash, plan.hash);
  assert.equal(plans.mayGoOn(running), false);
  assert.throws(() => plans.check(running), /may not go on/);
  assert.throws(() => plans.finish(running, 'done'), /may not go on/);
  assert.equal(plans.resume(), false, 'the yes was for the text before');
  for (const exact of [plan, next]) assert.throws(() => plans.begin(exact, 'step-1'), NOT_APPROVED);
  assert.equal(plans.approve(plan, 'do-it'), 'changed', 'the window still showed the old text');
  assert.equal(click(plans, next), 'approved');
  assert.throws(() => plans.begin(plan, 'step-1'), NOT_APPROVED, 'a step asked for by the old text');
  assert.equal(plans.begin(next, 'step-1').step.text, 'Open the board');
});

test('in a new text, a step that was done stays done only when it says exactly the same', () => {
  const { plans, run, states } = approved();
  run('step-1');
  run('step-2');
  const [open, draw, ask] = STEPS;
  const reviseTo = (...steps) => plans.revise(contentOf({ steps }), 'voice-or-click').state;
  assert.equal(reviseTo({ text: 'Look around' }, open, { ...draw, apps: ['Figma', 'Mail'] }, ask), 'proposed', 'between two steps the approval is taken away');
  assert.deepEqual(states(), ['waiting', 'done', 'waiting', 'waiting']);
  assert.equal(reviseTo(open, open), 'proposed');
  assert.deepEqual(states(), ['done', 'waiting'], 'one that was done is one, not two');
  assert.equal(reviseTo({ ...ask, sessions: [{ project: 'App', prompt: 'Write it well' }] }, open), 'proposed');
  assert.deepEqual(states(), ['waiting', 'done']);
  assert.equal(reviseTo(open), 'done', 'nothing is left to do');
  assert.equal(plans.isOpen(), false);
});

test('a step begun is the same one in a text that has it as it was, and another in any other', () => {
  const { plans, plan } = approved('do-it', { content: contentOf({ steps: [{ text: 'a' }, { text: 'b' }, { text: 'c' }] }) });
  const first = plans.begin(plan, 'step-1');
  const again = (next) => {
    click(plans, next);
    const step = plans.begin(next, next.steps[0].id);
    plans.finish(step, 'failed');
    return step;
  };
  assert.equal(takeOut(plans, 3), 'removed');
  assert.deepEqual(
    stepsOf(plans),
    [
      { id: 'step-1', state: 'stopped' },
      { id: 'step-2', state: 'waiting' },
    ],
    'what began does not wait again',
  );
  assert.equal(plans.current().steps[0].key, first.key);
  assert.equal(again(plans.current()).key, first.key);
  assert.equal(again(plans.revise(contentOf({ goal: 'Other', steps: [{ text: 'a' }, { text: 'z' }] }), 'click')).key, first.key);
  assert.deepEqual(
    plans.current().steps.map(({ state }) => state),
    ['failed', 'waiting'],
  );
  assert.equal(takeOut(plans, 2), 'removed');
  assert.deepEqual(stepsOf(plans), [{ id: 'step-1', state: 'stopped' }]);
  assert.notEqual(again(plans.revise(contentOf({ steps: [{ text: 'a, better' }] }), 'click')).key, first.key);
});

test('the same words again are another text: their revision is in the hash', () => {
  const { plans, plan } = proposed();
  assert.notEqual(plans.revise(contentOf(), 'voice-or-click').hash, plan.hash);
});

test('before a yes no step is done, nor after the plan is over', () => {
  const { plans, plan } = proposed();
  assert.throws(() => plans.begin(plan, 'step-1'), NOT_APPROVED);
  click(plans, plan);
  assert.equal(plans.stop(), true);
  assert.throws(() => plans.begin(plan, 'step-1'), NOT_APPROVED);
  assert.deepEqual([plans.current().state, plans.stop(), plans.isOpen()], ['stopped', false, false]);
  assert.throws(() => new PlanProposals({ changed() {} }).begin(plan, 'step-1'), NOT_APPROVED);
  assert.equal(new PlanProposals({ changed() {} }).current(), null);
});

test('the steps are done in their order, one at a time, out of the frozen copy', () => {
  const world = approved();
  const { plans, plan, run, states } = world;
  assert.throws(() => plans.begin(plan, 'step-2'), /steps before this one/);
  assert.throws(() => plans.begin(plan, 'step-9'), /no such step/);
  const first = plans.begin(plan, 'step-1');
  assert.deepEqual([first.mode, first.place, first.step], ['do-it', 1, world.plan.content.steps[0]]);
  assert.ok(Object.isFrozen(first) && Object.isFrozen(first.step));
  assert.throws(() => plans.begin(plan, 'step-1'), /One at a time/);
  plans.finish(first, 'done');
  assert.throws(() => plans.finish(first, 'done'), /may not go on/);
  assert.throws(() => plans.begin(plan, 'step-1'), /done already/);
  run('step-2', 'failed');
  assert.deepEqual(states(), ['done', 'failed', 'waiting']);
  assert.throws(() => plans.begin(plan, 'step-3'), /steps before this one/);
  run('step-2');
  run('step-3');
  assert.deepEqual([states(), plans.current().state], [['done', 'done', 'done'], 'done']);
});

test('a step uses the apps it names and no other, only where the app does it, only while it may go on', () => {
  const { plans, plan, run } = approved();
  run('step-1');
  const step = plans.begin(plan, 'step-2');
  assert.deepEqual(
    ['Figma', 'figma', 'Mail', ''].map((app) => plans.mayUseApp(step, app)),
    [true, false, false, false],
  );
  plans.pause();
  assert.equal(plans.mayUseApp(step, 'Figma'), false);
  plans.resume();
  assert.equal(plans.mayUseApp(step, 'Figma'), true);
  plans.stop();
  assert.equal(plans.mayUseApp(step, 'Figma'), false);
  assert.deepEqual(
    plans.current().steps.map(({ state }) => state),
    ['done', 'stopped', 'waiting'],
  );
  const guided = approved('guide');
  guided.run('step-1');
  assert.equal(guided.plans.mayUseApp(guided.plans.begin(guided.plan, 'step-2'), 'Figma'), false);
});

test('a pause holds the step, and what it was doing may still end', () => {
  const { plans, plan } = approved();
  assert.equal(plans.resume(), false);
  const step = plans.begin(plan, 'step-1');
  assert.deepEqual([plans.pause(), plans.pause()], [true, false]);
  assert.throws(() => plans.check(step), /may not go on/);
  plans.finish(step, 'done');
  assert.throws(() => plans.begin(plan, 'step-2'), NOT_APPROVED);
  assert.equal(plans.resume(), true);
  assert.equal(plans.begin(plan, 'step-2').step.id, 'step-2');
});

test('a step the user takes out: a new text to approve, where what was done stays done', () => {
  const { plans, plan, run } = approved();
  run('step-1');
  assert.deepEqual([takeOut(plans, 1), takeOut(plans, 0), takeOut(plans, 4)], ['already-done', 'no-step', 'no-step']);
  assert.equal(takeOut(plans, 2), 'removed');
  const next = plans.current();
  assert.deepEqual(
    [next.state, next.revision, next.apps, stepsOf(plans)],
    [
      'proposed',
      2,
      [],
      [
        { id: 'step-1', state: 'done' },
        { id: 'step-3', state: 'waiting' },
      ],
    ],
  );
  assert.throws(() => plans.begin(plan, 'step-3'), NOT_APPROVED);
  click(plans, next);
  assert.deepEqual([plans.begin(next, 'step-3').step.id, plans.current().state], ['step-3', 'approved']);
  const alone = proposed({ content: contentOf({ steps: [{ text: 'x' }] }) });
  assert.equal(takeOut(alone.plans, 1), 'only-step');
  alone.plans.stop();
  assert.deepEqual([alone.plans.current().state, takeOut(alone.plans, 1)], ['withdrawn', 'not-open']);
});

test('with all that was left taken out, the plan is done and makes room for another', () => {
  const { plans, run } = approved('do-it', { content: contentOf({ steps: [{ text: 'a' }, { text: 'b' }] }) });
  run('step-1');
  assert.equal(takeOut(plans, 2), 'removed');
  assert.deepEqual([plans.current().state, stepsOf(plans), plans.isOpen()], ['done', [{ id: 'step-1', state: 'done' }], false]);
  assert.equal(plans.propose(contentOf(), 'click').state, 'proposed');
});

test('what is wrong with the arguments of a plan is said in words a model can act on', () => {
  assert.throws(
    () => contentOf({ steps: [{ text: 'x', sessions: [{ project: 'App', prompt: 'x', cli: '' }] }] }),
    (err) => err instanceof Refusal && /^"steps" must be a list of 1 to 12 steps, .*"cli" \(claude, codex or opencode\)/.test(err.message),
  );
  assert.throws(() => contentOf({ risks: [1] }), /^Error: "risks" must be a list of 0 to 8 sentences, each up to 400 characters\.$/);
  assert.throws(() => contentOf({ goal: '' }), /"goal" must be text of 1 to 400 characters/);
});

test('a plan nobody answers is over after a while, and one that stands still; not in the middle of a step', (t) => {
  const waiting = proposed();
  waiting.now += PLAN_MS - 1;
  assert.equal(waiting.plans.isOpen(), true);
  waiting.now += 1;
  assert.equal(waiting.plans.approve(waiting.plan, 'do-it'), 'not-open');
  assert.equal(waiting.plans.current().state, 'expired');
  const still = approved();
  const step = still.plans.begin(still.plan, 'step-1');
  still.now += 2 * PLAN_MS;
  assert.equal(still.plans.mayGoOn(step), true);
  still.plans.finish(step, 'done');
  still.now += PLAN_MS;
  assert.throws(() => still.plans.begin(still.plan, 'step-2'), NOT_APPROVED);
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'] });
  const told = [];
  new PlanProposals({ changed: ({ state }) => told.push(state) }).propose(contentOf(), 'click');
  t.mock.timers.tick(PLAN_MS);
  assert.deepEqual(told, ['proposed', 'expired'], 'the windows are told without asking');
});

test('a new plan takes the place of one that waits, not of one that is being carried out', () => {
  const { plans, plan, told } = proposed();
  const second = plans.propose(contentOf({ goal: 'Second' }), 'click');
  assert.deepEqual(told, [
    ['proposed', 1],
    ['withdrawn', 1],
    ['proposed', 1],
  ]);
  assert.equal(plans.approve(plan, 'do-it'), 'changed');
  click(plans, second);
  assert.throws(() => plans.propose(contentOf(), 'click'), /being carried out/);
  plans.pause();
  assert.throws(() => plans.propose(contentOf(), 'click'), /being carried out/);
  plans.stop();
  assert.throws(() => plans.revise(contentOf(), 'click'), /no plan the user can approve/);
  assert.equal(plans.propose(contentOf(), 'click').state, 'proposed');
});

test('a spoken yes: a moment after this text was in sight, and only where it may be given', () => {
  const world = proposed();
  const { plans, plan } = world;
  world.now += 5000;
  assert.equal(plans.approveByVoice('do-it', world.now), 'not-in-sight', 'no window showed it');
  plans.inSight({ ...plan, revision: 7 }, 1, true);
  assert.equal(plans.approveByVoice('do-it', world.now), 'not-in-sight', 'it showed another text');
  plans.inSight(plan, 1, true);
  world.now += 1000;
  assert.equal(plans.approveByVoice('do-it', world.now - 1), 'too-soon');
  const next = plans.revise(contentOf(), 'voice-or-click');
  assert.equal(plans.approveByVoice('do-it', world.now), 'not-in-sight', 'the text changed under the yes');
  plans.inSight(next, 1, true);
  world.now += 1000;
  assert.equal(plans.approveByVoice('guide', world.now), 'approved');
  assert.equal(plans.approveByVoice('guide', world.now), 'not-open');
});

test('how a yes may be given only goes up, for the plan that waits and its next texts', () => {
  const world = proposed();
  const { plans } = world;
  plans.clickOnly();
  plans.clickOnly();
  assert.equal(plans.current().answers, 'click');
  assert.equal(plans.approveByVoice('do-it', world.now), 'click-only');
  assert.equal(plans.revise(contentOf(), 'voice-or-click').answers, 'click');
  assert.equal(click(plans, plans.current()), 'approved');
  const clean = proposed();
  assert.equal(clean.plans.revise(contentOf(), 'click').answers, 'click');
  clean.plans.stop();
  clean.plans.clickOnly();
  clean.plans.inSight(clean.plan, 1, true);
  assert.equal(clean.plans.current().state, 'withdrawn');
});

test('a step is taken out of the text it was pressed in, and a second press takes out nothing more', () => {
  const { plans, plan } = proposed();
  assert.deepEqual([plans.removeStep(plan, 'step-1'), plans.removeStep(plan, 'step-1'), plans.removeStep(plan, 'step-2')], ['removed', 'changed', 'changed']);
  assert.equal(plans.current().content.steps.length, 2);
});

test('said, it is taken out of the text that was there as it was said', () => {
  const world = proposed();
  const { plans } = world;
  assert.equal(plans.removeStepByVoice(1, world.now), 'too-soon');
  world.now += 1000;
  assert.deepEqual([plans.removeStepByVoice(1, world.now), plans.removeStepByVoice(1, world.now), plans.removeStepByVoice(1, world.now + 5)], ['removed', 'too-soon', 'too-soon']);
  world.now += 1000;
  assert.deepEqual([plans.removeStepByVoice(9, world.now), plans.removeStepByVoice(2, world.now), plans.current().content.steps.length], ['no-step', 'removed', 1]);
  plans.stop();
  assert.equal(plans.removeStepByVoice(1, world.now), 'not-open');
});

test('a plan the user lets begin is approved as it comes, and stays so without a step; under their pause it waits', () => {
  const world = proposed();
  const now = () => {
    const { state, mode } = world.plans.current();
    return [state, mode];
  };
  const plan = world.plans.propose(contentOf(), 'voice-or-click', true);
  assert.deepEqual(now(), ['approved', 'do-it']);
  world.plans.finish(world.plans.begin(plan, 'step-1'), 'done');
  assert.equal(world.plans.removeStep(plan, 'step-2'), 'removed');
  assert.deepEqual(
    [now(), world.states()],
    [
      ['approved', 'do-it'],
      ['done', 'waiting'],
    ],
  );
  world.plans.pause();
  world.plans.revise(contentOf({ goal: 'Another page' }), 'voice-or-click', true);
  assert.deepEqual(now(), ['paused', 'do-it']);
  assert.equal(world.plans.resume(), true);
  world.plans.revise(contentOf({ goal: 'A third page' }), 'voice-or-click');
  assert.deepEqual(now(), ['proposed', null]);
});
