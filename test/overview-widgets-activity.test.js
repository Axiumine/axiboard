// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets of the activity (shared/src/overview/widgets/{activity,activity-costs,activity-words}.ts): what the
// sessions did in 30 days, what it cost, what stands out, and the reviews of the harness.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { REVIEW_QUESTION } = require('../shared/src/activity-text');
const { ago, itemOf, planOf, ready, rowsOf, viewIn, wrongStates } = require('../testing/overview-rig');

const ACTIVITY = { op: 'open-tab', tab: 'activity' };
const TURN_ON = { label: 'Turn on', action: { op: 'turn-on', what: 'activity' } };
const part = (cli, usd, billing, unpriced = []) => ({ cli, usd, billing, unpriced });
const weekOf = (week, ...parts) => ({ week, parts });
const costsOf = (rest = {}) => ({ weeks: [weekOf('2026-12-14'), weekOf('2026-12-21')], models: [], sessions: [], total: 0, ...rest });
const activityOf = (rest = {}) => ({
  progress: null,
  totals: { sessions: 0, actions: 0, errors: 0, agents: 0 },
  tools: [],
  commands: [],
  signals: [],
  reviews: [],
  costs: costsOf(),
  ...rest,
});
const inActivity = (id, rest, answers) => viewIn(id, { activity: activityOf(rest) }, answers);
const signal = (kind, subject, rest = {}) => ({ kind, subject, count: 4, sessions: 2, errors: 1, ...rest });
const review = (rest = {}) => ({ id: 'r', sessionId: 's1', at: ago(0), sessions: 12, todos: [], ...rest });
const reading = { progress: { done: 40, total: 1200 } };
const paidWeek = costsOf({ weeks: [weekOf('2026-12-14'), weekOf('2026-12-21', part('claude', 3, 'api'))] });

test('all of them say when they are being read, off or failed', () => {
  const activity = activityOf({
    totals: { sessions: 1, actions: 2, errors: 0, agents: 0 },
    tools: [{ tool: 'Bash', count: 1, errors: 0 }],
    commands: [{ target: 'ls', count: 2, errors: 0, sessions: 1 }],
    signals: [signal('retried', 'Bash')],
    reviews: [review()],
    costs: { ...paidWeek, models: [{ model: 'm', ...part('claude', 1, 'api') }], sessions: [{ sessionId: 'a', title: 'A', ...part('claude', 1, 'api') }], total: 1 },
  });
  for (const id of ['totals', 'costweek', 'costmodel', 'costly', 'signals', 'tools', 'commands']) assert.deepEqual(wrongStates(id, { activity }), []);
  assert.deepEqual(wrongStates('reviews', { activity, plan: planOf([]) }, ['activity']), []);
});

test('with nothing to show each says so, and that there may be more while the past is being read', () => {
  for (const [id, text] of [
    ['totals', 'No activity yet'],
    ['costweek', 'No costs yet'],
    ['costmodel', 'No costs yet'],
    ['costly', 'No costs yet'],
    ['signals', 'Nothing stands out'],
    ['tools', 'No activity yet'],
    ['commands', 'No commands yet'],
  ]) {
    assert.deepEqual(inActivity(id), { state: 'empty', text });
    assert.deepEqual(inActivity(id, reading), { state: 'empty', text: `${text} · Still reading: 40 of 1,200` });
  }
  assert.deepEqual(inActivity('reviews'), {
    state: 'empty',
    text: 'No review yet',
    act: { label: 'Review now', action: { op: 'review-activity' }, confirm: `${REVIEW_QUESTION.title}\n${REVIEW_QUESTION.message}` },
  });
});

test('a part of the activity that the project keeps off says which one, and how to turn it on', () => {
  for (const id of ['costweek', 'costmodel', 'costly']) assert.deepEqual(inActivity(id, { costs: null }), { state: 'off', text: 'Tokens and cost are off for this project', act: TURN_ON });
  assert.deepEqual(inActivity('signals', { signals: null }), { state: 'off', text: 'The review of the harness is off for this project', act: TURN_ON });
  assert.deepEqual(inActivity('reviews', { reviews: null }), { state: 'off', text: 'The review of the harness is off for this project', act: TURN_ON });
});

