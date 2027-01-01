// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/activity-rows.ts, which the phone and the terminal draw from.
const paths = require('../testing/paths');
const assert = require('node:assert/strict');
const { describe, it } = require('node:test');
const {
  INDEX_OFF_CONFIRM,
  REVIEW_CONFIRM,
  actionRow,
  actionSearch,
  actionsOf,
  activityParams,
  activityShown,
  dayOf,
  hourOf,
  needsConfirm,
  nextAfter,
  offText,
  parseActivityView,
  parsePeriod,
  progressShare,
  progressText,
  reviewRow,
  sessionRow,
  settingRows,
  sinceOf,
  timelineSearch,
  totalsOf,
  usageRow,
  weekLabel,
  weekRow,
  weekShares,
  whenOf,
} = require(paths.file('shared/src/activity-rows'));

const at = (hour, minute = 0, second = 0) => new Date(2026, 2, 2, hour, minute, second).toISOString();
const action = (over = {}) => ({ id: 1, sessionId: 's1', agent: null, callId: 'c1', at: at(14, 3, 9), tool: 'Bash', target: 'npm test', state: 'ok', durationMs: 1500, ...over });
const usage = (over = {}) => ({ model: 'model-a', input: 1200, output: 800, cacheRead: 50_000, cacheWrite: 2000, responses: 12, costUsd: 1.5, ...over });
const settings = (over = {}) => ({ index: true, cost: true, output: true, view: true, review: true, ...over });
describe('the periods', () => {
  it('reads a period, and opens on 30 days for anything else', () => {
    assert.strictEqual(parsePeriod('7'), '7');
    assert.strictEqual(parsePeriod('all'), 'all');
    assert.strictEqual(parsePeriod('90'), '30');
    assert.strictEqual(parsePeriod(undefined), '30');
  });
  it('counts a period back from now, and does not count All at all', () => {
    const now = Date.UTC(2026, 2, 31, 12);
    assert.strictEqual(sinceOf('7', now), '2026-03-24T12:00:00.000Z');
    assert.strictEqual(sinceOf('30', now), '2026-03-01T12:00:00.000Z');
    assert.strictEqual(sinceOf('all', now), undefined);
  });
  it('asks the computer for the project with the start of the period, or with nothing for All', () => {
    const now = Date.UTC(2026, 2, 31, 12);
    assert.deepStrictEqual(activityParams('p1', '7', now), ['p1', { since: '2026-03-24T12:00:00.000Z' }]);
    assert.deepStrictEqual(activityParams('p1', 'all', now), ['p1', {}]);
  });
  it('reads a view, and opens on the overview for anything else', () => {
    assert.strictEqual(parseActivityView('search'), 'search');
    assert.strictEqual(parseActivityView('timeline'), 'overview');
  });
});
describe('the tab', () => {
  it('is there until the project is known to have turned off the index or the tab', () => {
    assert.strictEqual(activityShown(undefined), true);
    assert.strictEqual(activityShown(settings()), true);
    assert.strictEqual(activityShown(settings({ view: false })), false);
    assert.strictEqual(activityShown(settings({ index: false })), false);
  });
  it('says which of the two is off, the index first', () => {
    assert.strictEqual(offText(settings()), null);
    assert.match(offText(settings({ index: false, view: false })), /index of the actions is turned off/);
    assert.match(offText(settings({ view: false })), /Activity tab is turned off/);
  });
});
describe('the reading of the past', () => {
  it('says how many transcripts are read of how many, with thousands apart', () => {
    assert.strictEqual(progressText({ done: 12, total: 1340 }), 'Reading past sessions: 12 of 1,340 transcripts');
  });
  it('fills a bar to the share that is read, never past its ends', () => {
    assert.strictEqual(progressShare({ done: 25, total: 100 }), 0.25);
    assert.strictEqual(progressShare({ done: 0, total: 0 }), 0);
    assert.strictEqual(progressShare({ done: 12, total: 10 }), 1);
    assert.strictEqual(progressShare({ done: -1, total: 10 }), 0);
  });
});
describe('the totals', () => {
  const overview = { totals: { sessions: 3, actions: 1234, errors: 5, agents: 2 }, usage: [usage(), usage({ model: 'model-b', costUsd: 0.25 })], settings: settings() };
  it('count the sessions, actions, errors and subagents, and add the tokens and what they would cost on the API when the project shows costs', () => {
    assert.deepStrictEqual(totalsOf(overview), [
      { label: 'Sessions', value: '3' },
      { label: 'Actions', value: '1,234' },
      { label: 'Errors', value: '5' },
      { label: 'Subagents', value: '2' },
      { label: 'Tokens', value: '108 k' },
      { label: 'API cost', value: '$1.75' },
    ]);
  });
  it('leave tokens and cost out when the project does not show them', () => {
    assert.deepStrictEqual(
      totalsOf({ ...overview, settings: settings({ cost: false }) }).map(({ label }) => label),
      ['Sessions', 'Actions', 'Errors', 'Subagents'],
    );
  });
  it('say that a cost is partial when the price of a model is not known', () => {
    const stats = totalsOf({ ...overview, usage: [usage(), usage({ model: 'model-b', costUsd: null })] });
    assert.deepStrictEqual(stats.at(-1), { label: 'API cost', value: '$1.50 and more' });
  });
});
describe('the tokens', () => {
  it('give a model its tokens by kind, its answers and its cost', () => {
    assert.deepStrictEqual(usageRow(usage()), {
      key: 'model-a',
      title: 'model-a',
      detail: '54 k tokens: 1.2 k in, 800 out, 50 k cache read, 2 k cache write · 12 answers',
      cost: '$1.50',
    });
  });
  it('say so when the price of a model is not known, and name a model that has no name', () => {
    assert.partialDeepStrictEqual(usageRow(usage({ model: '', costUsd: null, responses: 1 })), { title: 'Unknown model', cost: 'not known' });
    assert.match(usageRow(usage({ model: '', responses: 1 })).detail, /· 1 answer$/);
  });
  it('name a week by its Monday, and keep what is not a date as it came', () => {
    assert.strictEqual(weekLabel('2026-03-02'), 'Week of 2 Mar');
    assert.strictEqual(weekLabel('2026-12-28'), 'Week of 28 Dec');
    assert.strictEqual(weekLabel('soon'), 'soon');
    assert.strictEqual(weekLabel('2026-13-02'), '2026-13-02');
  });
  it('give a week its tokens and cost, and a bar as long as its share of the dearest week', () => {
    const weeks = [
      { week: '2026-03-02', input: 1000, output: 500, cacheRead: 0, cacheWrite: 0, costUsd: 2, unpriced: 0 },
      { week: '2026-03-09', input: 100, output: 100, cacheRead: 0, cacheWrite: 0, costUsd: 0.5, unpriced: 3 },
    ];
    assert.deepStrictEqual(weekRow(weeks[0]), { key: '2026-03-02', title: 'Week of 2 Mar', detail: '1.5 k tokens', cost: '$2.00' });
    assert.deepStrictEqual(weekShares(weeks), [1, 0.25]);
    assert.strictEqual(weekRow(weeks[1]).cost, '$0.50 and more');
    assert.deepStrictEqual(weekShares(weeks.map((week) => ({ ...week, costUsd: 0 }))), [1, 200 / 1500]);
    assert.deepStrictEqual(weekShares([{ ...weeks[0], input: 0, output: 0, costUsd: 0 }]), [0]);
    assert.deepStrictEqual(weekShares([]), []);
  });
});
describe('an action', () => {
  it('is a row with the hour, how it ended, the tool, its target and how long it took', () => {
    assert.deepStrictEqual(actionRow(action()), {
      key: '1',
      hour: hourOf(at(14, 3, 9)),
      day: 'Mon 2 Mar',
      glyph: '✓',
      state: 'ok',
      tool: 'Bash',
      target: 'npm test',
      duration: '2 s',
      agent: null,
      label: '14:03:09 Bash npm test, done, 2 s',
    });
  });
  it('marks how it ended: ✓ done, ✗ failed, ⊘ stopped, … no result yet, and has no duration while it is open', () => {
    assert.deepStrictEqual(
      ['ok', 'error', 'stopped', 'open'].map((state) => actionRow(action({ state: state, durationMs: state === 'open' ? null : 40 })).glyph),
      ['✓', '✗', '⊘', '…'],
    );
    assert.strictEqual(actionRow(action({ state: 'open', durationMs: null })).duration, '');
    assert.match(actionRow(action({ state: 'open', durationMs: null })).label, /no result yet$/);
  });
  it('names the tool of an MCP server as the desktop does, leaves out a target that is not there and says which subagent did it', () => {
    const row = actionRow(action({ tool: 'mcp__demo__read_it', target: '', agent: 'reviewer', state: 'error', durationMs: 20 }));
    assert.partialDeepStrictEqual(row, { tool: 'demo: read_it', target: '', agent: 'subagent reviewer' });
    assert.strictEqual(row.label, '14:03:09 demo: read_it, failed, 20 ms, by subagent reviewer');
  });
  it('marks a subagent by its type, and by its id while the type is not known', () => {
    const typed = actionRow(action({ agent: 'a1', subagent: { type: 'Explore', task: 'Find the parser', model: null } }));
    assert.strictEqual(typed.agent, 'Explore');
    assert.match(typed.label, /, by subagent Explore$/);
    assert.strictEqual(actionRow(action({ agent: 'a1', subagent: { type: null, task: 'x', model: null } })).agent, 'subagent a1');
    assert.strictEqual(actionRow(action()).agent, null);
  });
  it('has no hour or day for a time that is not one', () => {
    assert.strictEqual(hourOf('whenever'), '');
    assert.strictEqual(dayOf('whenever'), '');
    assert.strictEqual(whenOf('whenever'), '');
    assert.strictEqual(whenOf(at(9, 5)), 'Mon 2 Mar, 09:05');
  });
});
describe('the pages of actions', () => {
  const page = (ids, more = true) => ({ actions: ids.map((id) => action({ id })), more });
  it('are put together with an action that came twice kept once', () => {
    assert.deepStrictEqual(
      actionsOf([page([1, 2]), page([2, 3])]).map(({ id }) => id),
      [1, 2, 3],
    );
    assert.deepStrictEqual(actionsOf(undefined), []);
  });
  it('go on after the last action of the page before, and stop when the computer says there is no more', () => {
    assert.strictEqual(nextAfter(page([4, 5])), 5);
    assert.strictEqual(nextAfter(page([4, 5], false)), undefined);
    assert.strictEqual(nextAfter(page([])), undefined);
  });
  it('ask for a session from its first action, only the errors when wanted, and the next page after an action', () => {
    assert.deepStrictEqual(timelineSearch('s1', false), { sessionId: 's1', limit: 50 });
    assert.deepStrictEqual(timelineSearch('s1', true, 9), { sessionId: 's1', limit: 50, state: 'error', after: 9 });
  });
  it('ask for one agent only when one is picked, so a computer that cannot search by agent is never sent the field', () => {
    assert.deepStrictEqual(timelineSearch('s1', false, undefined, 'Explore'), { sessionId: 's1', limit: 50, agentType: 'Explore' });
    assert.deepStrictEqual(timelineSearch('s1', false, undefined, ''), { sessionId: 's1', limit: 50 });
    assert.deepStrictEqual(actionSearch({ text: '', errorsOnly: false, agent: ':main' }), { limit: 50, agentType: ':main' });
    assert.deepStrictEqual(actionSearch({ text: '', errorsOnly: false, agent: '' }), { limit: 50 });
  });
  it('ask for a search with its words trimmed and cut, its errors and its period, and leave out what is not given', () => {
    assert.deepStrictEqual(actionSearch({ text: '  git push ', errorsOnly: false }), { limit: 50, text: 'git push' });
    assert.deepStrictEqual(actionSearch({ text: '   ', errorsOnly: true, since: '2026-03-01T00:00:00.000Z', after: 7 }), { limit: 50, state: 'error', since: '2026-03-01T00:00:00.000Z', after: 7 });
    assert.strictEqual(actionSearch({ text: 'x'.repeat(300), errorsOnly: false }).text.length, 200);
    const signal = { kind: 'reread-file', subject: '/work/demo/a.ts' };
    assert.deepStrictEqual(actionSearch({ text: '', errorsOnly: false, signal }), { limit: 50, signal });
    assert.deepStrictEqual(actionSearch({ text: '', errorsOnly: false, signal: null }), { limit: 50 });
    assert.deepStrictEqual(actionSearch({ text: '', errorsOnly: false, tool: 'Bash' }), { limit: 50, tool: 'Bash' });
    assert.deepStrictEqual(actionSearch({ text: '', errorsOnly: false, tool: '' }), { limit: 50 });
  });
});
describe('a session', () => {
  const session = (over = {}) => ({
    sessionId: 's1',
    title: 'Fix the importer',
    cli: 'claude',
    startedAt: at(9, 5),
    endedAt: at(10),
    actions: 1,
    errors: 0,
    agents: 0,
    usage: [usage()],
    ...over,
  });
  it('is a row with its title, then the day, the CLI and what it did, and its cost when the project shows it', () => {
    assert.deepStrictEqual(sessionRow(session(), true), { key: 's1', title: 'Fix the importer', detail: 'Mon 2 Mar, 09:05 · Claude Code · 1 action', cost: '$1.50' });
    assert.strictEqual(sessionRow(session(), false).cost, null);
  });
  it('counts its errors and its subagents when it has them, and has a name when it has none', () => {
    assert.partialDeepStrictEqual(sessionRow(session({ title: '', actions: 40, errors: 1, agents: 2, cli: 'codex' }), false), {
      title: 'Session',
      detail: 'Mon 2 Mar, 09:05 · Codex · 40 actions · 1 error · 2 subagents',
    });
  });
});
describe('a review', () => {
  it('says when it was done, how many sessions it read and how many todos it proposed, and how many are open', () => {
    assert.deepStrictEqual(reviewRow({ at: at(9, 5), sessions: 20, todos: [{ done: true }, { done: false }] }), { title: 'Mon 2 Mar, 09:05', detail: '20 sessions read · 2 todos proposed, 1 open' });
    assert.strictEqual(reviewRow({ at: at(9, 5), sessions: 1, todos: [{ done: false }] }).detail, '1 session read · 1 todo proposed');
    assert.strictEqual(reviewRow({ at: at(9, 5), sessions: 3, todos: [] }).detail, '3 sessions read · no todo proposed');
  });
  it('is asked for with a confirmation that says it starts a session and changes no file', () => {
    assert.match(REVIEW_CONFIRM.message, /starts a session/);
    assert.match(REVIEW_CONFIRM.message, /changes no file/);
  });
});
describe('the settings', () => {
  it('list the switches of the desktop, in its order', () => {
    assert.deepStrictEqual(
      settingRows(settings()).map(({ use, on, disabled }) => [use, on, disabled]),
      [
        ['index', true, false],
        ['cost', true, false],
        ['output', true, false],
        ['view', true, false],
        ['review', true, false],
      ],
    );
  });
  it('shut the other four while the index is off', () => {
    assert.deepStrictEqual(
      settingRows(settings({ index: false, review: false })).map(({ use, on, disabled }) => [use, on, disabled]),
      [
        ['index', false, false],
        ['cost', true, true],
        ['output', true, true],
        ['view', true, true],
        ['review', false, true],
      ],
    );
  });
  it('leave out the switch an older computer does not have', () => {
    const older = { index: true, cost: true, view: true, review: true };
    assert.deepStrictEqual(
      settingRows(older).map(({ use }) => use),
      ['index', 'cost', 'view', 'review'],
    );
  });
  it('leave out the memory updates, which only the computer has buttons for', () => {
    assert.deepStrictEqual(
      settingRows(settings({ memory: true })).map(({ use }) => use),
      ['index', 'cost', 'output', 'view', 'review'],
    );
  });
  it('ask only before the index is turned off, which deletes what is kept', () => {
    assert.strictEqual(needsConfirm('index', false), true);
    assert.strictEqual(needsConfirm('index', true), false);
    assert.strictEqual(needsConfirm('cost', false), false);
    assert.match(INDEX_OFF_CONFIRM.message, /deleted/);
  });
});

