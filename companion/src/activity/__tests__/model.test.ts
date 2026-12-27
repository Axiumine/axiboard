// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import type { Project } from '@/projects/model';
import type { ActivityAction, ActivitySession, ActivitySettings, ActivityUsage, ActivityWeek } from '@axiboard/shared/activity-types';
import {
  INDEX_OFF_CONFIRM,
  REVIEW_CONFIRM,
  actionRow,
  actionSearch,
  actionsOf,
  activityParams,
  activityShown,
  conversationOpens,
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
} from '../model';

const at = (hour: number, minute = 0, second = 0): string => new Date(2026, 2, 2, hour, minute, second).toISOString();

const action = (over: Partial<ActivityAction> = {}): ActivityAction => ({ id: 1, sessionId: 's1', agent: null, callId: 'c1', at: at(14, 3, 9), tool: 'Bash', target: 'npm test', state: 'ok', durationMs: 1500, ...over });
const usage = (over: Partial<ActivityUsage> = {}): ActivityUsage => ({ model: 'model-a', input: 1200, output: 800, cacheRead: 50_000, cacheWrite: 2000, responses: 12, costUsd: 1.5, ...over });
const settings = (over: Partial<ActivitySettings> = {}): ActivitySettings => ({ index: true, cost: true, output: true, view: true, review: true, ...over });

describe('the periods', () => {
  it('reads a period, and opens on 30 days for anything else', () => {
    expect(parsePeriod('7')).toBe('7');
    expect(parsePeriod('all')).toBe('all');
    expect(parsePeriod('90')).toBe('30');
    expect(parsePeriod(undefined)).toBe('30');
  });

  it('counts a period back from now, and does not count All at all', () => {
    const now = Date.UTC(2026, 2, 31, 12);
    expect(sinceOf('7', now)).toBe('2026-03-24T12:00:00.000Z');
    expect(sinceOf('30', now)).toBe('2026-03-01T12:00:00.000Z');
    expect(sinceOf('all', now)).toBeUndefined();
  });

  it('asks the computer for the project with the start of the period, or with nothing for All', () => {
    const now = Date.UTC(2026, 2, 31, 12);
    expect(activityParams('p1', '7', now)).toEqual(['p1', { since: '2026-03-24T12:00:00.000Z' }]);
    expect(activityParams('p1', 'all', now)).toEqual(['p1', {}]);
  });

  it('reads a view, and opens on the overview for anything else', () => {
    expect(parseActivityView('search')).toBe('search');
    expect(parseActivityView('timeline')).toBe('overview');
  });
});

describe('the tab', () => {
  it('is there until the project is known to have turned off the index or the tab', () => {
    expect(activityShown(undefined)).toBe(true);
    expect(activityShown(settings())).toBe(true);
    expect(activityShown(settings({ view: false }))).toBe(false);
    expect(activityShown(settings({ index: false }))).toBe(false);
  });

  it('says which of the two is off, the index first', () => {
    expect(offText(settings())).toBeNull();
    expect(offText(settings({ index: false, view: false }))).toMatch(/index of the actions is turned off/);
    expect(offText(settings({ view: false }))).toMatch(/Activity tab is turned off/);
  });
});

describe('the reading of the past', () => {
  it('says how many transcripts are read of how many, with thousands apart', () => {
    expect(progressText({ done: 12, total: 1340 })).toBe('Reading past sessions: 12 of 1,340 transcripts');
  });

  it('fills a bar to the share that is read, never past its ends', () => {
    expect(progressShare({ done: 25, total: 100 })).toBe(0.25);
    expect(progressShare({ done: 0, total: 0 })).toBe(0);
    expect(progressShare({ done: 12, total: 10 })).toBe(1);
    expect(progressShare({ done: -1, total: 10 })).toBe(0);
  });
});

describe('the totals', () => {
  const overview = { totals: { sessions: 3, actions: 1234, errors: 5, agents: 2 }, usage: [usage(), usage({ model: 'model-b', costUsd: 0.25 })], settings: settings() };

  it('count the sessions, actions, errors and subagents, and add the tokens and what they would cost on the API when the project shows costs', () => {
    expect(totalsOf(overview)).toEqual([
      { label: 'Sessions', value: '3' },
      { label: 'Actions', value: '1,234' },
      { label: 'Errors', value: '5' },
      { label: 'Subagents', value: '2' },
      { label: 'Tokens', value: '108 k' },
      { label: 'API cost', value: '$1.75' },
    ]);
  });

  it('leave tokens and cost out when the project does not show them', () => {
    expect(totalsOf({ ...overview, settings: settings({ cost: false }) }).map(({ label }) => label)).toEqual(['Sessions', 'Actions', 'Errors', 'Subagents']);
  });

  it('say that a cost is partial when the price of a model is not known', () => {
    const stats = totalsOf({ ...overview, usage: [usage(), usage({ model: 'model-b', costUsd: null })] });
    expect(stats.at(-1)).toEqual({ label: 'API cost', value: '$1.50 and more' });
  });
});

