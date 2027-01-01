// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The content of the widgets as lines, their places on the board and where the keyboard is among them.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Body } from '@axiboard/shared/overview/types';
import type { WidgetInput } from '@axiboard/shared/overview/widget';
import { fitEntries, shapeFor, spotsOf, type Card, type Spot } from '../../../src/views/overview/board-layout';
import { byEntry, byPanel, placeOn } from '../../../src/views/overview/cursor';
import { bodyEntries, isSelectable, toneOf } from '../../../src/views/overview/entries';
import { ownRows } from '../../../src/views/overview/own';
import { panelOf, troubleEntries, type Panel } from '../../../src/views/overview/panel-model';

const texts = (body: Body): string[] => bodyEntries(body).map((entry) => entry.text);
const open = { op: 'new-session' } as const;

test('rows carry their mark, state, share and detail', () => {
  const entries = bodyEntries({
    kind: 'rows',
    heading: 'Now',
    addTodo: true,
    figures: [{ key: 'f', value: '3', label: 'open', tone: 'bad', open }],
    rows: [
      { key: 'h', isHeading: true, icon: 'dot', text: 'A heading' },
      { key: 'a', icon: 'branch', text: 'A branch', state: 'clean', meta: '2h', indent: 1, share: 0.5, detail: 'more', tone: 'good' },
      { key: 'b', icon: 'todo', text: 'Ticked', check: { done: true, action: open } },
      { key: 'c', icon: 'todo', text: 'Open', check: { done: false, action: open }, buttons: [{ label: 'Start', action: open }] },
    ],
  });
  assert.deepEqual(
    entries.map((entry) => entry.text.trim()),
    ['Now', '3 open', 'A heading', '⎇ A branch  clean  ████░░░░  2h', '[x] Ticked', '[ ] Open', '+ Add a todo'],
  );
  assert.deepEqual(
    entries.filter(isSelectable).map((entry) => entry.key),
    ['figure:f', 'b', 'c', 'add-todo'],
  );
  assert.equal(toneOf('warn'), 'warning');
  assert.equal(toneOf(undefined), undefined);
});

test('figures, bars, strips and texts', () => {
  assert.deepEqual(texts({ kind: 'rows', rows: [], none: 'Nothing' }), ['Nothing']);
  assert.deepEqual(texts({ kind: 'figures', figures: [{ key: 'f', value: '1', label: 'job' }] }), ['1 job']);
  const bars = texts({ kind: 'bars', as: 'columns', series: ['opened', 'closed'], bars: [{ key: 'w', label: 'Week', share: 1, text: '3', second: { share: 0.5, text: '1' } }] });
  assert.equal(bars[0], 'opened, then closed');
  assert.match(bars[1] ?? '', /^Week █+ 3 {2}█+░+ 1$/);
  assert.match(texts({ kind: 'bars', as: 'list', bars: [{ key: 'x', label: 'x', share: 0, text: 'none', tone: 'warn' }] })[0] ?? '', /^x ░+ none$/);
  const cells = [
    { key: '1', level: 0, title: 'a' },
    { key: '2', level: 4, title: 'b' },
    { key: '3', level: 1, tone: 'bad', title: 'c' },
    { key: '4', level: 1, tone: 'good', title: 'd' },
    { key: '5', level: 1, tone: 'warn', title: 'e' },
  ] as const;
  assert.deepEqual(texts({ kind: 'strip', rowsPerColumn: 2, caption: 'Days', cells: [...cells] }), ['·✗!', '█✓', 'Days']);
  assert.deepEqual(texts({ kind: 'text', lines: [{ text: 'A line', strong: true }] }), ['A line']);
  assert.deepEqual(texts({ kind: 'own' }), []);
});

const ready = <T>(value: T) => ({ state: 'ready' as const, value, readAt: Date.now() });
const asked = (sources: WidgetInput['sources']) => ({ sources, now: Date.now(), has: () => true });

