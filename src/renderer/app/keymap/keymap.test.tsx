// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The KeymapService (R22b): groups, priority, the detached sidebar's window, the Escape stack.
import { afterEach, describe, expect, it } from 'vitest';
import { nth } from '../../../../testing/nth';
import { keymapBindings, pushEscapeLayer, registerKeys, resetKeymapForTests, escapeLayers } from './keymap';

function key(target: EventTarget, init: KeyboardEventInit): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { bubbles: true, cancelable: true, ...init });
  target.dispatchEvent(event);
  return event;
}

afterEach(() => {
  resetKeymapForTests();
  Reflect.deleteProperty(window, 'sidebarBridge');
});

describe('registerKeys', () => {
  it('runs a group in priority order, then registration order, and stops at a binding that took the key', () => {
    const heard: string[] = [];
    const stops = [
      registerKeys({
        id: 'b',
        target: 'document',
        phase: 'bubble',
        windows: 'this',
        priority: 5,
        handler: () => {
          heard.push('b');
        },
      }),
      registerKeys({
        id: 'a',
        target: 'document',
        phase: 'bubble',
        windows: 'this',
        priority: 1,
        handler: () => {
          heard.push('a');
        },
      }),
      registerKeys({
        id: 'c',
        target: 'document',
        phase: 'bubble',
        windows: 'this',
        priority: 5,
        handler: (e) => {
          heard.push('c');
          return e.key === 'x';
        },
      }),
      registerKeys({
        id: 'd',
        target: 'document',
        phase: 'bubble',
        windows: 'this',
        priority: 9,
        handler: () => {
          heard.push('d');
        },
      }),
    ];
    key(document.body, { key: 'y' });
    expect(heard).toEqual(['a', 'b', 'c', 'd']);
    heard.length = 0;
    key(document.body, { key: 'x' });
    expect(heard).toEqual(['a', 'b', 'c']);
    expect(keymapBindings().find((g) => g.group === 'keydown document bubble this')?.ids).toEqual(['a', 'b', 'c', 'd']);
    nth(stops, 1)();
    heard.length = 0;
    key(document.body, { key: 'y' });
    expect(heard).toEqual(['b', 'c', 'd']);
  });

  it('listens in the phase it names', () => {
    const heard: string[] = [];
    registerKeys({
      id: 'bubble',
      target: 'window',
      phase: 'bubble',
      windows: 'this',
      handler: () => {
        heard.push('window bubble');
      },
    });
    registerKeys({
      id: 'capture',
      target: 'window',
      phase: 'capture',
      windows: 'this',
      handler: () => {
        heard.push('window capture');
      },
    });
    document.body.addEventListener('keydown', () => heard.push('body'), { once: true });
    key(document.body, { key: 'q' });
    expect(heard).toEqual(['window capture', 'body', 'window bubble']);
  });
});

describe('pushEscapeLayer', () => {
  it('gives Escape to the top layer only, and the next one once it is popped', () => {
    const heard: string[] = [];
    const where = { target: 'document', phase: 'capture', windows: 'this' } as const;
    const popA = pushEscapeLayer({ id: 'a', onEscape: () => heard.push('a') }, where);
    const popB = pushEscapeLayer({ id: 'b', onEscape: () => heard.push('b') }, where);
    expect(escapeLayers()).toEqual([{ group: 'keydown document capture this', ids: ['a', 'b'] }]);
    key(document.body, { key: 'Escape' });
    key(document.body, { key: 'Enter' });
    expect(heard).toEqual(['b']);
    popB();
    key(document.body, { key: 'Escape' });
    expect(heard).toEqual(['b', 'a']);
    popA();
    key(document.body, { key: 'Escape' });
    expect(heard).toEqual(['b', 'a']);
  });
});
