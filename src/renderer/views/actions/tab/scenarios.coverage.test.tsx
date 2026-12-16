// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The canned answers of the tab's scenarios when they are asked with fewer arguments than the views give, and the
// scenario driver when a menu item it must pick is not there.
// Run: npx vitest run src/renderer/views/actions/tab/scenarios.coverage.test.tsx
import { describe, expect, test, vi } from 'vitest';
import { must } from '../../../../../testing/must';
import { SCENARIOS, drive } from './scenarios';
import type { Env } from './scenarios';

type Call = (...args: unknown[]) => Promise<{ runs?: unknown[]; total?: number; available?: boolean; fields?: unknown[] }>;
const results = (name: string) => must(SCENARIOS[name]).results as { getActionsRuns: Call; getActionsDispatchForm: Call };

describe('the canned answers', () => {
  test('the runs come on the first page when no page is asked for', async () => {
    const answer = await results('typical').getActionsRuns('p1', '/repo');
    expect(answer.runs).toHaveLength(25);
    expect(answer.total).toBe(60);
  });

  test('the form of a workflow other than the CI one has no inputs in the rich scenario', async () => {
    const ci = await results('dialogs').getActionsDispatchForm('p1', '/repo', { workflowId: 11 });
    expect(ci.fields).toHaveLength(3);
    const other = await results('dialogs').getActionsDispatchForm('p1', '/repo', { workflowId: 12 });
    expect(other.available).toBe(false);
    const none = await results('dialogs').getActionsDispatchForm('p1', '/repo');
    expect(none.available).toBe(false);
  });
});

describe('drive', () => {
  const view = (menu: Env['lastMenu']): Env => ({
    fake: { take: () => [], setResult: () => {} },
    html: () => '<div></div>',
    click: vi.fn(() => Promise.resolve()),
    input: vi.fn(() => Promise.resolve()),
    keydown: vi.fn(() => Promise.resolve()),
    tick: vi.fn(() => Promise.resolve()),
    menus: [],
    lastMenu: menu,
    run: (fn: (win: unknown) => unknown) => Promise.resolve().then(() => fn({})),
    change: vi.fn(() => Promise.resolve()),
  });

  test('a menu item that is not in the menu stops the dialogs scenario', async () => {
    await expect(drive(view([]), 'dialogs')).rejects.toThrow('no menu item Create status badge');
  });

  test('a menu item with no action stops it too', async () => {
    await expect(drive(view([{ label: 'Create status badge' }]), 'dialogs')).rejects.toThrow('no menu item Create status badge');
  });
});