test('the widgets that no shape draws are rows of their own', () => {
  const sources: WidgetInput['sources'] = {
    tree: ready({
      total: 2,
      archived: 0,
      tracks: 1,
      recent: [
        { sessionId: 's1', title: 'One', at: Date.now(), track: 'UI' },
        { sessionId: 's2', title: 'Two', at: null, track: null },
      ],
      squads: [],
      squadsTotal: 0,
      membersTotal: 0,
    }),
    graph: ready({ parts: [repo('a', 'one'), repo('b', 'two')] }),
    added: ready({ files: [{ path: 'added-files/a.txt', at: Date.now() }], total: 1 }),
  };
  assert.deepEqual(
    ownRows('tracks', asked(sources)).map((row) => row.text),
    ['UI', 'One', 'General', 'Two'],
  );
  assert.deepEqual(
    ownRows('graph', asked(sources)).map((row) => row.text),
    ['a', 'abcdef1 one', 'b', 'abcdef1 two'],
  );
  assert.deepEqual(
    ownRows('added', asked(sources)).map((row) => row.text),
    ['a.txt'],
  );
  assert.deepEqual(
    ownRows('actions', asked({})).map((row) => row.text),
    ['New session', 'Add todo', 'Commit…', 'Pull request…', 'Run task…'],
  );
  assert.deepEqual(ownRows('actions', { sources: {}, now: 0, has: () => false }), []);
  assert.deepEqual(
    ownRows('quicktodo', asked({})).map((row) => row.text),
    ['Add a todo'],
  );
  assert.deepEqual(ownRows('quicktodo', { sources: {}, now: 0, has: () => false }), []);
  assert.deepEqual(ownRows('unknown', asked({})), []);
  for (const id of ['tracks', 'graph', 'added']) assert.deepEqual(ownRows(id, asked({})), []);
  const empty = ownRows('added', asked({ added: { state: 'error', message: 'x', last: { value: { files: [], total: 0 }, readAt: 1 } } }));
  assert.equal(empty[0]?.text, 'No files yet: press a to add one');
  const single = ownRows('graph', asked({ graph: ready({ parts: [repo('a', 'one')] }) }));
  assert.deepEqual(
    single.map((row) => row.text),
    ['abcdef1 one'],
  );
  assert.deepEqual(ownRows('graph', asked({ graph: { state: 'error', message: 'x' } })), []);
});

function repo(name: string, subject: string) {
  const commit = { hash: 'abcdef1234567', parents: [], subject, author: 'Ann', at: Date.now(), refs: [{ kind: 'head' as const, name: 'main' }] };
  return { key: name, name, service: 'git' as const, repoPath: `/${name}`, items: [commit], total: 1, readAt: Date.now() };
}

test('a panel says it is loading, that it has nothing, or why it could not be read', () => {
  const loading = panelOf('tasks', asked({}));
  assert.deepEqual([loading.title, loading.entries.map((entry) => entry.text)], ['Tasks', ['Loading…']]);
  const empty = panelOf('tracks', asked({ tree: ready({ total: 0, archived: 0, tracks: 0, recent: [], squads: [], squadsTotal: 0, membersTotal: 0 }) }));
  assert.deepEqual(
    empty.entries.map((entry) => entry.text),
    ['No sessions yet', '▷ New session'],
  );
  const off = panelOf('tasks', asked({ tasks: { state: 'off', text: 'Turned off' } }));
  assert.deepEqual(
    off.entries.map((entry) => entry.text),
    ['Turned off'],
  );
  const failed = panelOf('tasks', asked({ tasks: ready({ tasks: [], unread: [{ folder: '/p', message: 'bad file' }] }) }));
  assert.deepEqual(
    failed.entries.map((entry) => entry.text),
    ['Could not read the tasks of p', 'bad file', '▷ Retry'],
  );
  assert.equal(failed.opens?.op, 'pick-task');
  const stale = panelOf('tracks', asked({ tree: { state: 'error', message: 'later', last: { value: { total: 1, archived: 0, tracks: 0, recent: [], squads: [], squadsTotal: 0, membersTotal: 0 }, readAt: Date.now() - 3_600_000 } } }));
  assert.match(stale.count, /as of/);
  assert.ok(stale.entries.some((entry) => entry.tone === 'danger'));
});

const panel = (id: Panel['id'], keys: string[]): Panel => ({ id, title: id, count: '', opens: null, entries: keys.map((key) => ({ key, text: key, open })) });

/** A panel of `lines` entries, at its place in the layout. */
const card = (id: Panel['id'], lines: number, [x, y, w, h]: readonly [number, number, number, number]): Card => ({
  id,
  panel: panel(
    id,
    Array.from({ length: lines }, (_, at) => String(at)),
  ),
  x,
  y,
  w,
  h,
});
const placed = (spots: readonly Spot[]) => spots.map(({ panel: one, left, top, width, height }) => [one.id, left, top, width, height]);