test('the sessions, the actions, the errors and the subagents of 30 days are counted', () => {
  const totalsOf = (totals, rest) => inActivity('totals', { totals, ...rest });
  const view = totalsOf({ sessions: 1, actions: 12_400, errors: 0, agents: 2 });
  assert.deepEqual(view, {
    state: 'ready',
    count: 'last 30 days',
    body: {
      kind: 'figures',
      figures: [
        { key: 'sessions', value: '1', label: 'session', open: ACTIVITY },
        { key: 'actions', value: '12,400', label: 'actions', open: ACTIVITY },
        { key: 'errors', value: '0', label: 'errors', open: ACTIVITY },
        { key: 'agents', value: '2', label: 'subagents', open: ACTIVITY },
      ],
    },
  });
  const early = totalsOf({ sessions: 1, actions: 2, errors: 1, agents: 1 }, reading);
  assert.deepEqual([early.count, early.note], ['last 30 days · still reading', 'Still reading: 40 of 1,200']);
  assert.deepEqual(
    early.body.figures.map(({ label, tone }) => [label, tone]),
    [
      ['session', undefined],
      ['actions', undefined],
      ['error', 'bad'],
      ['subagent', undefined],
    ],
  );
});

test('what stands out says what was seen, and opens where it was seen', () => {
  const kinds = [
    ['repeated-command', 'npm test', 'tool'],
    ['throwaway-script', 'python3', 'tool'],
    ['large-output', 'Bash', 'note'],
    ['retried', 'Edit', 'cross'],
    ['failing-tool', 'Bash', 'cross'],
    ['reread-file', 'cart.ts', 'file'],
  ];
  const view = inActivity('signals', { signals: kinds.map(([kind, subject]) => signal(kind, subject)) });
  assert.deepEqual(
    rowsOf(view).map(({ key, icon, tone, lines, open }) => [key, icon, tone, lines, open]),
    kinds.map(([kind, subject, icon]) => [`${kind}:${subject}`, icon, 'warn', 2, { op: 'open-signal', kind, subject }]),
  );
  assert.deepEqual([rowsOf(view)[4].text, rowsOf(view)[4].detail], ['Bash', 'fails 25% of the time: 1 of 4 calls in 2 sessions']);
  assert.deepEqual([view.count, view.total, view.note], ['6 · 30 days', 6, undefined]);
});

test('the tools and the commands stand by how often they are used, with how many failed', () => {
  assert.deepEqual(
    inActivity('tools', {
      tools: [
        { tool: 'Bash', count: 1000, errors: 2 },
        { tool: 'mcp__docs__search', count: 1, errors: 0 },
      ],
      ...reading,
    }),
    {
      state: 'ready',
      count: '30 days',
      note: 'Still reading: 40 of 1,200',
      body: {
        kind: 'bars',
        as: 'list',
        bars: [
          { key: 'Bash', label: 'Bash', share: 1, text: '1,000 · 2 errors', title: 'Bash: 1,000 calls · 2 errors', open: ACTIVITY },
          { key: 'mcp__docs__search', label: 'docs: search', share: 0.001, text: '1', title: 'docs: search: 1 call', open: ACTIVITY },
        ],
      },
    },
  );
  const commands = [
    { target: 'cd /work/shop && npm test', count: 4, errors: 1, sessions: 2 },
    { target: 'git status', count: 2, errors: 0, sessions: 1 },
  ];
  assert.deepEqual(inActivity('commands', { commands }).body.bars, [
    { key: 'cd /work/shop && npm test', label: 'npm test', share: 1, text: '4', title: 'cd /work/shop && npm test: 4 times in 2 sessions, 1 failed', open: ACTIVITY },
    { key: 'git status', label: 'git status', share: 0.5, text: '2', title: 'git status: 2 times in 1 session', open: ACTIVITY },
  ]);
});

test('the last review shows its todos to tick, as the plan has them now, and opens under its name', () => {
  const todos = [
    { id: 'a', text: 'Keep the script', done: false },
    { id: 'b', text: 'Cut the output', done: false },
    { id: 'c', text: 'Gone', done: true },
  ];
  const reviews = [review({ todos }), review({ sessionId: 'older' })];
  const tick = (id, text, done) => ({ key: id, icon: 'todo', text, check: { done, action: { op: 'set-plan-item', id, done: !done } } });
  const open = { key: 'review', icon: 'session', text: 'Open the review', open: { op: 'open-session', id: 's1', title: 'Review of Dec 23' } };
  const view = inActivity('reviews', { reviews }, { plan: ready(planOf([], [itemOf('a', { done: true }), itemOf('b')])) });
  assert.deepEqual(rowsOf(view), [tick('a', 'Keep the script', true), tick('b', 'Cut the output', false), tick('c', 'Gone', true), open]);
  assert.equal(view.count, 'Dec 23 · 12 sessions');
  assert.deepEqual(rowsOf(inActivity('reviews', { reviews }))[0], tick('a', 'Keep the script', false), 'without the plan, as the review has them');
  assert.deepEqual(rowsOf(inActivity('reviews', { reviews: [review()] })), [{ ...open, state: 'no todo proposed' }]);
});

