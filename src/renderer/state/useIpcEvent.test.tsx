// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, render } from '@testing-library/react';
import { describe, expect, test, vi } from 'vitest';
import { useIpcEvent } from './useIpcEvent';
import { callsOf } from '../../../testing/must';
import type { IpcSubscribe } from './useIpcEvent';
import type { WindowApi } from '../../common/ipc/types';

/** A preload-like onX: listeners kept in a set; `unsubscribes` says whether onX returns an unsubscribe. */
function fakeOn(unsubscribes: boolean) {
  const listeners = new Set<(value: string) => void>();
  const on: IpcSubscribe<[string]> = (callback) => {
    listeners.add(callback);
    return unsubscribes ? () => listeners.delete(callback) : undefined;
  };
  return { on, listeners, emit: (value: string) => [...listeners].forEach((l) => l(value)) };
}

function Listener({ on, handler }: { on: IpcSubscribe<[string]> | undefined; handler: (value: string) => void }) {
  useIpcEvent(on, handler);
  return null;
}

describe('useIpcEvent', () => {
  test('subscribes once, calls the latest handler, unsubscribes on unmount', () => {
    const ipc = fakeOn(true);
    const first = vi.fn();
    const second = vi.fn();
    const view = render(<Listener on={ipc.on} handler={first} />);
    act(() => ipc.emit('one'));
    view.rerender(<Listener on={ipc.on} handler={second} />);
    act(() => ipc.emit('two'));
    expect(first).toHaveBeenCalledWith('one');
    expect(first).toHaveBeenCalledTimes(1);
    expect(second).toHaveBeenCalledWith('two');
    expect(ipc.listeners.size).toBe(1);
    view.unmount();
    expect(ipc.listeners.size).toBe(0);
  });

  test('an onX without an unsubscribe: the handler goes quiet after unmount', () => {
    const ipc = fakeOn(false);
    const handler = vi.fn();
    const view = render(<Listener on={ipc.on} handler={handler} />);
    act(() => ipc.emit('before'));
    view.unmount();
    ipc.emit('after');
    expect(callsOf(handler)).toEqual([['before']]);
  });

  test('no onX (not in this preload yet): nothing happens', () => {
    const handler = vi.fn();
    const view = render(<Listener on={undefined} handler={handler} />);
    view.unmount();
    expect(handler).not.toHaveBeenCalled();
  });
});

describe('useIpcEvent with the typed window.api', () => {
  test("an on* of WindowApi fits, and its callback's arguments reach the handler", () => {
    const listeners = new Set<(sessionId: unknown, message: unknown) => void>();
    const onLspMessage: WindowApi['onLspMessage'] = (callback) => {
      listeners.add(callback);
      return () => {
        listeners.delete(callback);
      };
    };
    const seen: unknown[][] = [];
    function Lsp() {
      useIpcEvent(onLspMessage, (sessionId, message) => {
        seen.push([sessionId, message]);
      });
      return null;
    }
    const view = render(<Lsp />);
    act(() => [...listeners].forEach((l) => l('s1', { id: 1 })));
    view.unmount();
    expect(seen).toEqual([['s1', { id: 1 }]]);
    expect(listeners.size).toBe(0);
  });
});
