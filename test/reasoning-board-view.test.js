// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A plan as the board shows it, and the words that explain one: drawn only when
// nothing in the drawing does anything.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const { planSaid, resolve, step } = require('../testing/reasoning');

const { boardPlan, waitsOn } = require(srcPaths.file('src/main/reasoning/board-view'));
const { explainMessage, explainSystem, explanationIn } = require(srcPaths.file('src/main/reasoning/explain'));
const { PlanProposals } = require(srcPaths.file('src/main/manage/plan-proposals'));
const { planContent } = require(srcPaths.file('src/main/manage/plan-content'));

const STEPS = [
  step({
    text: 'Due sessioni',
    sessions: [
      { project: 'p1', prompt: 'a' },
      { project: 'p2', prompt: 'b' },
    ],
  }),
  step({ text: 'Il disegno', apps: ['Figma'] }),
  step({ text: 'Guarda', does: ['deletes'] }),
];
const contentOf = (steps) => planContent(planSaid({ steps }), resolve);
const NOW = { isYours: () => false, noteOf: () => '', whyNoScreen: () => 'It is turned off.', whereOf: () => null, startedFor: () => [], stateOf: (id) => `state of ${id}` };

function planIn(mode) {
  const plans = new PlanProposals({ changed() {} });
  const plan = plans.propose(contentOf(STEPS), 'click');
  plans.inSight(plan, 1, true);
  if (mode) plans.approve(plan, mode);
  return plans.current();
}

test('each step with its marks, its apps and its sessions, and those that started with what they do', () => {
  const planned = planIn();
  const shown = boardPlan(planned, null, NOW);
  assert.deepEqual([shown.state, shown.answers, shown.mode, shown.added, shown.gone], ['proposed', 'click', null, [], []]);
  assert.deepEqual(
    shown.steps.map(({ marks, apps, isNew, isYours, note }) => [marks, apps, isNew, isYours, note]),
    [
      [[], [], false, false, ''],
      [[], ['Figma'], false, false, ''],
      [['deletes'], [], false, false, ''],
    ],
  );
  const started = boardPlan(planned, null, { ...NOW, startedFor: (key) => (key === planned.steps[0].key ? [{ sessionId: 's1' }] : []) });
  assert.deepEqual(started.steps[0].sessions, [
    { details: [{ label: 'Project', value: 'p1' }], sessionId: 's1', state: 'state of s1' },
    { details: [{ label: 'Project', value: 'p2' }], sessionId: null, state: null },
  ]);
});

test('what the user has to do is said on the step, unless there is something else to say of it', () => {
  const notes = (plan, now = {}) => boardPlan(plan, null, { ...NOW, isYours: () => true, ...now }).steps.map(({ note }) => note);
  assert.deepEqual(notes(planIn('do-it')), ['', 'It is turned off. Do this one yourself, then press Done.', 'This one is yours. Press Done when it is done.']);
  assert.deepEqual(notes(planIn('guide')), ['', '', '']);
  assert.deepEqual(notes(planIn('do-it'), { noteOf: () => 'It did not start.' }), Array(3).fill('It did not start.'));
});

test('what can be shown on a window is on the step to do now, and on no other', () => {
  const where = { apps: ['Figma'], goesTo: null, whyNot: '', looking: null, note: '' };
  const plan = planIn('guide');
  assert.deepEqual(
    boardPlan(plan, null, { ...NOW, isYours: (_plan, id) => id === 'step-2', whereOf: (id) => ({ ...where, note: id }) }).steps.map((each) => each.where),
    [null, { ...where, note: 'step-2' }, null],
  );
});

test('an explanation is asked for in the language of the plan, of all of it or of one step', () => {
  const content = contentOf(STEPS);
  assert.match(explainMessage({ content, step: null, language: null }), /"sessions":\["a","b"][\s\S]*Explain the whole plan better\.\n\nWrite in the language of the plan\.$/);
  assert.match(explainMessage({ content, step: 2, language: 'it' }), /Explain step 2 better: "Il disegno"\n\nWrite in Italian\.$/);
  assert.match(explainMessage({ content, step: 9, language: 'it' }), /Explain step 9 better: ""/);
  assert.match(explainSystem(true), /plain words/);
  assert.match(explainSystem(false), /OpenUI Lang/);
});

test('a drawing that only shows is drawn; anything else is words', () => {
  const drawn = 'root = Stack([why, risks])\nwhy = TextContent("Scrivi a me@x.it: costa $3, (circa) Button(x)")\nrisks = Table([Col("Rischio", ["Lento"])])';
  assert.deepEqual(explanationIn(drawn), { source: drawn, isUi: true });
  assert.deepEqual(explanationIn(`\`\`\`openui\n${drawn}\n\`\`\`\n`), { source: drawn, isUi: true });
  for (const acts of [
    'root = Stack([b])\nb = Buttons([Button("Go", @ToAssistant("yes"))])',
    'root = Stack([b])\nb = Buttons([Button("Go")])',
    'root = Stack([b])\nb = Button ("Go", @OpenUrl("https://x.it"))',
    'root = Stack([i])\ni = Image("https://x.it/pixel.png", "x")',
    'root = Stack([t])\nt = TextContent($secret)',
    'root = Stack([m])\nm = MarkDownRenderer("[x](https://x.it)")',
    'root = Nothing(',
    'Sono parole.',
  ])
    assert.equal(explanationIn(acts).isUi, false, acts);
  assert.equal(explanationIn('x'.repeat(30_000)).source.length, 20_000);
});

test("an app that Axiboard never uses is said before the yes, with why, and after it the step is the user's", () => {
  const plans = new PlanProposals({ changed() {} });
  const view = () => boardPlan(plans.current(), null, { isYours: () => true, noteOf: () => '', whyNoScreen: () => '', whereOf: () => null, startedFor: () => [], stateOf: () => 'idle' }).steps[0];
  plans.propose(planContent({ goal: 'x', steps: [step({ text: 'Apri le password', apps: ['1Password', 'Figma'] })] }, resolve), 'voice-or-click');
  assert.deepEqual([view().never, view().note], [[{ app: '1Password', why: 'It keeps passwords.' }], '']);
  plans.inSight(plans.current(), 1, true);
  plans.approve(plans.current(), 'do-it');
  assert.equal(view().note, 'Axiboard never uses this app. Do this one yourself, then press Done.');
  plans.stop();
});

test('what there is for the user on the board has a name, that changes with it', () => {
  const on = (plan, more = {}) => waitsOn({ thinking: null, problem: null, plan, ...more });
  const plan = (state, ...steps) => ({ id: 'p', revision: 2, state, steps });
  assert.deepEqual([waitsOn(null), on(null), on(null, { thinking: { since: 5 } }), on(null, { problem: 'No.' })], [null, null, 'thinking since 5', 'problem: No.']);
  assert.deepEqual(
    ['proposed', 'expired', 'done', 'stopped', 'paused'].map((state) => on(plan(state))),
    ['p 2 proposed', 'p 2 expired', 'p 2 done', null, null],
  );
  const at = (state, isYours) => ({ id: 's1', state, isYours });
  assert.deepEqual(
    [at('running', false), at('waiting', true), at('failed', false)].map((each) => on(plan('approved', each))),
    [null, 'p s1 waiting', 'p s1 failed'],
  );
});
