// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the Overview share, and the pages that show its cards to look at: every shape in every state a card can
// be in, the texts that are too long for it, and the answers of the sources of the first widgets.
import type { PullItem, RepoPart, SourceAnswer, SourceData, WaitingItem } from '../../../../shared/src/overview/sources';
import type { Action, Bar, Body, Cell, Figure, ReadyView, Row, RowButton, Tone, WidgetView } from '../../../../shared/src/overview/types';
import type { WidgetInput } from '../../../../shared/src/overview/widget';

export const NOW = Date.parse('2026-12-23T14:20:00Z');
const MINUTE = 60_000;

const OPEN: Action = { op: 'open-tab', tab: 'git' };
const RETRY: RowButton = { label: 'Retry', action: { op: 'read-again', sources: ['pulls'] } };

export const LONG_TITLE = `Move the checkout to the new payment service 🚀 ${'and keep every order that is on its way as it was '.repeat(4)}`.slice(0, 200);

export const rowOf = (key: string, over: Partial<Row> = {}): Row => ({ key, icon: 'pull', text: `#${key} Keep the filters of a list`, open: OPEN, ...over });

/** Rows of every kind, of one line. */
export const ROWS: Row[] = [
  rowOf('482', { tone: 'bad', state: 'checks failed', detail: 'shop-api · nora', meta: '+214 −38' }),
  rowOf('479', { tone: 'good', state: 'approved', detail: 'shop · iris', meta: '+12 −3', text: '#479 Fix the total of an order with two coupons' }),
  rowOf('475', { tone: 'busy', state: 'checks running', detail: 'shop · leo', meta: '+1,204 −977', text: `#475 ${LONG_TITLE}` }),
  rowOf('471', { tone: 'info', state: 'to review', detail: 'shop-web · iris', meta: '3h' }),
];

/** Rows of two lines, with what can be done. */
export const TALL_ROWS: Row[] = [
  { key: 'a', icon: 'question', tone: 'warn', text: 'Payment service', detail: 'Which currency should a refund use?', meta: '12m', open: OPEN, buttons: [{ label: 'Answer', action: OPEN }] },
  { key: 'b', icon: 'shield', tone: 'warn', text: LONG_TITLE, detail: `Add the folder ${'shop-web/'.repeat(12)} to this project`, meta: '4m', open: OPEN, buttons: [{ label: "Don't allow", action: OPEN }, { label: 'Allow', action: OPEN }] },
];

export const manyRows = (count: number, over: Partial<Row> = {}): Row[] => Array.from({ length: count }, (_, index) => rowOf(String(500 - index), { tone: 'good', state: 'approved', ...over }));

export const FIGURES: Figure[] = [
  { key: 'open', value: '14', label: 'open', open: OPEN },
  { key: 'failed', value: '2', label: 'failed', tone: 'bad', hint: 'In the last 24 hours' },
  { key: 'time', value: '6m 12s', label: 'usual time' },
  { key: 'cost', value: '$1,284.50', label: 'this month' },
];

export const BARS: Bar[] = [
  { key: 'a', label: 'TypeScript', share: 0.82, text: '82%', open: OPEN },
  { key: 'b', label: 'A language with a rather long name', share: 0.11, text: '11%' },
  { key: 'c', label: 'CSS', share: 0.05, text: '5%', tone: 'warn' },
  { key: 'd', label: 'Other', share: 0.02, text: '2%' },
];

const HOURS = [2.5, 4, 0, 6.25, 5, 1, 3.5];
export const COLUMNS: Bar[] = HOURS.map((hours, index) => ({
  key: String(index), label: ['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue'][index] ?? '', share: hours / Math.max(...HOURS), text: `${hours}h`,
}));

const LEVELS: Cell['level'][] = [0, 1, 2, 0, 3, 4, 1];
const tones: Tone[] = ['good', 'good', 'bad', 'good', 'busy'];
export const DAYS: Cell[] = Array.from({ length: 26 * 7 }, (_, index) => ({ key: String(index), level: LEVELS[(index * 5 + Math.floor(index / 9)) % 7] ?? 0, title: `Day ${index + 1}` }));
export const RUNS: Cell[] = Array.from({ length: 20 }, (_, index) => ({ key: String(index), level: 3, tone: tones[index % 5] ?? 'good', title: `Run ${index + 1}: ${tones[index % 5]}`, open: OPEN }));

/** A body of every shape the cards draw by themselves. */
export const BODIES: Record<string, Body> = {
  'rows': { kind: 'rows', rows: ROWS },
  'rows with buttons': { kind: 'rows', rows: TALL_ROWS },
  'rows to tick': {
    kind: 'rows', heading: 'Checkout', addTodo: true, figures: FIGURES.slice(0, 2),
    rows: ['Read the old orders', 'Write the new form', LONG_TITLE].map((text, index) => ({
      key: String(index), icon: 'todo', text, check: { done: index === 0, action: { op: 'set-plan-item', id: String(index), done: index !== 0 } },
      ...(index > 0 && { buttons: [{ label: 'Start', action: { op: 'start-plan-item', file: 'todos', id: String(index) } }] }),
    })),
  },
  'figures': { kind: 'figures', figures: FIGURES },
  'bars': { kind: 'bars', as: 'list', bars: BARS },
  'columns': { kind: 'bars', as: 'columns', bars: COLUMNS },
  'strip of days': { kind: 'strip', cells: DAYS, rowsPerColumn: 7, caption: '412 commits in 26 weeks' },
  'strip of runs': { kind: 'strip', cells: RUNS, rowsPerColumn: 1, caption: '16 of 20 passed' },
  'text': { kind: 'text', lines: [{ text: 'What it is for', strong: true }, { text: LONG_TITLE }, { text: 'Never write to the live database from here.' }] },
};

