// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLIs a menu offers: the ones switched on in Settings › CLI Agents, read at boot and when they change.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { followMenuClis, menuClis } from './utils';

let changed: () => void = () => {};
const getHarnesses = vi.fn();
const off = (...ids: string[]) => ['claude', 'codex', 'opencode'].map((id) => ({ id, label: id, enabled: !ids.includes(id) }));
const settle = () =>
  new Promise((resolve) => {
    setTimeout(resolve, 0);
  });

beforeEach(() => {
  Object.assign(window, {
    api: {
      getHarnesses,
      onHarnessesChanged: (cb: () => void) => {
        changed = cb;
      },
    },
  });
});

describe('menuClis', () => {
  test('leaves out the CLIs switched off, and follows the switch', async () => {
    expect(menuClis()).toEqual(['claude', 'codex', 'opencode']);
    getHarnesses.mockResolvedValue(off('codex'));
    followMenuClis();
    await settle();
    expect(menuClis()).toEqual(['claude', 'opencode']);
    getHarnesses.mockResolvedValue(off('claude', 'opencode'));
    changed();
    await settle();
    expect(menuClis()).toEqual(['codex']);
  });

  test('keeps what it knows when the list cannot be read, and offers Claude when all are off', async () => {
    getHarnesses.mockResolvedValue(off('claude', 'codex', 'opencode'));
    followMenuClis();
    await settle();
    expect(menuClis()).toEqual(['claude']);
    getHarnesses.mockRejectedValue(new Error('no'));
    changed();
    await settle();
    expect(menuClis()).toEqual(['claude']);
  });
});