test('what was paid and what is an estimate are two columns on one scale, and never added together', () => {
  const weeks = [weekOf('2026-11-30', part('claude', 30, 'plan')), weekOf('2026-12-07'), weekOf('2026-12-14', part('codex', 15.4, 'api', ['new-model'])), weekOf('2026-12-21', part('claude', 6, 'plan'), part('codex', 3, 'api'))];
  const view = inActivity('costweek', { costs: costsOf({ weeks }) });
  const { bars, ...body } = view.body;
  assert.deepEqual([body, view.count], [{ kind: 'bars', as: 'columns', series: ['Paid', 'Estimated'] }, '4 weeks']);
  assert.deepEqual(
    bars.map(({ label, share, text, second }) => [label, share, text, second]),
    [
      ['30', 0, '$0', { share: 1, text: '($30)' }],
      ['Dec 7', 0, '$0', { share: 0, text: '$0' }],
      ['14', 15.4 / 30, '$15+', { share: 0, text: '$0' }],
      ['21', 0.1, '$3.00', { share: 0.2, text: '($6.00)' }],
    ],
  );
  assert.match(bars[3].title, /^This week: \$3\.00 paid, \(\$6\.00\) estimated\. Codex: /);
  assert.equal(bars[1].title, 'Week of Dec 7: no costs');
  assert.match(bars[2].title, /^Week of Dec 14: \$15\.40\+ paid\. .*1 model without a price: new-model/);
});

test('weeks of one kind have one column, and the kind is said beside the title', () => {
  const view = inActivity('costweek', { costs: paidWeek });
  assert.deepEqual([view.count, view.body.series, view.body.bars[1].second, view.body.bars[1].open], ['paid · 2 weeks', undefined, undefined, ACTIVITY]);
  const estimated = inActivity('costweek', { costs: costsOf({ weeks: [weekOf('2026-12-14', part('codex', 0, 'plan', ['new-model'])), weekOf('2026-12-21')] }), ...reading });
  assert.deepEqual(
    [estimated.count, estimated.note, estimated.body.bars.map(({ share, text }) => [share, text])],
    [
      'estimated · 2 weeks',
      'Still reading: 40 of 1,200',
      [
        [0, '–'],
        [0, '$0'],
      ],
    ],
  );
});

test('a model says what it cost and how it is paid, and which CLI used it where two did', () => {
  const models = [
    { model: 'claude-big-5', ...part('claude', 8, 'plan') },
    { model: 'gpt-x', ...part('codex', 4, 'api') },
    { model: 'gpt-x', ...part('opencode', 2, 'own') },
  ];
  const view = inActivity('costmodel', { costs: costsOf({ models }) });
  assert.deepEqual(
    view.body.bars.map(({ key, label, share, text }) => [key, label, share, text]),
    [
      ['claude:claude-big-5', 'big-5', 1, '($8.00) estimated'],
      ['codex:gpt-x', 'Codex · gpt-x', 0.5, '$4.00'],
      ['opencode:gpt-x', 'OpenCode · gpt-x', 0.25, '$2.00'],
    ],
  );
  assert.match(view.body.bars[0].title, /^claude-big-5: \(\$8\.00\) estimated\. Claude Code: /);
  assert.equal(view.count, '30 days');
  const free = inActivity('costmodel', { costs: costsOf({ models: [{ model: 'new-model', ...part('codex', 0, 'api', ['new-model']) }] }) });
  assert.deepEqual([free.body.bars[0].share, free.body.bars[0].text], [0, '– · no price']);
});

test('the sessions that cost the most say how each is paid, and one put in the archive still opens', () => {
  const sessions = [{ sessionId: 'a', title: 'Fix the cart', ...part('claude', 8, 'plan', ['new-model']) }];
  const view = inActivity('costly', { costs: costsOf({ sessions, total: 41 }) });
  assert.deepEqual(rowsOf(view), [
    {
      key: 'a',
      icon: 'session',
      text: 'Fix the cart',
      state: '($8.00+) estimated, at least',
      detail: 'Claude Code: an estimate, as a plan pays for it now · 1 model without a price: new-model',
      open: { op: 'open-session', id: 'a', title: 'Fix the cart' },
    },
  ]);
  assert.deepEqual([view.count, view.total], ['30 days', 41]);
});
