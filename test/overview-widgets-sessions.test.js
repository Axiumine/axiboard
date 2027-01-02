// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets of the open sessions (shared/src/overview/widgets/{live-sessions,sessions}.ts and what-waits.ts): which work
// and on what, which are quiet, how full their context is, what comes next for each, and what they ask.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { askersOf, isOfApp, openAsking } = require('../shared/src/overview/what-waits');
const { DAY, failed, HOUR, MINUTE, NOW, openSession, rowsOf, viewIn, wrongStates } = require('../testing/overview-rig');

const sessionsOf = (...sessions) => ({ sessions });
const openIt = (id) => ({ op: 'open-session', id });
const busy = (id, rest = {}, live = {}) => openSession(id, { busy: true, ...live }, rest);
const quietFor = (ms, command) => ({ quiet: { workingSince: NOW - 2 * HOUR, since: NOW - ms, ...(command && { command }) } });
const sign = (sessionId, doing, cliTitle = null) => ({ sessionId, doing, cliTitle });
const retry = (...sources) => ({ label: 'Retry', action: { op: 'read-again', sources } });
const waits = (sessionId, rest = {}) => ({ sessionId, session: `Session ${sessionId}`, kind: 'attention', ...rest });
const asks = (rest = {}) => ({
  id: 'c1',
  sessionId: 'a',
  from: 'A',
  tool: 'run_task',
  title: 'Run a task',
  details: [{ label: 'Task', value: 'build' }],
  askedAt: NOW,
  expiresAt: NOW + HOUR,
  ...rest,
});

test('all of them say when they are being read, off or failed', () => {
  const sessions = sessionsOf(busy('a', {}, { ...quietFor(HOUR), context: { tokens: 1000, window: 2000 } }));
  assert.deepEqual(wrongStates('working', { sessions, signs: { signs: [] } }, ['sessions']), []);
  assert.deepEqual(wrongStates('quiet', { sessions, signs: { signs: [] } }, ['sessions']), []);
  assert.deepEqual(wrongStates('context', { sessions }), []);
  assert.deepEqual(wrongStates('waiting', { waiting: { items: [waits('a')] } }), []);
  assert.deepEqual(wrongStates('nextstep', { sessions, waiting: { items: [] }, sessionPulls: { bySession: {} }, later: { sessions: [] } }, ['sessions', 'waiting']), []);
});

test('with nothing to show each says so', () => {
  const idle = sessionsOf(openSession('i'));
  for (const [id, values, text] of [
    ['working', { sessions: idle }, 'Nothing is running'],
    ['quiet', { sessions: sessionsOf(busy('a'), openSession('b', quietFor(HOUR))) }, 'No quiet sessions'],
    ['context', { sessions: sessionsOf(openSession('t', {}, { session: { sessionId: 't', type: 'terminal' } }), openSession('e', { exited: true })) }, 'No open sessions'],
    ['context', { sessions: idle }, 'No open session says how full its context is yet'],
    ['waiting', { waiting: { items: [] } }, 'No open questions'],
  ])
    assert.deepEqual(viewIn(id, values), { state: 'empty', text });
});

test('a session at work says since when, and what it is doing', () => {
  const rowIn = (one, signs = []) => rowsOf(viewIn('working', { sessions: sessionsOf(one), signs: { signs } }))[0];
  const row = { key: 'a', icon: 'session', text: 'Session a', tone: 'busy', open: openIt('a') };
  const command = (since, ofSubagent = false) => ({ kind: 'command', text: 'npm test', since: NOW - since, ofSubagent });
  assert.deepEqual(rowIn(busy('a')), { ...row, state: 'working' });
  assert.deepEqual(rowIn(busy('a', { workingSince: NOW - 59_000 })), { ...row, state: 'working' });
  assert.deepEqual(rowIn(busy('a', { workingSince: NOW - 3 * MINUTE })), { ...row, state: 'working 3m' });
  assert.deepEqual(rowIn(openSession('a', { subagents: true }, { title: '' })), { ...row, text: 'New session', state: 'subagent working' });
  assert.deepEqual(rowIn(busy('a', {}, quietFor(70 * MINUTE))), { ...row, icon: 'clock', tone: 'warn', state: 'quiet for 1h 10m' });
  for (const [doing, cliTitle, detail] of [
    [command(3 * MINUTE), 'Tests', 'npm test · 3m'],
    [command(20_000), null, 'npm test'],
    [command(2 * HOUR, true), null, 'subagent: npm test · 2h'],
    [{ kind: 'action', text: 'Edit cart.ts', at: NOW - 5 * MINUTE }, null, 'Edit cart.ts · 5m'],
    [null, 'Fixing the cart', 'Fixing the cart'],
  ])
    assert.deepEqual(rowIn(busy('a'), [sign('a', doing, cliTitle)]), { ...row, state: 'working', detail, lines: 1 });
  assert.equal(rowIn(busy('a'), [sign('a', null, 'Session a')]).detail, undefined, 'its name is not said twice');
  assert.equal(rowIn(busy('a'), [sign('a', null)]).detail, undefined);
});

