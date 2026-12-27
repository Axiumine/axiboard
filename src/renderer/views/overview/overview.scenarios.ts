// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of the Overview's grid share: every shape in every state a card can be in, the texts that are too long for
// it, and the answers of the sources of some widgets.
import type { SourceAnswer, SourceData } from '../../../../shared/src/overview/sources';
import type { Action, Bar, Body, Cell, Figure, ReadyView, Row, RowButton, Tone, WidgetView } from '../../../../shared/src/overview/types';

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
  {
    key: 'b',
    icon: 'shield',
    tone: 'warn',
    text: LONG_TITLE,
    detail: `Add the folder ${'shop-web/'.repeat(12)} to this project`,
    meta: '4m',
    open: OPEN,
    buttons: [
      { label: "Don't allow", action: OPEN },
      { label: 'Allow', action: OPEN },
    ],
  },
];

export const manyRows = (count: number, over: Partial<Row> = {}): Row[] => Array.from({ length: count }, (_, index) => rowOf(String(500 - index), { tone: 'good', state: 'approved', ...over }));

export const FIGURES: Figure[] = [
  { key: 'open', value: '14', label: 'open', open: OPEN },
  { key: 'failed', value: '2', label: 'failed', tone: 'bad', hint: 'In the last 24 hours' },
  { key: 'time', value: '6m 12s', label: 'usual time' },
  { key: 'cost', value: '$1,284.50', label: 'this month' },
];

/** The seven of “At a glance”: more than a narrow card has room for in a line. */
export const SEVEN_FIGURES: Figure[] = [
  { key: 'working', value: '2', label: 'working', tone: 'busy', open: OPEN },
  { key: 'needs', value: '5', label: 'need you', tone: 'warn', open: OPEN },
  { key: 'phases', value: '4/7', label: 'phases done', open: OPEN },
  { key: 'todos', value: '9', label: 'todos open', open: OPEN },
  { key: 'pulls', value: '4', label: 'pull requests', open: OPEN },
  { key: 'checks', value: '1', label: 'checks failed', tone: 'bad', open: OPEN },
  { key: 'cost', value: '$39.30', label: 'this week', hint: 'At API prices' },
];

/** The two of the Factory, whose card is two rows high. */
export const LOW_FIGURES: Figure[] = [
  { key: 'needs', value: '2', label: 'need you', tone: 'warn', open: OPEN },
  { key: 'ready', value: '1', label: 'pull request ready', tone: 'good', open: OPEN },
];

export const BARS: Bar[] = [
  { key: 'a', label: 'TypeScript', share: 0.82, text: '82%', open: OPEN },
  { key: 'b', label: 'A language with a rather long name', share: 0.11, text: '11%' },
  { key: 'c', label: 'CSS', share: 0.05, text: '5%, not read', tone: 'warn' },
  { key: 'd', label: 'Other', share: 0.02, text: '2%' },
];

const HOURS = [2.5, 4, 0, 6.25, 5, 1, 3.5];
export const COLUMNS: Bar[] = HOURS.map((hours, index) => ({
  key: String(index),
  label: ['Wed', 'Thu', 'Fri', 'Sat', 'Sun', 'Mon', 'Tue'][index] ?? '',
  share: hours / Math.max(...HOURS),
  text: `${hours}h`,
}));

/** Two columns for each label, which a legend names. */
export const PAIRS: Bar[] = [
  [3, 5],
  [0, 2],
  [4, 1],
].map(([opened = 0, closed = 0], index) => ({
  key: String(index),
  label: `Dec ${index * 7 + 8}`,
  share: opened / 5,
  text: String(opened),
  second: { share: closed / 5, text: String(closed) },
  title: `Week of Dec ${index * 7 + 8}: ${opened} opened, ${closed} closed`,
  open: OPEN,
}));

/** What they count, by name under them. */
export const NAMED_FIGURES: Figure[] = [
  { key: 'attention', value: '2', label: 'need you', tone: 'warn', open: OPEN, items: ['Payment service', LONG_TITLE].map((text, index) => ({ key: String(index), text, open: OPEN })) },
  { key: 'working', value: '1', label: 'working', items: [{ key: 'a', text: 'Catalogue', open: OPEN }] },
  { key: 'done', value: '0', label: 'done' },
];