describe('the tokens', () => {
  it('give a model its tokens by kind, its answers and its cost', () => {
    expect(usageRow(usage())).toEqual({
      key: 'model-a',
      title: 'model-a',
      detail: '54 k tokens: 1.2 k in, 800 out, 50 k cache read, 2 k cache write · 12 answers',
      cost: '$1.50',
    });
  });

  it('say so when the price of a model is not known, and name a model that has no name', () => {
    expect(usageRow(usage({ model: '', costUsd: null, responses: 1 }))).toEqual(expect.objectContaining({ title: 'Unknown model', cost: 'not known' }));
    expect(usageRow(usage({ model: '', responses: 1 })).detail).toMatch(/· 1 answer$/);
  });

  it('name a week by its Monday, and keep what is not a date as it came', () => {
    expect(weekLabel('2026-03-02')).toBe('Week of 2 Mar');
    expect(weekLabel('2026-12-28')).toBe('Week of 28 Dec');
    expect(weekLabel('soon')).toBe('soon');
    expect(weekLabel('2026-13-02')).toBe('2026-13-02');
  });

  it('give a week its tokens and cost, and a bar as long as its share of the dearest week', () => {
    const weeks: ActivityWeek[] = [
      { week: '2026-03-02', input: 1000, output: 500, cacheRead: 0, cacheWrite: 0, costUsd: 2, unpriced: 0 },
      { week: '2026-03-09', input: 100, output: 100, cacheRead: 0, cacheWrite: 0, costUsd: 0.5, unpriced: 3 },
    ];
    expect(weekRow(weeks[0]!)).toEqual({ key: '2026-03-02', title: 'Week of 2 Mar', detail: '1.5 k tokens', cost: '$2.00' });
    expect(weekShares(weeks)).toEqual([1, 0.25]);
    expect(weekRow(weeks[1]!).cost).toBe('$0.50 and more');
    expect(weekShares(weeks.map((week) => ({ ...week, costUsd: 0 })))).toEqual([1, 200 / 1500]);
    expect(weekShares([{ ...weeks[0]!, input: 0, output: 0, costUsd: 0 }])).toEqual([0]);
    expect(weekShares([])).toEqual([]);
  });
});

