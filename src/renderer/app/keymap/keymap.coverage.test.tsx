// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The KeymapService's edges: a binding that another one removes while the key runs, and a removal or a pop made twice.
import { afterEach, expect, test } from 'vitest';
import { escapeLayers, keymapBindings, pushEscapeLayer, registerKeys, resetKeymapForTests } from './keymap';

const press = (key: string): void => {
  document.body.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
};

afterEach(() => {
  resetKeymapForTests();
});

test('a binding removed by an earlier one while the key runs does not hear that key', () => {
  const heard: string[] = [];
  let removeLater: () => void = () => {};
  registerKeys({
    id: 'first',
    target: 'document',
    phase: 'bubble',
    windows: 'this',
    priority: 0,
    handler: () => {
      heard.push('first');
      removeLater();
    },
  });
  removeLater = registerKeys({
    id: 'second',
    target: 'document',
    phase: 'bubble',
    windows: 'this',
    priority: 1,
    handler: () => {
      heard.push('second');
    },
  });
  press('x');
  expect(heard).toEqual(['first']);
  expect(keymapBindings().find(({ group }) => group === 'keydown document bubble this')?.ids).toEqual(['first']);
});

test('a binding for both windows hears the key of the one window there is', () => {
  const heard: string[] = [];
  registerKeys({
    id: 'both',
    target: 'window',
    phase: 'capture',
    windows: 'both',
    handler: (event) => {
      heard.push(event.key);
    },
  });
  press('b');
  expect(heard).toEqual(['b']);
});

test('a binding removed twice leaves the others where they are', () => {
  const keep = registerKeys({ id: 'keep', target: 'document', phase: 'bubble', windows: 'this', handler: () => {} });
  const drop = registerKeys({ id: 'drop', target: 'document', phase: 'bubble', windows: 'this', handler: () => {} });
  drop();
  drop();
  expect(keymapBindings().find(({ group }) => group === 'keydown document bubble this')?.ids).toEqual(['keep']);
  keep();
  expect(keymapBindings().find(({ group }) => group === 'keydown document bubble this')?.ids).toEqual([]);
});

test('an Escape layer popped twice leaves the others where they are', () => {
  const where = { target: 'document', phase: 'capture', windows: 'this' } as const;
  const bottom = pushEscapeLayer({ id: 'bottom', onEscape: () => {} }, where);
  const top = pushEscapeLayer({ id: 'top', onEscape: () => {} }, where);
  top();
  top();
  expect(escapeLayers()).toEqual([{ group: 'keydown document capture this', ids: ['bottom'] }]);
  bottom();
  expect(escapeLayers()).toEqual([{ group: 'keydown document capture this', ids: [] }]);
});
