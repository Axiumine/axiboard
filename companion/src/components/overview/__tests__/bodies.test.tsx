// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { StyleSheet, type TextStyle } from 'react-native';

import { CardScaleContext, cardScaleFor } from '@/overview/fit';
import { hearAlerts } from '@/overview/testing/page';
import { newScreen, type Screen } from '@/overview/testing/screen';
import type { WidgetId } from '@axiboard/shared/overview/catalog';
import { WIDGETS } from '@axiboard/shared/overview/registry';
import type { Action, Bar, Body, Figure, ReadyView, Row } from '@axiboard/shared/overview/types';
import type { RunAction } from '../bodies/parts';
import { FieldName } from '../bodies/TodoField';
import { WidgetCard } from '../WidgetCard';

jest.mock('@/store/connection', () => jest.requireActual('@/overview/testing/fake-connection'));
jest.mock('react-native-keyboard-controller', () => jest.requireActual('react-native-keyboard-controller/jest'));
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/layout/bottomInset', () => ({ useWindowInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }) }));

/** Each test is on the day after: a press knows the one before it by the clock. */
let now = Date.parse('2026-05-04T10:00:00Z');
let screen: Screen;
let alerts: ReturnType<typeof hearAlerts>;
let onAction: jest.Mock<RunAction>;

type Shown = { id?: WidgetId; h?: number; width?: number; grows?: boolean; field?: string; size?: number } & Partial<Omit<ReadyView, 'state' | 'body'>>;
const show = (body: Body, { id = 'needs', h = 5, width = 420, grows = false, field = 'p:needs', size = 1, ...view }: Shown = {}) =>
  screen.draw(
    <CardScaleContext.Provider value={cardScaleFor(size)}>
      <FieldName value={field}>
        <WidgetCard def={WIDGETS[id]} view={{ state: 'ready', body, ...view }} h={h} grows={grows} width={width} now={now} onAction={onAction} />
      </FieldName>
    </CardScaleContext.Provider>,
  );
const styleOf = (node: ReturnType<Screen['find']> | null) => StyleSheet.flatten(node?.props.style as TextStyle) ?? {};
const does = () => onAction.mock.calls.map(([action]) => action);
const inCard = () => screen.texts().slice(1);

const openSession = (id: string): Action => ({ op: 'open-session', id });
const row = (text: string, more: Partial<Row> = {}): Row => ({ key: text, icon: 'session', text, ...more });
const rowsBody = (rows: Row[], more: object = {}): Body => ({ kind: 'rows', rows, ...more });
/** The next action ends when this is called. */
function holdAction(): (isDone: boolean) => Promise<void> {
  let end = (_isDone: boolean) => {};
  onAction.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        end = resolve;
      }),
  );
  return async (isDone) => {
    end(isDone);
    await screen.pass(0);
  };
}

beforeEach(() => {
  now += 86_400_000;
  jest.useFakeTimers({ now });
  screen = newScreen();
  alerts = hearAlerts();
  onAction = jest.fn<RunAction>(async () => true);
});

