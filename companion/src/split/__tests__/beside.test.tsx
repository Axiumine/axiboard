// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, createElement } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { pressLabel } from '@/activity/testing/press';
import { desktop, hook, newDesktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { SideBySide } from '@/components/session/SideBySide';
import { useBeside, useFitsBeside } from '../useBeside';

let mockHinge: { x: number; width: number } | null = { x: 540, width: 34 };
let mockDuo = true;
let mockWidth = 1114;
jest.mock('@/layout/hinge', () => ({ useHinge: () => mockHinge, isDuoModel: () => mockDuo }));
jest.mock('@/layout/size', () => ({ ...jest.requireActual<object>('@/layout/size'), useWindowWidth: () => mockWidth, useAreaWidth: () => mockWidth }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@/components/session/SessionColumn', () => ({
  SessionColumn: ({ id, options }: { id: string; options: { label: string; onPress: () => void }[] }) => {
    const react = jest.requireActual<typeof import('react')>('react');
    return react.createElement('column', { accessibilityLabel: id }, ...options.map((option) => react.createElement('option', { key: option.label, accessibilityLabel: `${id} ${option.label}`, onPress: option.onPress })));
  },
}));
jest.mock('@/components/Sheet', () => ({
  Sheet: ({ options }: { options: { label: string; onPress: () => void }[] }) => options.map((option) => jest.requireActual<typeof import('react')>('react').createElement('option', { key: option.label, accessibilityLabel: option.label, onPress: option.onPress })),
}));

const session = (sessionId: string, name: string) => ({ sessionId, name, summary: name, projectPath: '/demo/shop', runtime: 'claude' });

beforeEach(() => {
  newDesktop();
  mockHinge = { x: 540, width: 34 };
  mockDuo = true;
  mockWidth = 1114;
  desktop.state.live = { a: {}, b: {}, c: {} };
  desktop.answers['get-projects'] = () => [{ projectPath: '/demo/shop', sessions: [session('a', 'Cart total'), session('b', 'Wishlist'), session('c', 'Postal codes'), session('closed', 'Old one')] }];
});
afterEach(unmountAll);

describe('two sessions side by side', () => {
  it('fits on an open Duo and on a wide tablet only', async () => {
    const fits = async () => (await hook(useFitsBeside)).current;
    expect(await fits()).toBe(true);
    mockDuo = false;
    expect(await fits()).toBe(false);
    mockWidth = 1280;
    mockHinge = { x: 360, width: 1 };
    expect(await fits()).toBe(true);
    mockHinge = null;
    expect(await fits()).toBe(false);
  });

  it('offers the other open sessions', async () => {
    const open = jest.fn();
    const menu = await hook(() => useBeside('a', open));
    await settle();
    await menu.again();
    expect(menu.current.options.map((o) => o.label)).toEqual(['Open beside…']);
    await act(async () => menu.current.options[0]!.onPress());
    await menu.again();
    const sheet = menu.current.sheet as React.ReactElement<{ options: { label: string; onPress: () => void }[] }>;
    expect(sheet.props.options.map((o) => o.label)).toEqual(['Wishlist', 'Postal codes']);
    sheet.props.options[1]!.onPress();
    expect(open).toHaveBeenCalledWith('c');
  });

  it('shows a column each, and changes a side or closes one', async () => {
    const onChange = jest.fn();
    const onSingle = jest.fn();
    const screen = await show(createElement(SideBySide, { left: 'a', right: 'b', shown: true, onScreen: true, onChange, onSingle }));
    expect(screen.container.queryAll((node) => node.type === 'column').map((node) => node.props.accessibilityLabel)).toEqual(['a', 'b']);
    await pressLabel(screen, 'a Open beside…');
    await settle();
    await pressLabel(screen, 'Postal codes');
    expect(onChange).toHaveBeenCalledWith({ left: 'a', right: 'c' });
    await pressLabel(screen, 'b One session');
    expect(onSingle).toHaveBeenCalledWith('b');
  });
});
