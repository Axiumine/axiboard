// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A question nobody answers in time (engine-questions.ts), the answer that comes late (engine-replies.ts), and what people decided before
// (decisions.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createRig } = require('../testing/factory-engine-rig');

const HOUR = 60 * 60_000;
const ASKS = {
  questions: ['Which colour?', 'Which size?'],
  assumed: [
    { answer: 'Blue', reversible: true },
    { answer: 'Small', reversible: true },
  ],
};

/** A rig whose intake asks once (again and again with `times`), then accepts. */
function asking(rules, output = {}, times = 1) {
  const h = createRig();
  h.enable({ rules });
  const { intake } = h.deps.stages.impl;
  let left = times;
  h.deps.stages.impl.intake = async (job, opts) => {
    if (left === 0) return intake(job, opts);
    left -= 1;
    return { outcome: { stage: 'intake', decision: 'NEEDS-INFO', question: '1. Which colour?\n2. Which size?' }, output: { decision: 'NEEDS-INFO', risk: 'low', surfaces: [], ...ASKS, ...output }, costUsd: 0 };
  };
  return h;
}

test('a question waits for the hours set, then the job goes on with what it said it would, and the pull request says so', async () => {
  const h = asking({ questionHours: 2 });
  h.job({ item: h.item('issue:5') });
  await h.settle();
  const asked = h.get('001-job');
  assert.equal(asked.question, '1. Which colour?\n2. Which size?\n\nWithout an answer within 2 hours the factory goes on with:\nBlue\nSmall');
  assert.deepEqual(asked.recovery.assume, { text: 'Blue\nSmall', until: new Date(h.clock.t + 2 * HOUR).toISOString() });
  assert.match(h.names('commentIssue')[0][3], /Without an answer within 2 hours/);
  h.clock.t += 2 * HOUR - 1;
  await h.settle();
  assert.equal(h.stage('001-job'), 'needs-info');
  h.clock.t += 1;
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual([job.stage, job.recovery.assume, job.recovery.assumed.text], ['pr-ready', undefined, 'Blue\nSmall']);
  assert.equal(h.deps.files.read(h.P, job.id, 'assumed-1.md'), 'You asked:\n1. Which colour?\n2. Which size?\n\nThe factory goes on with:\nBlue\nSmall\n');
  assert.ok(h.names('createDraftPr').some((call) => JSON.stringify(call).includes('Assumed, because nobody answered the question: Blue')));
  assert.deepEqual(
    h.engine.state(h.P).report.recovered.map(({ why }) => why),
    ['Went on without your answer: Blue Small'],
  );
  assert.equal(h.store.note(h.P, 'decisions'), undefined, 'an assumption is no decision of a person');
  h.cleanup();
});

test('a job that merges alone asks nobody when the choice can be undone, unless the rule gives the question hours', async () => {
  const alone = (rules, output) => {
    const h = asking(rules, output);
    h.enable({ rules, level: 'merge', mergeConsentAt: '2026-12-01T00:00:00.000Z' });
    h.job({ item: h.item('issue:5'), level: 'merge' });
    return h;
  };
  const h = alone({});
  await h.settle();
  const job = h.get('001-job');
  assert.deepEqual([job.recovery.assume, job.recovery.assumed.text], [undefined, 'Blue\nSmall']);
  assert.notEqual(job.stage, 'needs-info');
  assert.ok(!h.names('commentIssue').some((call) => call[3].includes('Which colour?')), 'nothing is asked on the issue');
  assert.ok(!h.notices().some((notice) => notice.startsWith('needs-info')));
  assert.match(h.deps.files.read(h.P, job.id, 'assumed-1.md'), /goes on with:\nBlue\nSmall/);
  h.cleanup();

  const waits = alone({ questionHours: 2 });
  await waits.settle();
  assert.match(waits.get('001-job').question, /within 2 hours/);
  waits.cleanup();

  const final = alone(
    {},
    {
      assumed: [
        { answer: 'Blue', reversible: true },
        { answer: 'Drop the table', reversible: false },
      ],
    },
  );
  await final.settle();
  assert.equal(final.stage('001-job'), 'needs-info', 'what cannot be undone is asked');
  assert.ok(final.notices().some((notice) => notice.startsWith('needs-info')));
  final.cleanup();
});

test('a question waits for ever with the rule off, when an answer is missing or cannot be undone, and the second time', async () => {
  const never = async (rules, output, times) => {
    const h = asking(rules, output, times);
    h.job();
    await h.settle();
    h.clock.t += 500 * HOUR;
    await h.settle();
    const { stage, question, recovery } = h.get('001-job');
    h.cleanup();
    assert.equal(stage, 'needs-info');
    assert.equal(recovery?.assume, undefined);
    assert.ok(!question.includes('goes on with'));
  };
  await never({});
  await never(
    { questionHours: 1 },
    {
      assumed: [
        { answer: 'Blue', reversible: true },
        { answer: 'Drop the table', reversible: false },
      ],
    },
  );
  await never({ questionHours: 1 }, { assumed: [{ answer: 'Blue', reversible: true }] });
  await never(
    { questionHours: 1 },
    {
      assumed: [
        { answer: 'Blue', reversible: true },
        { answer: ' ', reversible: true },
      ],
    },
  );
  await never({ questionHours: 1 }, { questions: [], assumed: [] });
  await never({ questionHours: 1 }, {}, 2);
});