test('those at work stand by when they began; one that waits, does nothing or ended is not there', () => {
  const view = viewIn('working', { sessions: sessionsOf(busy('new', { workingSince: NOW - MINUTE }), busy('unknown'), busy('unknown2'), busy('old', { workingSince: NOW - HOUR }), openSession('idle'), busy('asks', { asks: true }), busy('ended', {}, { exited: true })) });
  assert.deepEqual([rowsOf(view).map(({ key }) => key), view.count], [['old', 'new', 'unknown', 'unknown2'], '4 sessions']);
});

test('the sessions are there while what they do is not read, and when it cannot be', () => {
  const sessions = sessionsOf(busy('a', {}, quietFor(HOUR)));
  for (const id of ['working', 'quiet']) {
    assert.equal(viewIn(id, { sessions }).trouble, undefined);
    const view = viewIn(id, { sessions }, { signs: failed('Slow.', { signs: [sign('a', null, 'Still at it')] }) });
    assert.deepEqual([rowsOf(view)[0].detail, view.trouble], ['Still at it', { text: 'Could not read what the sessions are doing', act: retry('signs') }]);
  }
});

test('a quiet session says since when, and the command it waits for, as long as its activity is kept', () => {
  const sessions = sessionsOf(busy('b', {}, quietFor(10 * MINUTE, 'npm ci')), busy('a', {}, quietFor(HOUR)), busy('c', { asks: true }, quietFor(HOUR)));
  const detailsWith = (signs) => rowsOf(viewIn('quiet', { sessions, signs: { signs } })).map(({ key, state, detail }) => [key, state, detail]);
  assert.deepEqual(detailsWith([]), [
    ['a', 'quiet for 1h', undefined],
    ['b', 'quiet for 10m', 'npm ci'],
  ]);
  // The project keeps no activity any more: nothing of what it does is told.
  assert.deepEqual(detailsWith([sign('b', null)])[1], ['b', 'quiet for 10m', undefined]);
  assert.equal(viewIn('quiet', { sessions }).count, '2 sessions');
});

test('a context says how full it is, in a colour from 80%, and only its tokens where the window is not known', () => {
  const at = (id, tokens, window) => openSession(id, { context: { tokens, window } });
  const view = viewIn('context', { sessions: sessionsOf(at('few', 900, null), at('many', 12_000, null), at('full', 300_000, 200_000), at('bad', 189_500, 200_000), at('warn', 160_000, 200_000), at('good', 158_000, 200_000), openSession('unread')) });
  assert.deepEqual(
    view.body.bars.map(({ key, share, text, tone }) => [key, share, text, tone]),
    [
      ['full', 1, '100% · 300k', 'bad'],
      ['bad', 0.95, '95% · 190k', 'bad'],
      ['warn', 0.8, '80% · 160k', 'warn'],
      ['good', 0.79, '79% · 158k', undefined],
      ['many', 0, '12k', undefined],
      ['few', 0, '900', undefined],
    ],
  );
  assert.deepEqual([view.count, view.note, view.body.bars[0].open], ['7 open', '1 session not read yet', openIt('full')]);
  assert.equal(viewIn('context', { sessions: sessionsOf(at('a', 10, 100)) }).note, undefined);
});

