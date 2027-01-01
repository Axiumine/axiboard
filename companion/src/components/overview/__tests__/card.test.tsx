// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { StyleSheet, type ViewStyle } from 'react-native';

import { CardScaleContext, cardScaleFor } from '@/overview/fit';
import { hearAlerts } from '@/overview/testing/page';
import { newScreen, type Screen } from '@/overview/testing/screen';
import type { WidgetId } from '@axiboard/shared/overview/catalog';
import { WIDGETS } from '@axiboard/shared/overview/registry';
import type { ReadyView, Row, WidgetView } from '@axiboard/shared/overview/types';
import type { RunAction } from '../bodies/parts';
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

type Shown = { id?: WidgetId; h?: number; width?: number; grows?: boolean; size?: number };
const card = (view: WidgetView, { id = 'prs', h = 5, width = 420, grows = false, size = 1 }: Shown = {}) =>
  screen.draw(
    <CardScaleContext.Provider value={cardScaleFor(size)}>
      <WidgetCard def={WIDGETS[id]} view={view} h={h} grows={grows} width={width} now={now} onAction={onAction} />
    </CardScaleContext.Provider>,
  );
const does = () => onAction.mock.calls.map(([action]) => action);

const rows = (...texts: string[]): Row[] => texts.map((text) => ({ key: text, icon: 'pull', text }));
const ready = (more: Partial<ReadyView> = {}): ReadyView => ({ state: 'ready', count: '2 open', body: { kind: 'rows', rows: rows('Add the cart', 'Fix the total') }, ...more });
const RETRY = { label: 'Retry', action: { op: 'read-again' as const, sources: ['pulls' as const] } };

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

describe('a card in each of its states', () => {
  it('says that it is being read, with its title and the way to its tab', async () => {
    await card({ state: 'loading' });
    expect(screen.labels()).toContain('Reading…');
    expect(screen.has('Pull requests')).toBe(true);
    await screen.tap('Open Pull requests');
    expect(does()).toEqual([{ op: 'open-tab', tab: 'git', view: 'pulls' }]);
  });

  it('shows its content, how many there are, and what is to know under it', async () => {
    await card(ready({ note: 'Only the last 30 days', opens: { op: 'open-tab', tab: 'git', view: 'gitlab-mrs' } }));
    expect(screen.texts()).toEqual(['Pull requests', '2 open', 'Open', 'Add the cart', 'Fix the total', 'Only the last 30 days']);
    await screen.tap('Open Pull requests');
    expect(does()).toEqual([{ op: 'open-tab', tab: 'git', view: 'gitlab-mrs' }]);
  });

  it.each([
    ['empty', { state: 'empty', text: 'No open pull requests', act: { label: 'New pull request', action: { op: 'new-pull-request' } } }],
    ['off', { state: 'off', text: 'The merge queue is off in this repository', act: { label: 'Turn it on', action: { op: 'turn-on', what: 'queue' } } }],
    ['not connected', { state: 'missing', text: 'GitHub is not connected', act: { label: 'Sign in', action: { op: 'sign-in', service: 'github' } } }],
  ] as const)('says that it is %s, with what can be done', async (_name, view) => {
    await card(view);
    expect(screen.texts()).toEqual(['Pull requests', 'Open', view.text, view.act.label]);
    await screen.tap(view.act.label);
    expect(does()).toEqual([view.act.action]);
  });

  it('says what it could not read and why, whole with a tap', async () => {
    const why = 'gh: the server answered 502 and then nothing for a long while';
    await card({ state: 'error', text: 'Could not read the pull requests', why, act: RETRY });
    expect(screen.texts()).toContain(why);
    await screen.tap('Retry');
    await screen.tap(`Could not read the pull requests. ${why}`);
    expect(alerts.texts()).toEqual([`Could not read the pull requests: ${why}`]);
    expect(does()).toEqual([RETRY.action]);
  });

  it('keeps what it had when it could not be read again, with its time', async () => {
    await card({ state: 'error', text: 'Could not read the pull requests', why: 'No connection', act: RETRY, last: ready({ asOf: now - 3_600_000 }) }, { h: 7 });
    // The time comes after a moment: mostly it is read again before that.
    expect(screen.texts()[1]).toBe('2 open');
    await screen.pass(300);
    expect(screen.texts()[1]).toMatch(/^2 open · as of \d{1,2}:00/);
    expect(screen.texts()).toEqual(expect.arrayContaining(['Add the cart', 'Fix the total', 'Could not read the pull requests', 'No connection', 'Retry']));
    await screen.tap('Could not read the pull requests. No connection');
    alerts.press('Retry');
    await screen.tap('Retry');
    expect(does()).toEqual([RETRY.action, RETRY.action]);
  });

  it('says that a part of it could not be read, over the parts that were', async () => {
    await card(ready({ trouble: { text: 'Could not read api', act: RETRY }, asOf: now - 3_600_000 }), { h: 7 });
    await screen.pass(300);
    expect(screen.texts()[1]).toMatch(/^2 open · some as of /);
    expect(screen.texts()).toEqual(expect.arrayContaining(['Add the cart', 'Could not read api', 'Retry']));
  });
});

