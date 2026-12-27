// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { Alert } from 'react-native';
import { beforeEach, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { openSessionWindows, useSessionInWindow, useShownSessions } from '../session-windows';

const mockOpen = jest.fn((..._call: unknown[]) => true);
jest.mock('../open', () => ({ openWindow: (...call: unknown[]) => mockOpen(...call) }));
jest.mock('@/sessions/titles', () => ({ titleOf: (id: string) => `Title of ${id}` }));

const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
const many = ['1', '2', '3', '4', '5', '6', '7'];

beforeEach(() => {
  mockOpen.mockClear();
  alert.mockClear();
});

it('opens each session in a window of its own, with its title', () => {
  openSessionWindows(['a', 'b']);
  expect(mockOpen.mock.calls).toEqual([
    [{ kind: 'session', sessionId: 'a' }, 'Title of a'],
    [{ kind: 'session', sessionId: 'b' }, 'Title of b'],
  ]);
  expect(alert).not.toHaveBeenCalled();
});

it('asks first when they are more than six', () => {
  openSessionWindows(many.slice(1));
  expect(mockOpen).toHaveBeenCalledTimes(6);
  mockOpen.mockClear();
  openSessionWindows(many);
  expect(mockOpen).not.toHaveBeenCalled();
  expect(alert.mock.calls[0]![0]).toBe('Open 7 sessions, each in a window of its own?');
  alert.mock.calls[0]![2]!.find((button) => button.text === 'Open')!.onPress!();
  expect(mockOpen).toHaveBeenCalledTimes(7);
});

it('leaves out the sessions that have a window already, until it closes', async () => {
  let list!: ReturnType<typeof useShownSessions>;
  const keep = (value: typeof list) => {
    list = value;
  };
  const List = ({ on }: { on: typeof keep }) => {
    on(useShownSessions());
    return null;
  };
  const Own = ({ id }: { id: string }) => {
    useSessionInWindow(id);
    return null;
  };
  const renderer = createRoot();
  await act(async () => {
    renderer.render(<List on={keep} />);
  });
  expect(list.toOpen).toEqual([]);
  await act(async () => {
    list.onShown(['a', 'b']);
  });
  expect(list.toOpen).toEqual(['a', 'b']);
  await act(async () => {
    renderer.render(
      <>
        <List on={keep} />
        <Own id="a" />
      </>,
    );
  });
  expect(list.toOpen).toEqual(['b']);
  await act(async () => {
    renderer.render(<List on={keep} />);
  });
  expect(list.toOpen).toEqual(['a', 'b']);
});