/** What changed in each folder, under its name. */
export const HEADED_ROWS: Row[] = [
  { key: 'shop', isHeading: true, icon: 'folder', text: 'shop · main', meta: '2 files', open: OPEN },
  ...['src/cart.ts', 'src/total.ts'].map((text, index) => ({ key: text, icon: 'file' as const, text, meta: `+${index + 4} −1`, indent: 1, open: OPEN })),
  { key: 'api', isHeading: true, icon: 'folder', text: 'shop-api · main', detail: 'as of 14:05', meta: '1 file', open: OPEN },
  { key: 'api.ts', icon: 'file', text: 'api.ts', meta: 'new', indent: 1, open: OPEN },
];

/** A phase with how much of it is done, and a text to be read under its title. */
export const TEXT_ROWS: Row[] = [
  { key: 'phase', icon: 'phase', text: 'Checkout', state: '1/3', share: 1 / 3, open: OPEN },
  { key: 'note', icon: 'note', text: 'What changed', detail: `Refunds go through the new service.\n${LONG_TITLE}`, lines: 3 },
];

const LEVELS: Cell['level'][] = [0, 1, 2, 0, 3, 4, 1];
const tones: Tone[] = ['good', 'good', 'bad', 'good', 'busy'];
export const DAYS: Cell[] = Array.from({ length: 3 * 7 }, (_, index) => ({ key: String(index), level: LEVELS[(index * 5 + Math.floor(index / 9)) % 7] ?? 0, title: `Day ${index + 1}` }));
export const RUNS: Cell[] = Array.from({ length: 5 }, (_, index) => ({ key: String(index), level: 3, tone: tones[index % 5] ?? 'good', title: `Run ${index + 1}: ${tones[index % 5]}`, ...(index > 0 && { open: OPEN }) }));

/** A body of every shape the cards draw by themselves. */
export const BODIES: Record<string, Body> = {
  rows: { kind: 'rows', rows: ROWS },
  'rows with buttons': { kind: 'rows', rows: TALL_ROWS },
  'rows to tick': {
    kind: 'rows',
    heading: 'Checkout',
    addTodo: true,
    figures: FIGURES.slice(0, 2),
    rows: ['Read the old orders', 'Write the new form', LONG_TITLE].map((text, index) => ({
      key: String(index),
      icon: 'todo',
      text,
      check: { done: index === 0, action: { op: 'set-plan-item', id: String(index), done: index !== 0 } },
      ...(index > 0 && { buttons: [{ label: 'Start', action: { op: 'start-plan-item', file: 'todos', id: String(index) } }] }),
    })),
  },
  'rows under headings': { kind: 'rows', rows: HEADED_ROWS },
  'rows with a text': { kind: 'rows', rows: TEXT_ROWS },
  'rows under figures that stay': { kind: 'rows', figures: FIGURES, keepsFigures: true, rows: ROWS },
  figures: { kind: 'figures', figures: FIGURES },
  'figures with names': { kind: 'figures', figures: NAMED_FIGURES },
  bars: { kind: 'bars', as: 'list', bars: BARS },
  columns: { kind: 'bars', as: 'columns', bars: COLUMNS },
  'pairs of columns': { kind: 'bars', as: 'columns', bars: PAIRS, series: ['opened', 'closed'] },
  'strip of days': { kind: 'strip', cells: DAYS, rowsPerColumn: 7, caption: '41 commits in 3 weeks' },
  'strip of runs': { kind: 'strip', cells: RUNS, rowsPerColumn: 1, caption: '3 of 5 passed' },
  text: { kind: 'text', lines: [{ text: 'What it is for', strong: true }, { text: LONG_TITLE }, { text: 'Never write to the live database from here.' }] },
};

const WHY = 'GitHub can be read again from 14:52: its limit of requests is used up.';

export const readyOf = (body: Body, over: Partial<ReadyView> = {}): ReadyView => ({ state: 'ready', body, count: '4 open', ...over });