describe('a card where there is little room', () => {
  it('two rows high, has what could not be read in its head, and a tap explains it', async () => {
    const last: ReadyView = { state: 'ready', body: { kind: 'figures', figures: [{ key: 'a', value: '3', label: 'need you' }] } };
    await card({ state: 'error', text: 'Could not read the factory', why: 'Busy', act: RETRY, last }, { id: 'factory', h: 2 });
    expect(screen.texts()).not.toContain('Could not read the factory');
    expect(screen.texts()).toContain('3');
    await screen.tap('Could not read the factory. Busy');
    expect(alerts.buttons()).toEqual(['Close', 'Retry']);
    alerts.press('Retry');
    expect(does()).toEqual([RETRY.action]);
  });

  it('two rows high and with nothing to show, has what can be done in its head', async () => {
    const act = { label: 'Turn it on', action: { op: 'turn-on' as const, what: 'factory' as const } };
    await card({ state: 'off', text: 'The factory is off', act }, { id: 'factory', h: 2 });
    expect(screen.texts()).toEqual(['Factory', 'Turn it on', 'Open', 'The factory is off']);
  });

  it('in one column, is one line when it is empty', async () => {
    await card({ state: 'empty', text: 'Nothing waits' }, { grows: true });
    expect(screen.texts()).toEqual(['Pull requests', 'Nothing waits', 'Open']);
    // With a text of twice the size there is no room beside the title: under it.
    await card({ state: 'empty', text: 'No open pull requests in these two repositories' }, { grows: true, width: 330, size: 2 });
    expect(screen.texts()).toEqual(['Pull requests', 'Open', 'No open pull requests in these two repositories']);
  });

  it('keeps a text that ends its line as far from the edge as its title', async () => {
    const heads = () => screen.all(({ props }) => StyleSheet.flatten(props.style as ViewStyle)?.height === 48 && StyleSheet.flatten(props.style as ViewStyle)?.paddingLeft === 12);
    const end = () => StyleSheet.flatten(heads()[0]?.props.style as ViewStyle)?.paddingRight;
    // “Needs you” is in no tab: nothing stands after its text.
    await card({ state: 'empty', text: 'Nothing needs you' }, { id: 'needs', grows: true });
    expect(end()).toBe(12);
    // A button has its own room around it.
    await card({ state: 'empty', text: 'Nothing waits' }, { grows: true });
    expect(end()).toBe(4);
  });

  it('reads whole a text that is cut, with a long press', async () => {
    const text = 'No pull request of this project was opened in the last thirty days, in any of its repositories, by you or by an agent';
    await card({ state: 'empty', text }, { width: 300 });
    await screen.longPress(text);
    expect(alerts.texts()).toEqual([`Pull requests: ${text}`]);
  });
});

it('tells how high it came out', async () => {
  const onHeight = jest.fn();
  await screen.draw(<WidgetCard def={WIDGETS.prs} view={ready()} h={5} grows width={420} now={now} onHeight={onHeight} onAction={onAction} />);
  await screen.does('Pull requests', 'onLayout', { nativeEvent: { layout: { height: 180 } } });
  expect(onHeight).toHaveBeenCalledWith(180);
});