afterEach(async () => {
  await screen.clear();
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('rows', () => {
  it('are whole, and what has no room is counted in a line that opens the tab', async () => {
    const many = Array.from({ length: 9 }, (_, i) => row(`Session ${i + 1}`, { open: openSession(`s${i + 1}`) }));
    // The room of five rows of the grid is of four lines of 48.
    await show(rowsBody(many), { opens: { op: 'open-tab', tab: 'session' }, total: 30 });
    expect(inCard()).toEqual(['Open', 'Session 1', 'Session 2', 'Session 3', '+27 more']);
    await screen.tap('Session 2');
    await screen.tap('+27 more: open Needs you');
    expect(does()).toEqual([openSession('s2'), { op: 'open-tab', tab: 'session' }]);
    await show(rowsBody(many), { isLeast: true, h: 3 });
    expect(inCard()).toEqual(['Session 1', 'At least 8 more']);
    // Nowhere to open them: only said.
    expect(screen.can('At least 8 more')).toBe(false);
  });

  it('say all of what a narrow card leaves out, to a screen reader and to a long press', async () => {
    const pull = row('Add the cart', { detail: 'by ann', state: 'approved', meta: '2h', open: openSession('s1') });
    await show(rowsBody([pull, row('Only read', { detail: 'by bob' })]), { width: 620 });
    expect(inCard()).toEqual(['Add the cart', 'by ann', 'approved', '2h', 'Only read', 'by bob']);
    await show(rowsBody([pull, row('Only read', { detail: 'by bob' })]), { width: 300 });
    expect(inCard()).toEqual(['Add the cart', 'approved', 'Only read']);
    for (const all of ['Add the cart · approved · by ann · 2h', 'Only read · by bob']) await screen.longPress(all);
    expect(alerts.texts()).toEqual(['Needs you: Add the cart · approved · by ann · 2h', 'Needs you: Only read · by bob']);
    expect(does()).toEqual([]);
  });

  it('run their buttons with the question to ask before, beside the text or under it in a narrow card', async () => {
    const asks = row('api: main', {
      detail: 'npm test failed',
      buttons: [
        { label: 'Retry', action: { op: 'queue', do: 'retry', entryId: 'q' } },
        { label: 'Fixer', action: { op: 'queue', do: 'start-fixer', entryId: 'q' }, confirm: 'Start a fixer?' },
      ],
    });
    for (const width of [620, 300]) {
      await show(rowsBody([asks]), { width });
      expect(inCard()).toEqual(['api: main', 'npm test failed', 'Retry', 'Fixer']);
      await screen.tap('Fixer: api: main');
      expect(onAction).toHaveBeenLastCalledWith({ op: 'queue', do: 'start-fixer', entryId: 'q' }, { label: 'Fixer', confirm: 'Start a fixer?' });
    }
  });

  it('leave room for their name beside a long meta, with a large text', async () => {
    await show(rowsBody([row('Search index rebuild', { detail: 'asks for a permission', meta: 'Sessions · 9m' })], { lines: 2 }), { size: 2 });
    expect(styleOf(screen.find('Sessions · 9m')).maxWidth).toBe('55%');
  });

  it('do once what is pressed twice', async () => {
    const end = holdAction();
    await show(rowsBody([row('One', { buttons: [{ label: 'Restart', action: openSession('one') }] }), row('Two', { open: openSession('two') })]));
    await screen.tap('Restart: One');
    // The second tap of a double tap, on what slid under the finger.
    await screen.press('Two');
    // Later, while the first is on its way.
    await screen.tap('Restart: One');
    expect(does()).toEqual([openSession('one')]);
    expect(screen.find('Restart: One').props).toMatchObject({ accessibilityState: expect.objectContaining({ busy: true, disabled: true }) });
    await end(true);
    await screen.tap('Restart: One');
    expect(does()).toEqual([openSession('one'), openSession('one')]);
  });

  it('tick at once, and go back when it was not done', async () => {
    const tick: Action = { op: 'set-plan-item', id: 'i1', done: true };
    const item = row('Write the guide', { check: { done: false, action: tick }, open: { op: 'open-tab', tab: 'todos' } });
    await show(rowsBody([item]));
    const isChecked = () => (screen.all(({ props }) => props.accessibilityRole === 'checkbox')[0]?.props.accessibilityState as { checked: boolean }).checked;
    const press = async () => {
      await screen.pass(400);
      await screen.does('Write the guide', 'onPress');
    };
    expect(isChecked()).toBe(false);
    const end = holdAction();
    await press();
    expect(isChecked()).toBe(true);
    await press();
    expect(does()).toEqual([tick]);
    // The plan is read again meanwhile, still as it was.
    await show(rowsBody([{ ...item }]));
    expect(isChecked()).toBe(true);
    await end(false);
    expect(isChecked()).toBe(false);
  });

  it('take an answer to a question only once it has been there for a moment', async () => {
    const yes = (id: string): Action => ({ op: 'answer-confirmation', id, yes: true });
    const question = (id: string) => row(`Question ${id}`, { detail: 'npm publish', buttons: [{ label: 'Allow', action: yes(id) }] });
    await show(rowsBody([question('1'), question('2')]));
    await screen.tap('Allow: Question 1');
    expect(does()).toEqual([]);
    await screen.pass(1000);
    await screen.tap('Allow: Question 1');
    expect(does()).toEqual([yes('1')]);
    // The first is answered, and the second slides under the finger.
    await show(rowsBody([question('2')]));
    await screen.tap('Allow: Question 2');
    expect(does()).toHaveLength(1);
    await screen.pass(1000);
    await screen.tap('Allow: Question 2');
    expect(does()).toEqual([yes('1'), yes('2')]);
  });

  it('come with their heading and their figures, which give way to them', async () => {
    const body = rowsBody([row('One'), row('Two')], { heading: 'Phase 2: the cart', figures: [{ key: 'n', value: '4', label: 'left' }] });
    await show(body, { h: 6 });
    expect(inCard()).toEqual(['4', 'left', 'Phase 2: the cart', 'One', 'Two']);
    await show(body, { h: 4 });
    expect(inCard()).not.toContain('left');
    expect(inCard()).toContain('One');
  });
});

describe('the field for a new todo', () => {
  const field = () => screen.find('Add a todo');
  const write = (text: string) => screen.does('Add a todo', 'onChangeText', text);
  const submit = () => screen.does('Add a todo', 'onSubmitEditing');
  const NONE = rowsBody([], { addTodo: true, none: 'No open todos' });

  it('adds it with Enter, and is empty again only when it was added', async () => {
    await show(NONE);
    expect(inCard()).toContain('No open todos');
    await submit();
    await write('   ');
    await submit();
    expect(does()).toEqual([]);
    await write(' Write the guide ');
    onAction.mockResolvedValueOnce(false);
    await submit();
    expect(does()).toEqual([{ op: 'add-todo', text: 'Write the guide' }]);
    expect(field().props.value).toBe(' Write the guide ');
    await submit();
    expect(field().props.value).toBe('');
  });

  it('keeps what is written while another is added, and what is there when the card goes', async () => {
    await show(NONE);
    const end = holdAction();
    await write('One');
    await submit();
    await write('One Two');
    await submit();
    expect(does()).toHaveLength(1);
    await end(true);
    expect(field().props.value).toBe('Two');
    await show(NONE, { field: 'q:needs' });
    expect(field().props.value).toBe('');
    await show(NONE);
    expect(field().props.value).toBe('Two');
    await write('');
  });
});

describe('figures', () => {
  const figure = (key: string, more: Partial<Figure> = {}): Figure => ({ key, value: key, label: 'waiting for you', ...more });
  const MANY = ['1', '2', '3', '4', '5', '6', '7', '8'].map((key) => figure(key, { open: openSession(key) }));

  it('that have no place are behind the last one: in a sheet, or in the tab of the widget', async () => {
    await show({ kind: 'figures', figures: [...MANY.slice(0, 7), figure('8', { hint: 'since Monday' })] }, { h: 3 });
    const more = screen.labels().find((label) => label.startsWith('+')) as string;
    const rest = Number(/\d+/.exec(more)?.[0]);
    expect(rest).toBeGreaterThan(1);
    expect(inCard()).toHaveLength(2 * (8 - rest + 1));
    await screen.tap(more);
    expect(inCard()).toEqual(expect.arrayContaining(['7 waiting for you', '8 waiting for you', 'since Monday', 'Close']));
    // One that opens nothing.
    expect(screen.can('8 waiting for you')).toBe(false);
    await screen.tap('7 waiting for you');
    expect(does()).toEqual([openSession('7')]);
    expect(screen.has('Close')).toBe(false);

    await show({ kind: 'figures', figures: MANY }, { id: 'nextstep', h: 3 });
    await screen.tap(screen.labels().find((label) => label.startsWith('+')) as string);
    expect(does()).toHaveLength(2);
    expect(screen.has('7 waiting for you')).toBe(false);
  });

  it('are all there in one column, and each says what is good to know of it', async () => {
    await show({ kind: 'figures', figures: [...MANY, figure('9', { hint: 'since Monday' })] }, { h: 3, grows: true, width: 340 });
    expect(inCard().filter((text) => text === 'waiting for you')).toHaveLength(9);
    await screen.longPress('9 waiting for you. since Monday');
    expect(alerts.texts()).toEqual(['Needs you: 9 waiting for you. since Monday']);
    await screen.tap('3 waiting for you');
    expect(does()).toEqual([openSession('3')]);
  });

  it('have the first of what they count under them, by name, in a high card', async () => {
    const working = figure('2', {
      label: 'working',
      items: [
        { key: 'a', text: 'Cart', open: openSession('a') },
        { key: 'b', text: 'Total', open: openSession('b') },
      ],
    });
    await show({ kind: 'figures', figures: [working, figure('0', { label: 'idle' })] }, { h: 6 });
    expect(inCard()).toEqual(['2', 'working', 'Cart', 'Total', '0', 'idle']);
    await screen.tap('Total');
    expect(does()).toEqual([openSession('b')]);
  });
});

describe('bars', () => {
  const bar = (label: string, share: number, more: Partial<Bar> = {}): Bar => ({ key: label, label, share, text: `$${share * 100}`, ...more });

  it('are a list, each with its text, or as high as a finger needs when they are pressed', async () => {
    const bars = [bar('opus', 1, { open: openSession('opus') }), bar('sonnet', 0.5), bar('haiku', 0.1), bar('gpt', 0.05), bar('glm', 0.01)];
    await show({ kind: 'bars', as: 'list', bars });
    expect(inCard()).toEqual(['opus', '$100', 'sonnet', '$50', 'haiku', '$10', '+2 more']);
    await screen.tap('opus: $100');
    await screen.longPress('opus: $100');
    expect(does()).toEqual([openSession('opus')]);
    expect(alerts.texts()).toEqual(['Needs you: opus: $100']);
  });

  it('are columns, with the text of the highest and of the last in sight and every one read out', async () => {
    const bars = [bar('1 Dec', 0.2), bar('8 Dec', 1), bar('15 Dec', 0.4), bar('22 Dec', 0.6, { title: 'Week of 22 Dec: $60' })];
    await show({ kind: 'bars', as: 'columns', bars });
    expect(inCard()).toEqual(['1 Dec', '$100', '8 Dec', '15 Dec', '$60', '22 Dec']);
    expect(screen.labels()).toEqual(expect.arrayContaining(['1 Dec: $20', '15 Dec: $40', 'Week of 22 Dec: $60']));
  });

  it('are two for each label, with the name of each over them where there is room', async () => {
    const bars = [bar('1 Dec', 0.2, { text: '2', second: { share: 1, text: '9' } }), bar('8 Dec', 0.4, { text: '4', second: { share: 0.1, text: '1' } })];
    const body: Body = { kind: 'bars', as: 'columns', bars, series: ['Opened', 'Closed'] };
    await show(body, { h: 5 });
    expect(inCard()).toEqual(['Opened', 'Closed', '2', '9', '1 Dec', '4', '1', '8 Dec']);
    await show(body, { h: 3 });
    expect(inCard()).not.toContain('Opened');
  });

  it('have the names of their two columns whole with a large text', async () => {
    const bars = [bar('1 Dec', 0.2, { text: '2', second: { share: 1, text: '9' } })];
    const heights = [];
    for (const size of [1, 2]) {
      await show({ kind: 'bars', as: 'columns', bars, series: ['Opened', 'Closed'] }, { h: 5, size });
      heights.push(styleOf(screen.find('Opened').parent).height);
    }
    expect(heights).toEqual([20, cardScaleFor(2).line(20)]);
  });
});

describe('a strip', () => {
  const cells = (count: number) => Array.from({ length: count }, (_, i) => ({ key: `${i}`, level: 2 as const, tone: 'good' as const, title: `Run ${i}: passed`, open: { op: 'open-run' as const, repoPath: '/work/shop', runId: i } }));

  it('has a press for each cell a finger can take', async () => {
    await show({ kind: 'strip', rowsPerColumn: 1, caption: '8 of 8 passed', cells: cells(8) });
    await screen.tap('Run 5: passed');
    expect(does()).toEqual([{ op: 'open-run', repoPath: '/work/shop', runId: 5 }]);
    expect(inCard()).toEqual(['8 of 8 passed']);
  });

  it('is one press when they are narrower than 24, with a list of them, the last first', async () => {
    await show({ kind: 'strip', rowsPerColumn: 1, caption: '20 of 20 passed', cells: cells(20) }, { id: 'cihealth' });
    expect(screen.has('Run 5: passed')).toBe(false);
    await screen.tap('CI health: the last 20, one by one');
    expect(
      inCard()
        .filter((text) => text.startsWith('Run '))
        .slice(0, 2),
    ).toEqual(['Run 19: passed', 'Run 18: passed']);
    await screen.tap('Run 18: passed');
    expect(does()).toEqual([{ op: 'open-run', repoPath: '/work/shop', runId: 18 }]);
  });

  it('is a picture told by its caption when it has many lines, and the caption alone where they would be dots', async () => {
    const heat: Body = { kind: 'strip', rowsPerColumn: 7, caption: '120 commits in 30 weeks', cells: cells(210) };
    const squares = () =>
      screen.all(({ props }) => {
        const { width, height } = Object.assign({}, ...[props.style].flat(3).filter(Boolean)) as { width?: number; height?: number };
        return width !== undefined && width === height && width < 20;
      }).length;
    await show(heat, { width: 560 });
    expect(squares()).toBe(210);
    await show(heat, { width: 150 });
    expect(squares()).toBe(0);
    expect(inCard()).toEqual(['120 commits in 30 weeks']);
  });
});

it('shows a text as far as its last whole line, and all of it with a long press', async () => {
  const lines = [{ text: 'Brief', strong: true }, ...Array.from({ length: 12 }, (_, i) => ({ text: `Line ${i}` }))];
  await show({ kind: 'text', lines }, { h: 4 });
  const all = lines.map(({ text }) => text).join('\n');
  const [text] = screen.all(({ type, props }) => type === 'Text' && props.numberOfLines !== undefined && props.numberOfLines !== 1);
  // 156 of room, in lines of 21.
  expect(text?.props.numberOfLines).toBe(7);
  await screen.longPress(all);
  expect(alerts.texts()).toEqual([`Needs you: ${all}`]);
});