const CARDS = [card('note', 3, [0, 0, 6, 5]), card('tasks', 1, [6, 0, 6, 4]), card('plan', 20, [0, 5, 4, 3]), card('todos', 2, [4, 5, 4, 8]), card('kpi', 1, [0, 13, 12, 3])];

test('a wide terminal keeps the places and widths of the layout, and what is under comes up', () => {
  assert.deepEqual([40, 71, 72, 107, 108].map(shapeFor), ['one', 'one', 'two', 'two', 'grid']);
  assert.deepEqual(placed(spotsOf(CARDS, 120)), [
    ['note', 0, 0, 60, 5],
    ['tasks', 60, 0, 60, 3],
    ['plan', 0, 5, 40, 6],
    ['todos', 40, 5, 40, 4],
    ['kpi', 0, 11, 120, 3],
  ]);
});

test('with less room two stand side by side, and with none each is under the other, whole', () => {
  // The two of a row may be as high as the higher of their places.
  assert.deepEqual(placed(spotsOf(CARDS, 80)), [
    ['note', 0, 0, 40, 5],
    ['tasks', 40, 0, 40, 3],
    ['plan', 0, 5, 40, 16],
    ['todos', 40, 5, 40, 4],
    ['kpi', 0, 21, 80, 3],
  ]);
  assert.deepEqual(
    spotsOf(CARDS, 40).map(({ top, height }) => [top, height]),
    [
      [0, 5],
      [5, 3],
      [8, 22],
      [30, 4],
      [34, 3],
    ],
  );
});

test('a panel with more lines than its place keeps the selected one and counts the others', () => {
  const entries = [
    { key: 'a', text: 'a' },
    { key: 'b', text: 'b', detail: 'two lines' },
    { key: 'c', text: 'c' },
    { key: 'd', text: 'd' },
  ];
  const keys = (selected: string | null, lines: number): string[] => fitEntries(entries, selected, lines).map((entry) => entry.text);
  assert.deepEqual(keys(null, 5), ['a', 'b', 'c', 'd']);
  assert.deepEqual(keys(null, 4), ['a', 'b', '+2 more']);
  assert.deepEqual(keys('d', 4), ['c', 'd', '+2 more']);
  assert.deepEqual(keys('b', 2), ['b', '+3 more']);
});

test('the cursor walks over the panels', () => {
  const panels = [panel('note', ['1', '2', '3']), panel('tasks', ['4']), panel('plan', [])];
  assert.equal(placeOn([], null), null);
  const first = placeOn(panels, null);
  assert.deepEqual(first, { panel: 'note', entry: '1' });
  assert.deepEqual(placeOn(panels, { panel: 'gone', entry: 'x' }), first);
  assert.deepEqual(placeOn(panels, { panel: 'plan', entry: null }), { panel: 'plan', entry: null });
  assert.deepEqual(byPanel(panels, { panel: 'note', entry: '1' }, -1), { panel: 'plan', entry: null });
  assert.deepEqual(byEntry(panels, { panel: 'note', entry: '1' }, 1), { panel: 'note', entry: '2' });
  assert.deepEqual(byEntry(panels, { panel: 'note', entry: '3' }, 1), { panel: 'tasks', entry: '4' });
  assert.deepEqual(byEntry(panels, { panel: 'tasks', entry: '4' }, -1), { panel: 'note', entry: '3' });
  const lost = { panel: 'gone', entry: null };
  assert.deepEqual(byEntry([], lost, 1), lost);
  assert.deepEqual(byPanel([], lost, 1), lost);
});

test('a widget with a note says it, and a trouble says only what it has', () => {
  const paths = { planPath: '/p/plan.md', trackerPath: '/p/plan-tracker.md', todosPath: '/p/todos.md', hasPlan: true, hasTracker: true, hasTodos: true };
  const plan = ready({ ...paths, store: 'files' as const, plan: { phases: [], done: 0, total: 0, next: null }, todos: [{ line: 1, text: 'In the file', done: false }], closers: {}, weeks: [], since: null });
  const todos = panelOf('todos', asked({ plan }));
  assert.ok(todos.entries.some((entry) => entry.text.startsWith('Read only')));
  assert.deepEqual(
    troubleEntries({ text: 'Broken' }, true).map((entry) => entry.text),
    ['Broken'],
  );
  assert.deepEqual(
    troubleEntries({ text: 'Broken', why: 'a\nb' }, false).map((entry) => entry.text),
    ['Broken'],
  );
});
