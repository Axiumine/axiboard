// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { show, unmountAll } from '@/agents/testing/desktop';
import { ViewSheet } from '@/components/sessions/ViewSheet';
import { patchViewPrefs, viewPrefsFrom, type ViewPatch } from '@/sessions/list-prefs';

// "Filter & view": what each control asks to change.

let mockKnows = false;
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('@/session-extras/list', () => ({ useKnowsPullRequests: () => mockKnows }));
jest.mock('../../Sheet', () => ({
  Sheet: ({ children, onClose }: { children?: React.ReactNode; onClose: () => void }) => {
    const react = jest.requireActual<typeof import('react')>('react');
    return react.createElement(react.Fragment, null, react.createElement('close', { accessibilityLabel: 'close', onPress: onClose }), children);
  },
}));

const onChange = jest.fn<(patch: ViewPatch) => void>();
const onClose = jest.fn();
type Props = React.ComponentProps<typeof ViewSheet>;

const shop = { label: 'Fernwood Shop', place: { kind: 'project' as const, id: 'p' } };
const folder = (path: string) => ({ label: path, place: { kind: 'folder' as const, path } });

const sheet = (patch: ViewPatch = {}, over: Partial<Props> = {}) =>
  createElement(ViewSheet, { visible: true, view: patchViewPrefs(viewPrefsFrom(undefined), patch, 'all'), onChange, onClose, inProject: false, clis: ['claude', 'codex'], places: { projects: [shop], folders: [folder('/demo/api')] }, agents: null, windows: true, choosesGroups: true, ...over });
const render = (patch?: ViewPatch, over?: Partial<Props>) => show(sheet(patch, over));
type Screen = Awaited<ReturnType<typeof render>>;
const press = async (screen: Screen, label: string) => expect(await pressText(screen, label)).toBe(true);
const byLabel = (screen: Screen, label: string) => screen.container.queryAll((node) => node.props.accessibilityLabel === label)[0];
const last = () => onChange.mock.calls.at(-1)?.[0];

beforeEach(() => {
  mockKnows = false;
  onChange.mockClear();
  onClose.mockClear();
});
afterEach(unmountAll);

describe('searching in messages', () => {
  it('turns on, and then offers which messages and how many, within the limits', async () => {
    const screen = await render();
    expect(textsOf(screen)).not.toContain('Which messages');
    await press(screen, 'Search in messages');
    expect(last()).toEqual({ search: { inMessages: true } });
    await screen.again(sheet({ search: { inMessages: true, which: 'first', n: 1 } }));
    expect(await pressLabel(screen, 'One message fewer')).toBe(false);
    expect(await pressLabel(screen, 'One message more')).toBe(true);
    expect(last()).toEqual({ search: { n: 2 } });
    await screen.again(sheet({ search: { inMessages: true, which: 'last', n: 20 } }));
    expect(await pressLabel(screen, 'One message more')).toBe(false);
    expect(await pressLabel(screen, 'One message fewer')).toBe(true);
    expect(last()).toEqual({ search: { n: 19 } });
    await screen.again(sheet({ search: { inMessages: true, which: 'all' } }));
    expect(textsOf(screen)).not.toContain('How many messages');
  });

  it('asks which ones', async () => {
    const screen = await render({ search: { inMessages: true, which: 'all' } });
    const chips = screen.container.queryAll((node) => node.props.accessibilityRole === 'radio' && /last/i.test(String(node.props.accessibilityLabel)));
    await pressText(screen, String(chips[0].props.accessibilityLabel));
    expect(last()).toEqual({ search: { which: 'last' } });
  });

  it('says so when the computer searches them all', async () => {
    const screen = await render({ search: { inMessages: true } }, { windows: false });
    expect(textsOf(screen)).toContain('This computer searches all messages.');
    expect(textsOf(screen)).not.toContain('Which messages');
  });
});