describe('an action', () => {
  it('is a row with the hour, how it ended, the tool, its target and how long it took', () => {
    expect(actionRow(action())).toEqual({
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
    expect(['ok', 'error', 'stopped', 'open'].map((state) => actionRow(action({ state: state as ActivityAction['state'], durationMs: state === 'open' ? null : 40 })).glyph)).toEqual(['✓', '✗', '⊘', '…']);
    expect(actionRow(action({ state: 'open', durationMs: null })).duration).toBe('');
    expect(actionRow(action({ state: 'open', durationMs: null })).label).toMatch(/no result yet$/);
  });

  it('names the tool of an MCP server as the desktop does, leaves out a target that is not there and says which subagent did it', () => {
    const row = actionRow(action({ tool: 'mcp__demo__read_it', target: '', agent: 'reviewer', state: 'error', durationMs: 20 }));
    expect(row).toEqual(expect.objectContaining({ tool: 'demo: read_it', target: '', agent: 'subagent reviewer' }));
    expect(row.label).toBe('14:03:09 demo: read_it, failed, 20 ms, by subagent reviewer');
  });

  it('marks a subagent by its type, and by its id while the type is not known', () => {
    const typed = actionRow(action({ agent: 'a1', subagent: { type: 'Explore', task: 'Find the parser', model: null } }));
    expect(typed.agent).toBe('Explore');
    expect(typed.label).toMatch(/, by subagent Explore$/);
    expect(actionRow(action({ agent: 'a1', subagent: { type: null, task: 'x', model: null } })).agent).toBe('subagent a1');
    expect(actionRow(action()).agent).toBeNull();
  });

  it('has no hour or day for a time that is not one', () => {
    expect(hourOf('whenever')).toBe('');
    expect(dayOf('whenever')).toBe('');
    expect(whenOf('whenever')).toBe('');
    expect(whenOf(at(9, 5))).toBe('Mon 2 Mar, 09:05');
  });
});

describe('the pages of actions', () => {
  const page = (ids: number[], more = true) => ({ actions: ids.map((id) => action({ id })), more });

  it('are put together with an action that came twice kept once', () => {
    expect(actionsOf([page([1, 2]), page([2, 3])]).map(({ id }) => id)).toEqual([1, 2, 3]);
    expect(actionsOf(undefined)).toEqual([]);
  });

  it('go on after the last action of the page before, and stop when the computer says there is no more', () => {
    expect(nextAfter(page([4, 5]))).toBe(5);
    expect(nextAfter(page([4, 5], false))).toBeUndefined();
    expect(nextAfter(page([]))).toBeUndefined();
  });

  it('ask for a session from its first action, only the errors when wanted, and the next page after an action', () => {
    expect(timelineSearch('s1', false)).toEqual({ sessionId: 's1', limit: 50 });
    expect(timelineSearch('s1', true, 9)).toEqual({ sessionId: 's1', limit: 50, state: 'error', after: 9 });
  });

  it('ask for one agent only when one is picked, so a computer that cannot search by agent is never sent the field', () => {
    expect(timelineSearch('s1', false, undefined, 'Explore')).toEqual({ sessionId: 's1', limit: 50, agentType: 'Explore' });
    expect(timelineSearch('s1', false, undefined, '')).toEqual({ sessionId: 's1', limit: 50 });
    expect(actionSearch({ text: '', errorsOnly: false, agent: ':main' })).toEqual({ limit: 50, agentType: ':main' });
    expect(actionSearch({ text: '', errorsOnly: false, agent: '' })).toEqual({ limit: 50 });
  });

  it('ask for a search with its words trimmed and cut, its errors and its period, and leave out what is not given', () => {
    expect(actionSearch({ text: '  git push ', errorsOnly: false })).toEqual({ limit: 50, text: 'git push' });
    expect(actionSearch({ text: '   ', errorsOnly: true, since: '2026-03-01T00:00:00.000Z', after: 7 })).toEqual({ limit: 50, state: 'error', since: '2026-03-01T00:00:00.000Z', after: 7 });
    expect(actionSearch({ text: 'x'.repeat(300), errorsOnly: false }).text).toHaveLength(200);
    const signal = { kind: 'reread-file' as const, subject: '/work/demo/a.ts' };
    expect(actionSearch({ text: '', errorsOnly: false, signal })).toEqual({ limit: 50, signal });
    expect(actionSearch({ text: '', errorsOnly: false, signal: null })).toEqual({ limit: 50 });
  });
});

describe('a session', () => {
  const session = (over: Partial<ActivitySession> = {}): ActivitySession => ({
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
    expect(sessionRow(session(), true)).toEqual({ key: 's1', title: 'Fix the importer', detail: 'Mon 2 Mar, 09:05 · Claude Code · 1 action', cost: '$1.50' });
    expect(sessionRow(session(), false).cost).toBeNull();
  });

  it('counts its errors and its subagents when it has them, and has a name when it has none', () => {
    expect(sessionRow(session({ title: '', actions: 40, errors: 1, agents: 2, cli: 'codex' }), false)).toEqual(
      expect.objectContaining({
        title: 'Session',
        detail: 'Mon 2 Mar, 09:05 · Codex · 40 actions · 1 error · 2 subagents',
      }),
    );
  });

  it('opens its conversation only when the project has the session', () => {
    const project = { sessions: [{ sessionId: 's1' }], tracks: [{ sessions: [{ sessionId: 's2' }] }] } as unknown as Project;
    expect(conversationOpens(project, 's1')).toBe(true);
    expect(conversationOpens(project, 's2')).toBe(true);
    expect(conversationOpens(project, 's3')).toBe(false);
  });
});

describe('a review', () => {
  it('says when it was done, how many sessions it read and how many todos it proposed, and how many are open', () => {
    expect(reviewRow({ at: at(9, 5), sessions: 20, todos: [{ done: true }, { done: false }] })).toEqual({ title: 'Mon 2 Mar, 09:05', detail: '20 sessions read · 2 todos proposed, 1 open' });
    expect(reviewRow({ at: at(9, 5), sessions: 1, todos: [{ done: false }] }).detail).toBe('1 session read · 1 todo proposed');
    expect(reviewRow({ at: at(9, 5), sessions: 3, todos: [] }).detail).toBe('3 sessions read · no todo proposed');
  });

  it('is asked for with a confirmation that says it starts a session and changes no file', () => {
    expect(REVIEW_CONFIRM.message).toMatch(/starts a session/);
    expect(REVIEW_CONFIRM.message).toMatch(/changes no file/);
  });
});

describe('the settings', () => {
  it('list the switches of the desktop, in its order', () => {
    expect(settingRows(settings()).map(({ use, on, disabled }) => [use, on, disabled])).toEqual([
      ['index', true, false],
      ['cost', true, false],
      ['output', true, false],
      ['view', true, false],
      ['review', true, false],
    ]);
  });

  it('shut the other four while the index is off', () => {
    expect(settingRows(settings({ index: false, review: false })).map(({ use, on, disabled }) => [use, on, disabled])).toEqual([
      ['index', false, false],
      ['cost', true, true],
      ['output', true, true],
      ['view', true, true],
      ['review', false, true],
    ]);
  });

  it('leave out the switch an older computer does not have', () => {
    const older = { index: true, cost: true, view: true, review: true };
    expect(settingRows(older).map(({ use }) => use)).toEqual(['index', 'cost', 'view', 'review']);
  });

  it('leave out the memory updates, which only the computer has buttons for', () => {
    expect(settingRows(settings({ memory: true })).map(({ use }) => use)).toEqual(['index', 'cost', 'output', 'view', 'review']);
  });

  it('ask only before the index is turned off, which deletes what is kept', () => {
    expect(needsConfirm('index', false)).toBe(true);
    expect(needsConfirm('index', true)).toBe(false);
    expect(needsConfirm('cost', false)).toBe(false);
    expect(INDEX_OFF_CONFIRM.message).toMatch(/deleted/);
  });
});