/** The six states of a card over a body, the ones where only a part of it could not be read, and the ones of an earlier visit. */
export function statesOf(body: Body): Record<string, WidgetView> {
  // A heading is not one of the rows there are.
  const total = body.kind === 'rows' ? { total: body.rows.filter(({ isHeading }) => !isHeading).length } : {};
  const last = readyOf(body, { ...total, asOf: NOW - 15 * MINUTE });
  return {
    reading: { state: 'loading' },
    ready: readyOf(body, { ...total, note: 'A line under the content' }),
    empty: { state: 'empty', text: 'No open pull requests' },
    off: { state: 'off', text: 'The merge queue is off for this project.', act: { label: 'Turn on', action: { op: 'turn-on', what: 'queue' } } },
    'not connected': { state: 'missing', text: 'Nobody is signed in to GitHub on this computer.', act: { label: 'Sign in', action: { op: 'sign-in', service: 'github' } } },
    failed: { state: 'error', text: 'Could not read the pull requests', why: WHY, act: RETRY },
    'failed over the last': { state: 'error', text: 'Could not read the pull requests', why: WHY, act: RETRY, last },
    'a part failed': { ...last, isLeast: true, count: '4+ open', trouble: { text: '1 of 3 repositories could not be read', why: `shop-api: ${WHY}`, act: RETRY } },
    'from an earlier visit': last,
    'empty at an earlier visit': { state: 'empty', text: 'No open pull requests', asOf: NOW - 15 * MINUTE },
  };
}

/** A card to draw: `h` rows high, and as wide as `width` says, or with room for all; with `grows` in one column. */
export interface CardScenario {
  view: WidgetView;
  h: number;
  shape?: Body['kind'];
  width?: number;
  grows?: boolean;
}

const failedOver = (body: Body): WidgetView => ({ state: 'error', text: 'Could not read the pull requests', why: WHY, act: RETRY, last: readyOf(body) });

/** What is too much for a card, or too little. */
export const TIGHT_CARDS: Record<string, CardScenario> = {
  '12 rows in 5': { view: readyOf({ kind: 'rows', rows: manyRows(12) }, { count: '12 open', total: 12 }), h: 5 },
  '30 listed of at least 1,240': { view: readyOf({ kind: 'rows', rows: manyRows(30) }, { count: '1,240+ open', total: 1240, isLeast: true }), h: 5 },
  'failed over the last in 3': { view: failedOver({ kind: 'rows', rows: ROWS }), h: 3 },
  'tall rows in 3': { view: readyOf({ kind: 'rows', rows: TALL_ROWS }), h: 3 },
  'headings in 3': { view: readyOf({ kind: 'rows', rows: HEADED_ROWS }, { total: 3 }), h: 3 },
  'a text in 3': { view: readyOf({ kind: 'rows', rows: TEXT_ROWS }), h: 3 },
  'a title of 200 characters': { view: readyOf({ kind: 'rows', heading: LONG_TITLE, rows: manyRows(2, { text: LONG_TITLE, detail: LONG_TITLE }) }), h: 5 },
  'seven figures in a narrow 3': { shape: 'figures', view: readyOf({ kind: 'figures', figures: SEVEN_FIGURES }), h: 3, width: 260 },
  'seven figures in a narrow 5': { shape: 'figures', view: readyOf({ kind: 'figures', figures: SEVEN_FIGURES }), h: 5, width: 260 },
  'seven figures over rows': { view: readyOf({ kind: 'rows', figures: SEVEN_FIGURES, rows: ROWS }), h: 6, width: 400 },
  'figures that stay, with no room for a row': { view: readyOf({ kind: 'rows', figures: FIGURES, keepsFigures: true, rows: ROWS }), h: 3 },
  'pairs of columns in 3': { shape: 'bars', view: readyOf({ kind: 'bars', as: 'columns', bars: PAIRS, series: ['opened', 'closed'] }), h: 3 },
  'pairs of amounts': {
    shape: 'bars',
    h: 5,
    view: readyOf({ kind: 'bars', as: 'columns', series: ['in', 'out'], bars: [{ key: 'a', label: 'Dec', share: 1, text: '$1,284', second: { share: 0.2, text: '$39' } }] }),
  },
  'bars in 3': { shape: 'bars', view: readyOf({ kind: 'bars', as: 'list', bars: BARS }), h: 3 },
  'no todos, and a field for one': { view: readyOf({ kind: 'rows', rows: [], addTodo: true, none: 'No open todos' }), h: 4 },
  'no todos in 2, and a field for one': { view: readyOf({ kind: 'rows', rows: [], addTodo: true, none: 'No open todos' }), h: 2 },
  'one at work, and one that says nothing': {
    view: readyOf({
      kind: 'rows',
      rows: [
        { key: 's', icon: 'session', tone: 'busy', text: 'Payment service' },
        { key: 'r', icon: 'dot', text: 'nightly', state: 'no runs' },
        { key: 'd', icon: 'dot', tone: 'busy', text: 'build' },
      ],
    }),
    h: 5,
  },
  'a part failed, with no reason and nothing to do': { view: readyOf({ kind: 'rows', rows: ROWS.slice(0, 1) }, { trouble: { text: '1 of 3 repositories could not be read' } }), h: 5 },
  'a long reason': { view: { state: 'error', text: LONG_TITLE, why: `${WHY}\n${LONG_TITLE}`, act: RETRY }, h: 5 },
};