describe('which sessions', () => {
  it('includes the closed ones, then lets the archived show', async () => {
    const screen = await render();
    expect(await pressText(screen, 'Show archived')).toBe(false);
    await press(screen, 'Include closed');
    expect(last()).toEqual({ includeClosed: true });
    await screen.again(sheet({ includeClosed: true }));
    await press(screen, 'Show archived');
    expect(last()).toEqual({ showArchived: true });
  });

  it('keeps the closed ones in while only those not running are asked', async () => {
    const screen = await render({ filters: { status: 'stopped' } });
    expect(await pressText(screen, 'Include closed')).toBe(false);
    expect(textsOf(screen)).toContain('The “Closed” status lists closed sessions');
  });

  it('adds and takes off a CLI', async () => {
    const screen = await render();
    await press(screen, 'Codex');
    expect(last()).toEqual({ filters: { clis: ['codex'] } });
    await screen.again(sheet({ filters: { clis: ['codex'] } }));
    await press(screen, 'Codex');
    expect(last()).toEqual({ filters: { clis: [] } });
  });

  it('asks for a status, a pin state and a period', async () => {
    const screen = await render();
    const radios = screen.container.queryAll((node) => node.props.accessibilityRole === 'radio').map((node) => String(node.props.accessibilityLabel));
    for (const label of radios) await pressText(screen, label);
    const keys = onChange.mock.calls.flatMap(([patch]) => Object.keys(patch.filters ?? {}));
    expect(new Set(keys)).toEqual(new Set(['status', 'pinned', 'period']));
    expect(onChange.mock.calls.some(([patch]) => !!patch.sort?.by)).toBe(true);
    expect(onChange.mock.calls.some(([patch]) => !!patch.group?.by)).toBe(true);
  });

  it('reverses the order both ways', async () => {
    const screen = await render();
    await press(screen, 'Reverse order');
    expect(last()).toEqual({ sort: { dir: 'asc' } });
    await screen.again(sheet({ sort: { dir: 'asc' } }));
    await press(screen, 'Reverse order');
    expect(last()).toEqual({ sort: { dir: 'desc' } });
  });
});

describe('a finger on a control', () => {
  it('is marked on every one that can be pressed', async () => {
    const screen = await render({ includeClosed: true, search: { inMessages: true, which: 'last', n: 5 } });
    await press(screen, 'All places');
    type Fiber = { memoizedProps?: { style?: unknown }; return: Fiber | null };
    const styles = new Set<(state: { pressed: boolean }) => unknown>();
    for (const node of screen.container.queryAll((n) => n.type === 'Text')) {
      let at = node.unstable_fiber as unknown as Fiber | null;
      while (at && typeof at.memoizedProps?.style !== 'function') at = at.return;
      if (at) styles.add(at.memoizedProps!.style as (state: { pressed: boolean }) => unknown);
    }
    for (const label of ['One message fewer', 'One message more']) {
      let at = byLabel(screen, label).unstable_fiber as unknown as Fiber | null;
      while (at && typeof at.memoizedProps?.style !== 'function') at = at.return;
      styles.add(at!.memoizedProps!.style as (state: { pressed: boolean }) => unknown);
    }
    expect(styles.size).toBeGreaterThan(10);
    for (const style of styles) expect(JSON.stringify(style({ pressed: true }))).not.toBe(JSON.stringify(style({ pressed: false })));
  });
});

describe('the place', () => {
  it('opens to the projects and the folders, and closes once one is chosen', async () => {
    const screen = await render();
    expect(byLabel(screen, 'Place: All places')).toBeDefined();
    await press(screen, 'All places');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Projects', 'Folders', 'Fernwood Shop', '/demo/api']));
    await press(screen, 'Fernwood Shop');
    expect(last()).toEqual({ filters: { place: shop.place } });
    expect(textsOf(screen)).not.toContain('Folders');
    await press(screen, 'All places');
    await press(screen, '/demo/api');
    expect(last()).toEqual({ filters: { place: folder('/demo/api').place } });
  });

  it('names the chosen one, and goes back to all', async () => {
    const screen = await render({ filters: { place: shop.place } });
    await press(screen, 'Fernwood Shop');
    const all = screen.container.queryAll((node) => node.type === 'Text' && node.children.join('') === 'All places');
    expect(all).toHaveLength(1);
    await press(screen, 'All places');
    expect(last()).toEqual({ filters: { place: null } });
  });

  it('says a place that holds nothing any more is chosen', async () => {
    expect(byLabel(await render({ filters: { place: folder('/demo/gone').place } }), 'Place: Chosen')).toBeDefined();
  });

  it('has no heading for what there is none of', async () => {
    const screen = await render({}, { places: { projects: [], folders: [] } });
    await press(screen, 'All places');
    expect(textsOf(screen)).not.toContain('Projects');
    expect(textsOf(screen)).not.toContain('Folders');
  });

  it('is a folder of the project, offered only when it has more than one', async () => {
    expect(textsOf(await render({}, { inProject: true }))).not.toContain('All folders');
    await unmountAll();
    const screen = await render({}, { inProject: true, places: { projects: [shop], folders: [folder('/demo/shop'), folder('/demo/shop/web')] } });
    await press(screen, 'All folders');
    expect(textsOf(screen)).not.toContain('Projects');
    expect(textsOf(screen)).toContain('/demo/shop/web');
  });

  it('is closed again when the sheet closes', async () => {
    const screen = await render();
    await press(screen, 'All places');
    await act(async () => (byLabel(screen, 'close').props.onPress as () => void)());
    expect(onClose).toHaveBeenCalled();
    expect(textsOf(screen)).not.toContain('Folders');
  });
});