test('an answer in time is the one that counts, and a question that asks again without a proposal drops the old one', async () => {
  const h = asking({ questionHours: 1 }, {}, 2);
  h.job();
  await h.settle();
  assert.match(h.get('001-job').question, /within 1 hour the/);
  const first = h.deps.stages.impl.intake;
  h.deps.stages.impl.intake = async (job, opts) => {
    const answer = await first(job, opts);
    return { ...answer, output: { ...answer.output, assumed: [] } };
  };
  await h.engine.act(h.P, '001-job', { op: 'answer', text: 'Red' });
  await h.settle();
  assert.deepEqual([h.stage('001-job'), h.get('001-job').recovery.assume], ['needs-info', undefined]);
  h.clock.t += 9 * HOUR;
  await h.engine.act(h.P, '001-job', { op: 'answer', text: 'Large' });
  await h.settle();
  assert.deepEqual([h.stage('001-job'), h.deps.files.list(h.P, '001-job').includes('assumed-1.md')], ['pr-ready', false]);
  assert.deepEqual(
    h.store.note(h.P, 'decisions').map(({ question, text }) => [question, text]),
    [
      ['1. Which colour? 2. Which size?', 'Red'],
      ['1. Which colour? 2. Which size?', 'Large'],
    ],
  );
  h.cleanup();
});

test('an answer that comes late on the issue is feedback, once', async () => {
  const h = createRig();
  h.enable();
  const at = new Date(h.clock.t).toISOString();
  h.job({ item: h.item('issue:5'), stage: 'pr-ready', worktree: '/wt/job', branch: 'job/001-job', round: 1, roundLimit: 3, reviewers: {}, pr: { number: 7, url: 'u' }, recovery: { assumed: { text: 'Blue', at } } });
  h.deps.gitOps.worktreeBranch = async () => 'job/001-job';
  h.state.comments = [
    { author: 'maya', body: 'An older one', createdAt: new Date(h.clock.t - HOUR).toISOString() },
    { author: 'maya', body: 'Make it red', createdAt: new Date(h.clock.t + 1000).toISOString() },
  ];
  h.clock.t += 2 * 60_000;
  await h.settle();
  assert.equal(h.deps.files.read(h.P, '001-job', 'feedback-1.md'), 'Make it red\n');
  assert.equal(h.stage('001-job'), 'pr-ready');
  h.clock.t += 5 * 60_000;
  await h.settle();
  assert.equal(h.deps.files.list(h.P, '001-job').filter((name) => name.startsWith('feedback-')).length, 1);
  h.cleanup();
});

test('the intake reads what people decided before, the latest first; that of an issue only what was said on issues', async () => {
  const h = createRig();
  h.enable();
  h.deps.stages.impl.intake = async () => ({ outcome: { stage: 'intake', decision: 'NEEDS-INFO', question: 'Tabs or\nspaces?' }, output: { decision: 'NEEDS-INFO', risk: 'low', surfaces: [] }, costUsd: 0 });
  const readBy = async (key, act) => {
    const { id } = h.job({ item: h.item(key) });
    await h.settle();
    const text = h.deps.files.read(h.P, id, 'decisions.md');
    await h.engine.act(h.P, id, act);
    if (act.op === 'answer') await h.engine.act(h.P, id, { op: 'stop' });
    return text;
  };
  assert.equal(await readBy('issue:1', { op: 'answer', text: 'Spaces' }), null);
  assert.match(await readBy('todo:a', { op: 'reject', reason: 'We drop this' }), /^- 2026-12-18, on "[^"]+"\n {2}Asked: Tabs or spaces\?\n {2}Answered: Spaces\n$/);
  const all = await readBy('todo:b', { op: 'answer', text: 'Tabs' });
  assert.ok(all.indexOf('Rejected: We drop this') < all.indexOf('Answered: Spaces'));
  const open = await readBy('issue:2', { op: 'stop' });
  assert.ok(open.includes('Answered: Spaces') && !open.includes('Rejected') && !open.includes('Tabs\n'));
  h.store.saveNote(h.P, 'decisions', 'damaged');
  assert.equal(await readBy('todo:c', { op: 'stop' }), null);
  h.cleanup();
});

test('a kept decision that lost a part is left out, and the others stay', async () => {
  const h = createRig();
  h.enable();
  const whole = { kind: 'answer', source: 'todo', title: 'whole', question: 'q', text: 'x', at: '2026-12-01T00:00:00.000Z' };
  h.store.saveNote(h.P, 'decisions', [null, 'text', { ...whole, at: 5 }, whole]);
  h.job({ stage: 'needs-info', question: 'q' });
  await h.engine.act(h.P, '001-job', { op: 'answer', text: 'y' });
  assert.deepEqual(
    h.store.note(h.P, 'decisions').map(({ text }) => text),
    ['x', 'y'],
  );
  await h.settle();
  h.cleanup();
});

test('only the latest decisions are kept', async () => {
  const h = createRig();
  h.enable();
  h.store.saveNote(
    h.P,
    'decisions',
    Array.from({ length: 60 }, (_, i) => ({ kind: 'answer', source: 'todo', title: `t${i}`, question: 'q', text: 'x', at: '2026-12-01T00:00:00.000Z' })),
  );
  h.job({ stage: 'needs-info', question: 'q' });
  await h.engine.act(h.P, '001-job', { op: 'answer', text: 'y'.repeat(900) });
  const kept = h.store.note(h.P, 'decisions');
  assert.deepEqual([kept.length, kept[0].title, kept.at(-1).text.length], [60, 't1', 500]);
  await h.settle();
  h.cleanup();
});
