// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal registry where TerminalSlot.test.tsx stops: a session with no terminal, and a terminal that has no home to
// go back to.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { TerminalRegistry } from './registry';
// The registry reads the app's openSessions through app/shell/state: the world's globals stand for it.
vi.mock('../app/shell/state', async (actual) => (await import('../../../testing/window-forward')).stateFromWindow(await actual()));

import type { TerminalEntry } from './terminal-manager';
import type { IBuffer, IBufferNamespace, Terminal } from '@xterm/xterm';
import type { FitAddon } from '@xterm/addon-fit';
import { partly } from '../../../testing/stand-in';

let open: Map<string, TerminalEntry>;
let frames: FrameRequestCallback[];

/** A session's terminal as createTerminalEntry leaves it, in no parent unless `parent` says so. */
function makeEntry(id: string, parent?: HTMLElement): TerminalEntry {
  const element = document.createElement('div');
  element.className = 'terminal-container';
  parent?.appendChild(element);
  const active = partly<IBuffer>({ viewportY: 0, baseY: 0 });
  const terminal = partly<Terminal>({ buffer: partly<IBufferNamespace>({ active }), resize: () => {}, scrollToBottom: () => {} });
  const fitAddon = partly<FitAddon>({ proposeDimensions: () => ({ cols: 80, rows: 24 }), fit: () => {} });
  const entry = partly<TerminalEntry>({ terminal, element, fitAddon, session: { sessionId: id }, closed: false });
  open.set(id, entry);
  return entry;
}

beforeEach(() => {
  open = new Map();
  frames = [];
  Reflect.set(globalThis, 'openSessions', open);
  vi.stubGlobal('requestAnimationFrame', (fn: FrameRequestCallback) => {
    frames.push(fn);
    return frames.length;
  });
});
afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(globalThis, 'openSessions');
  document.body.innerHTML = '';
});

describe('TerminalRegistry', () => {
  test('owner of a session without a terminal is undefined', () => {
    const registry = new TerminalRegistry();
    expect(registry.owner('nobody')).toBeUndefined();
    expect(registry.entry('nobody')).toBeUndefined();
  });

  test('refit does nothing for a terminal that left its host, or whose session is gone', () => {
    const registry = new TerminalRegistry();
    const fits: string[] = [];
    const entry = makeEntry('s1');
    entry.terminal.resize = () => {
      fits.push('fit');
    };
    const host = document.createElement('div');
    document.body.appendChild(host);
    const token = registry.adopt('s1', host, { fit: false });
    registry.refit(token);
    frames.forEach((fn) => fn(0));
    expect(fits).toEqual(['fit']);
    fits.length = 0;
    frames = [];
    document.body.appendChild(entry.element);
    registry.refit(token);
    open.delete('s1');
    registry.refit(token);
    frames.forEach((fn) => fn(0));
    expect(fits).toEqual([]);
  });

  test('a terminal that was in no parent has no home: released with no place and no #terminals, it is removed', () => {
    const registry = new TerminalRegistry();
    const entry = makeEntry('s1');
    const host = document.createElement('div');
    document.body.appendChild(host);
    const token = registry.adopt('s1', host, { fit: false });
    expect(entry.element.parentNode).toBe(host);
    expect(registry.release(token)).toBe(true);
    expect(entry.element.isConnected).toBe(false);
    expect(entry.element.parentNode).toBeNull();
    expect(registry.moves).toBe(2);
  });

  test('a terminal with no home goes to #terminals when the page has it', () => {
    const registry = new TerminalRegistry();
    const terminals = document.createElement('div');
    terminals.id = 'terminals';
    document.body.appendChild(terminals);
    const entry = makeEntry('s1');
    const host = document.createElement('div');
    document.body.appendChild(host);
    registry.adopt('s1', host, { fit: false });
    registry.restore(entry.element);
    expect(entry.element.parentNode).toBe(terminals);
  });

  test('a terminal that already sits in the host stays and keeps no home', () => {
    const registry = new TerminalRegistry();
    const host = document.createElement('div');
    document.body.appendChild(host);
    const entry = makeEntry('s1', host);
    registry.adopt('s1', host, { fit: false });
    expect(registry.moves).toBe(0);
    const elsewhere = document.createElement('div');
    registry.restore(entry.element, { to: elsewhere });
    expect(entry.element.parentNode).toBe(elsewhere);
  });

  test('restore puts the terminal before the child it names, in the place it names', () => {
    const registry = new TerminalRegistry();
    const entry = makeEntry('s1');
    const place = document.createElement('div');
    const first = document.createElement('span');
    place.appendChild(first);
    registry.restore(entry.element, { to: place, before: first });
    expect([...place.children]).toEqual([entry.element, first]);
  });
});