const WHY = 'GitHub can be read again from 14:52: its limit of requests is used up.';

export const readyOf = (body: Body, over: Partial<ReadyView> = {}): ReadyView => ({ state: 'ready', body, count: '4 open', ...over });

/** The six states of a card over a body, and the ones where only a part of it could not be read. */
export function statesOf(body: Body): Record<string, WidgetView> {
  const last = readyOf(body, { asOf: NOW - 15 * MINUTE });
  return {
    'reading': { state: 'loading' },
    'ready': readyOf(body, { note: 'A line under the content' }),
    'empty': { state: 'empty', text: 'No open pull requests' },
    'off': { state: 'off', text: 'The merge queue is off for this project.', act: { label: 'Turn on', action: { op: 'turn-on', what: 'queue' } } },
    'not connected': { state: 'missing', text: 'Nobody is signed in to GitHub on this computer.', act: { label: 'Sign in', action: { op: 'sign-in', service: 'github' } } },
    'failed': { state: 'error', text: 'Could not read the pull requests', why: WHY, act: RETRY },
    'failed over the last': { state: 'error', text: 'Could not read the pull requests', why: WHY, act: RETRY, last },
    'a part failed': { ...last, isLeast: true, count: '4+ open', trouble: { text: '1 of 3 repositories could not be read', why: `shop-api: ${WHY}`, act: RETRY } },
  };
}

export interface CardScenario { name: string; shape: Body['kind']; view: WidgetView; h: number }

/** Every body in every state, then what is too much for a card. */
export const CARDS: CardScenario[] = [
  ...Object.entries(BODIES).flatMap(([name, body]) =>
    Object.entries(statesOf(body)).map(([state, view]) => ({ name: `${name}: ${state}`, shape: body.kind, view, h: 5 }))),
  { name: '12 rows in 5', shape: 'rows', view: readyOf({ kind: 'rows', rows: manyRows(12) }, { count: '12 open', total: 12 }), h: 5 },
  { name: '30 listed of at least 1,240', shape: 'rows', view: readyOf({ kind: 'rows', rows: manyRows(30) }, { count: '1,240+ open', total: 1240, isLeast: true }), h: 5 },
  { name: 'rows in 3', shape: 'rows', view: readyOf({ kind: 'rows', rows: ROWS }), h: 3 },
  { name: 'failed over the last in 3', shape: 'rows', view: { state: 'error', text: 'Could not read the pull requests', why: WHY, act: RETRY, last: readyOf({ kind: 'rows', rows: ROWS }) }, h: 3 },
  { name: 'figures in 3', shape: 'figures', view: readyOf({ kind: 'figures', figures: FIGURES }), h: 3 },
  { name: 'tall rows in 3', shape: 'rows', view: readyOf({ kind: 'rows', rows: TALL_ROWS }), h: 3 },
  { name: 'a title of 200 characters', shape: 'rows', view: readyOf({ kind: 'rows', heading: LONG_TITLE, rows: manyRows(2, { text: LONG_TITLE, detail: LONG_TITLE }) }), h: 5 },
  { name: 'a long reason', shape: 'rows', view: { state: 'error', text: LONG_TITLE, why: `${WHY}\n${LONG_TITLE}\n${LONG_TITLE}`, act: RETRY }, h: 5 },
];

export const readyAnswer = <T>(value: T, readAt = NOW): SourceAnswer<T> => ({ state: 'ready', value, readAt });

export function planOf(done: number, open: number, title = 'Checkout'): SourceData['plan'] {
  const items = Array.from({ length: done + open }, (_, index) => ({ id: `i${index}`, line: index + 2, text: `Step ${index + 1} of the checkout`, done: index < done }));
  const phase = { id: 'p1', line: 1, title, items, ticked: done, done: false, headingDone: null };
  return {
    store: 'db', plan: { phases: [phase], done: 0, total: 1, next: phase }, todos: [],
    planPath: '', trackerPath: '', todosPath: '', hasPlan: true, hasTracker: false, hasTodos: false,
  };
}

export const WAITING: WaitingItem[] = [
  { kind: 'question', sessionId: 's1', session: 'Payment service', askedAt: NOW - 12 * MINUTE, callId: 'c1', text: 'Which currency should a refund use?', more: 1 },
  { kind: 'question', sessionId: 's2', session: 'Catalogue', askedAt: NOW - 3 * MINUTE, callId: 'c2', text: null, more: 0 },
  { kind: 'permission', sessionId: 's3', session: 'Orders' },
  { kind: 'plan', sessionId: 's4', session: 'Invoices', askedAt: NOW - 40 * MINUTE },
  { kind: 'diff', sessionId: 's5', session: 'Search', askedAt: NOW - 2 * MINUTE, diffId: 'd1', file: '/work/shop/src/search.ts' },
  { kind: 'attention', sessionId: 's6', session: '', askedAt: NOW - MINUTE },
];

export const pullOf = (number: number, over: Partial<PullItem> = {}): PullItem => ({
  service: 'github', repoPath: '/work/shop', number, title: 'Keep the filters of a list', author: 'nora', draft: false, review: 'APPROVED', checks: 'SUCCESS',
  additions: 12, deletions: 3, updatedAt: new Date(NOW - number * MINUTE).toISOString(), ...over,
});

export const partOf = (name: string, items: PullItem[], over: Partial<RepoPart<PullItem>> = {}): RepoPart<PullItem> => ({
  key: name, name, service: 'github', repoPath: `/work/${name}`, items, total: items.length, readAt: NOW, ...over,
});

export const inputOf = (sources: WidgetInput['sources']): WidgetInput => ({ sources, now: NOW });