test('what a session asks is told in words, with the button that answers it', () => {
  const rowIn = (item) => rowsOf(viewIn('waiting', { waiting: { items: [item] } }))[0];
  for (const [rest, icon, detail, label] of [
    [{ kind: 'question', callId: 'q', text: 'Which  one?\n A or B', more: 0 }, 'question', 'Which one? A or B', 'Answer'],
    [{ kind: 'question', callId: 'q', text: null, more: 2 }, 'question', 'asks you something (+2 more)', 'Answer'],
    [{ kind: 'diff', diffId: 'd', file: '/work/shop/cart.ts' }, 'file', 'wants you to review cart.ts', 'Review'],
    [{ kind: 'diff', diffId: 'd', file: null }, 'file', 'wants you to review a change', 'Review'],
    [{ kind: 'permission' }, 'shield', 'asks for a permission', 'Answer'],
    [{ kind: 'plan' }, 'phase', 'wants you to approve its plan', 'Review'],
    [{ kind: 'attention' }, 'session', 'waits for you', 'Open'],
  ]) {
    const { key, ...row } = rowIn(waits('a', { askedAt: NOW - 5 * MINUTE, ...rest }));
    assert.deepEqual(row, { tone: 'warn', text: 'Session a', meta: '5m', open: openIt('a'), icon, detail, buttons: [{ label, action: openIt('a') }] });
    assert.ok(key.includes('a'));
  }
  const { meta, text } = rowIn(waits('a', { session: '' }));
  assert.deepEqual([meta, text], [undefined, 'New session']);
});

test('a permission that is known shows all of it, with its yes and its no', () => {
  const call = { callId: 'c1', tool: 'Bash', text: 'npm test' };
  const [row] = rowsOf(viewIn('waiting', { waiting: { items: [waits('a', { kind: 'permission', call })] } }));
  const answer = (yes) => ({ op: 'answer-permission', sessionId: 'a', callId: 'c1', yes });
  assert.deepEqual(row, {
    tone: 'warn',
    text: 'Session a',
    open: openIt('a'),
    key: 'permission:a:c1',
    icon: 'shield',
    detail: 'Bash: npm test',
    lines: 6,
    buttons: [
      { label: 'Deny', action: answer(false) },
      { label: 'Allow', action: answer(true) },
    ],
  });
});

test('a question of the app is answered from its row, and its yes asks again with all that it is about', () => {
  const rowIn = (confirmation) => rowsOf(viewIn('waiting', { waiting: { items: [waits('a', { kind: 'confirmation', confirmation })] } }))[0];
  const answer = (yes) => ({ op: 'answer-confirmation', id: 'c1', yes });
  const no = { label: "Don't allow", action: answer(false) };
  assert.deepEqual(rowIn(asks()), {
    key: 'confirmation:c1',
    icon: 'shield',
    tone: 'warn',
    text: 'Session a',
    detail: 'Run a task',
    open: openIt('a'),
    buttons: [no, { label: 'Allow', action: answer(true), confirm: 'Allow this?\n\nRun a task\nTask: build' }],
  });
  // A long one is read whole before its yes, in its session.
  const long = {
    details: [
      { label: 'Prompt', value: 'x'.repeat(700) },
      { label: 'In', value: 'shop' },
    ],
  };
  assert.deepEqual(rowIn(asks(long)).buttons, [no, { label: 'Read it', action: openIt('a') }]);
  // An app outside Axiboard has no session: its yes says that this is not all of it.
  const outside = rowIn(asks({ client: 'client:notes', ...long }));
  assert.deepEqual([outside.text, outside.open, outside.buttons[0], outside.buttons[1].action], ['client:notes', undefined, no, answer(true)]);
  assert.equal(outside.buttons[1].confirm, `Allow this?\n\nRun a task\nPrompt: ${'x'.repeat(90)}…\nIn: shop\n\nThis is not all of it. The whole question is the one Axiboard shows by itself: read it there first.`);
  assert.equal(rowIn(asks({ client: 'client:notes' })).buttons[1].confirm, 'Allow this?\n\nRun a task\nTask: build');
});

test('all the questions are listed, the oldest first; those who ask are counted once each', () => {
  const app = waits('client:notes', { kind: 'confirmation', confirmation: asks({ client: 'client:notes' }) });
  const items = [waits('a', { askedAt: NOW - MINUTE }), waits('b'), waits('a', { kind: 'permission', askedAt: NOW - HOUR }), app];
  const view = viewIn('waiting', { waiting: { items } });
  assert.deepEqual(
    rowsOf(view).map(({ key }) => key),
    ['permission:a:', 'attention:a:', 'attention:b:', 'confirmation:c1'],
  );
  assert.deepEqual([view.count, view.total], ['2 sessions · 1 app', 4]);
  assert.equal(viewIn('waiting', { waiting: { items: [app] } }).count, '1 app');
  // A yes comes before an answer, whatever their time.
  assert.deepEqual(
    askersOf(items).map(({ sessionId, kind }) => [sessionId, kind]),
    [
      ['a', 'permission'],
      ['client:notes', 'confirmation'],
      ['b', 'attention'],
    ],
  );
  assert.deepEqual(items.map(isOfApp), [false, false, false, true]);
});