describe('what the screens are made of', () => {
  it('offers the three periods, opening on the last 30 days, and the three views', () => {
    const { ACTIVITY_VIEWS, DEFAULT_PERIOD, PERIODS } = require(paths.file('shared/src/activity-rows'));
    assert.deepStrictEqual(
      PERIODS.map(({ key, label }) => [key, label]),
      [
        ['7', '7 days'],
        ['30', '30 days'],
        ['all', 'All'],
      ],
    );
    assert.strictEqual(DEFAULT_PERIOD, '30');
    assert.deepStrictEqual(
      ACTIVITY_VIEWS.map(({ key }) => key),
      ['overview', 'sessions', 'search'],
    );
  });
  it('has a mark and a word for each way an action ends, a page of fifty, and a note that a cost is not the bill', () => {
    const { COST_NOTE, PAGE_SIZE, STATE_GLYPHS, STATE_WORDS } = require(paths.file('shared/src/activity-rows'));
    assert.deepStrictEqual(STATE_GLYPHS, { ok: '✓', error: '✗', stopped: '⊘', open: '…' });
    assert.deepStrictEqual(STATE_WORDS, { ok: 'done', error: 'failed', stopped: 'stopped', open: 'no result yet' });
    assert.strictEqual(PAGE_SIZE, 50);
    assert.match(COST_NOTE, /not what your plan costs/);
  });
});