const LOW: Body = { kind: 'figures', figures: LOW_FIGURES };

/** The cards two rows high: one line under the title. */
export const LOW_CARDS: Record<string, CardScenario> = {
  ...Object.fromEntries(Object.entries(statesOf(LOW)).map(([state, view]) => [state, { shape: 'figures' as const, view, h: 2 }])),
  'seven figures in a narrow one': { shape: 'figures', view: readyOf({ kind: 'figures', figures: SEVEN_FIGURES }), h: 2, width: 260 },
  'one row': { view: readyOf({ kind: 'rows', rows: ROWS.slice(0, 1) }, { count: '1 open' }), h: 2 },
  'four rows': { view: readyOf({ kind: 'rows', rows: ROWS }), h: 2 },
  'rows being read': { view: { state: 'loading' }, h: 2 },
  'a text': { shape: 'text', view: readyOf({ kind: 'text', lines: [{ text: LONG_TITLE }] }, { count: '' }), h: 2 },
  'off, at length': { view: { state: 'off', text: LONG_TITLE, act: { label: 'Turn on', action: { op: 'turn-on', what: 'factory' } } }, h: 2 },
  'a part failed, with nothing to do': { shape: 'figures', view: readyOf(LOW, { trouble: { text: '1 of 3 repositories could not be read' } }), h: 2 },
};

/** The cards in one column, as high as what they show. */
export const COLUMN_CARDS: Record<string, CardScenario> = {
  ...Object.fromEntries(
    Object.entries(statesOf({ kind: 'rows', rows: ROWS }))
      .filter(([state]) => ['reading', 'ready', 'empty', 'empty at an earlier visit', 'failed over the last'].includes(state))
      .map(([state, view]) => [state, { view, h: 5, grows: true }]),
  ),
  'empty, with something to do': { view: { state: 'empty', text: 'No open todos', act: { label: 'Add one', action: OPEN } }, h: 4, grows: true },
  'seven figures': { shape: 'figures', view: readyOf({ kind: 'figures', figures: SEVEN_FIGURES }), h: 2, width: 260, grows: true },
  'figures with names': { shape: 'figures', view: readyOf({ kind: 'figures', figures: NAMED_FIGURES }), h: 5, width: 260, grows: true },
};

export const readyAnswer = <T>(value: T, readAt = NOW): SourceAnswer<T> => ({ state: 'ready', value, readAt });

export function planOf(done: number, open: number, title = 'Checkout'): SourceData['plan'] {
  const items = Array.from({ length: done + open }, (_, index) => ({ id: `i${index}`, line: index + 2, text: `Step ${index + 1} of the checkout`, done: index < done }));
  const phase = { id: 'p1', line: 1, title, items, ticked: done, done: false, headingDone: null };
  return {
    store: 'db',
    plan: { phases: [phase], done: 0, total: 1, next: phase },
    todos: [],
    planPath: '',
    trackerPath: '',
    todosPath: '',
    hasPlan: true,
    hasTracker: false,
    hasTodos: false,
    closers: {},
    weeks: [],
    since: null,
  };
}