test('the number of those that ask opens the one that waits for longest', () => {
  const app = waits('client:notes', { kind: 'confirmation', confirmation: asks({ client: 'client:notes' }) });
  assert.deepEqual(openAsking([]), { open: { op: 'open-sessions', step: 'attention' } });
  assert.deepEqual(openAsking([waits('b')]), { hint: 'Opens it', open: openIt('b') });
  assert.deepEqual(openAsking([app]), { hint: 'An app outside Axiboard asks, in a question of its own' });
  assert.deepEqual(openAsking([app, waits('b'), waits('a', { askedAt: NOW - DAY })]), { hint: 'Opens the session that waits for longest', open: openIt('a') });
});

const linked = (state, rest = {}) => ({ url: '', repo: 'acme/shop', number: 1, title: '', state, isDraft: false, review: null, checks: null, ...rest });
const stepsOf = (values, answers) => viewIn('nextstep', { sessions: sessionsOf(), waiting: { items: [] }, sessionPulls: { bySession: {} }, later: { sessions: [] }, ...values }, answers);
const valuesIn = (view) => Object.fromEntries(view.body.figures.map(({ key, value }) => [key, value]));

test('what comes next for the sessions is counted once each, those set aside apart', () => {
  const sessions = sessionsOf(busy('work'), openSession('idle'), openSession('review'), openSession('done'), openSession('asks', {}, { asks: true }), openSession('aside'), openSession('ended', { exited: true }), openSession('aside-asks'), openSession('awaits', { awaiting: { since: NOW, until: NOW, for: [] } }));
  const waiting = { items: [waits('asks'), waits('aside-asks', { askedAt: NOW - HOUR }), waits('client:notes', { kind: 'confirmation', confirmation: asks({ client: 'client:notes' }) })] };
  const later = { sessions: ['aside', 'aside-asks', 'closed-aside'].map((sessionId) => ({ sessionId, title: '', until: NOW + DAY, note: '' })) };
  const bySession = {
    review: [linked('OPEN')],
    done: [linked('MERGED')],
    'closed-review': [linked('OPEN')],
    'closed-done': [linked('MERGED')],
    'closed-aside': [linked('OPEN')],
    asks: [linked('OPEN')],
  };
  const view = stepsOf({ sessions, waiting, later, sessionPulls: { bySession } });
  assert.deepEqual(view, {
    state: 'ready',
    body: {
      kind: 'figures',
      figures: [
        { key: 'attention', label: 'Needs you', value: '2', tone: 'warn', hint: 'Opens the session that waits for longest', open: openIt('aside-asks') },
        { key: 'working', label: 'Working', value: '1', tone: 'busy', open: { op: 'open-sessions', step: 'working' } },
        { key: 'awaiting', label: 'Awaiting', value: '1', open: { op: 'open-sessions', step: 'awaiting' } },
        { key: 'review', label: 'In review', value: '2', tone: 'info', open: { op: 'open-sessions', step: 'review', withClosed: true } },
        { key: 'done', label: 'Done', value: '1', tone: 'good', open: { op: 'open-sessions', step: 'done' } },
        { key: 'idle', label: 'Idle', value: '1', open: { op: 'open-sessions', step: 'idle' } },
      ],
    },
  });
  assert.deepEqual(valuesIn(stepsOf({})), { attention: '0', working: '0', awaiting: '0', review: '0', done: '0', idle: '0' });
});

test('the next steps wait for the pull requests and for what is set aside, and never guess at them', () => {
  assert.deepEqual(stepsOf({}, { sessionPulls: undefined }), { state: 'loading' });
  assert.deepEqual(stepsOf({}, { later: undefined }), { state: 'loading' });
  const sessions = sessionsOf(busy('a'), openSession('b'));
  // Off: the two steps they tell are not there, and the others are certain.
  assert.deepEqual(valuesIn(stepsOf({ sessions }, { sessionPulls: { state: 'off', text: 'Off' } })), { attention: '0', working: '1', awaiting: '0', idle: '1' });
  const view = stepsOf({ sessions }, { sessionPulls: failed('No.'), later: failed('No.') });
  assert.deepEqual(valuesIn(view), { attention: '0', working: '1', awaiting: '0', review: '–', done: '–', idle: '–' });
  assert.equal(view.body.figures[3].hint, 'The pull requests of the sessions could not be read');
  assert.deepEqual(view.trouble, { text: 'Could not read the pull requests of the sessions', act: retry('sessionPulls', 'later') });
});
