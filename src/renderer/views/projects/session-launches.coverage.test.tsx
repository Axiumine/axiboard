// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu rows of who launched whom (session-launches.ts): the node test of the file (test/session-launches.test.js) covers the squad;
// here a session that started others which are not in a squad, and what opening the squad's messages does.
import { afterEach, describe, expect, test, vi } from 'vitest';

vi.mock('../../ui/overlay-target', () => ({ alertOnTarget: vi.fn() }));

import { alertOnTarget } from '../../ui/overlay-target';
import { handoffs } from '../../state/handoffs';
import { buildLaunchIndex, createSessionLaunches, launchChip, launchGroupOf } from './session-launches';
import type { PSession } from './types';
import { partly } from '../../../../testing/stand-in';

const sessions: PSession[] = [
  { sessionId: 'lead', name: 'Fix parser', squadName: 'lead' },
  { sessionId: 'a', summary: 'Write the tests', launchedBy: 'lead', squadName: 'tester' },
  { sessionId: 'b', summary: 'Plain child', launchedBy: 'lead' },
];

afterEach(() => {
  vi.clearAllMocks();
  handoffs.set({});
});

function make() {
  const env = { sessionMap: new Map(sessions.map((s) => [s.sessionId, s])), openFileInWindow: vi.fn() };
  return { env, launches: createSessionLaunches(env) };
}

describe('the launch menu rows', () => {
  test('the sessions a session launched, with the squad name of each or none', () => {
    const { launches } = make();
    const open = vi.fn();
    const lead = sessions.at(0) ?? { sessionId: 'lead' };
    const items = launches.launchMenuItems(lead, launches.buildLaunchIndex(sessions), open);
    const launched = items.find((item) => item.label === 'Launched sessions');
    expect(launched?.submenu?.map((row) => row.hint)).toEqual(['tester', '']);
    launched?.submenu?.[1]?.onClick?.();
    expect(open).toHaveBeenCalledWith(sessions[2]);
    expect(items.map((item) => item.label)).toEqual(['Launched sessions', 'Squad messages']);
  });

  test('a session that nobody launched and that launched nothing has no rows', () => {
    const { launches } = make();
    expect(launches.launchMenuItems({ sessionId: 'x' }, launches.buildLaunchIndex(sessions), vi.fn())).toEqual([]);
  });

  test("the squad's messages open in a window, or the reason they cannot is shown", async () => {
    const { env, launches } = make();
    window.api = partly<typeof window.api>({ getSquadStory: vi.fn().mockResolvedValueOnce({ file: '/demo/story.md' }).mockResolvedValueOnce({ error: 'no story yet' }) });
    await launches.openSquadMessages({ sessionId: 'lead' });
    expect(env.openFileInWindow).toHaveBeenCalledWith('/demo/story.md');
    await launches.openSquadMessages({ sessionId: 'lead' });
    expect(alertOnTarget).toHaveBeenCalledWith('no story yet');
  });

  test('the index is made once for what is drawn at once, and again for the next drawing', async () => {
    const { launches } = make();
    const first = launches.currentLaunchIndex();
    expect(launches.currentLaunchIndex()).toBe(first);
    await Promise.resolve();
    expect(launches.currentLaunchIndex()).not.toBe(first);
  });
});

describe('a session that an app outside Axiboard started', () => {
  const session: PSession = { sessionId: 'out', summary: 'Fix it', launchedBy: 'client:c1', launchedFrom: 'Claude web', squadName: 'fixer' };

  test("its chip and its group have the app's name, and it has no messages", () => {
    const { launches } = make();
    const index = buildLaunchIndex([session]);
    expect(launchChip(session, index)).toEqual({ text: '↳ Claude web · fixer', title: 'Started from Claude web, an app outside Axiboard' });
    expect(launchGroupOf(session, index)).toEqual({ key: 'client:c1', label: 'Started from Claude web' });
    expect(launches.launchMenuItems(session, index, vi.fn())).toEqual([]);
  });
});

describe('a session the user started from the phone or by voice', () => {
  const session: PSession = { sessionId: 'far', summary: 'Fix it', launchedBy: null, origin: 'phone' };
  const lead: PSession = { ...session, sessionId: 'lead', squadName: 'lead' };
  const child: PSession = { sessionId: 'child', summary: 'Test it', launchedBy: 'lead', squadName: 'tester' };

  test('its chip and its group say from where', () => {
    const index = buildLaunchIndex([session]);
    expect(launchChip(session, index)).toEqual({ text: '↳ phone', title: 'Started from the phone' });
    expect(launchGroupOf(session, index)).toEqual({ key: 'user:phone', label: 'Started from the phone' });
    const spoken: PSession = { ...session, origin: 'voice' };
    expect(launchChip(spoken, index)).toEqual({ text: '↳ voice', title: 'Started by voice' });
    expect(launchGroupOf(spoken, index)).toEqual({ key: 'user:voice', label: 'Started by voice' });
  });

  test("one that started others says how many, stays with them, and has its squad's messages", () => {
    const { launches } = make();
    const index = buildLaunchIndex([lead, child]);
    expect(launchChip(lead, index)?.text).toBe('⇢ 1');
    expect(launchGroupOf(lead, index)).toEqual({ key: 'lead', label: 'Fix it and the sessions it started' });
    expect(launches.launchMenuItems(lead, index, vi.fn()).map(({ label }) => label)).toEqual(['Launched sessions', 'Squad messages']);
  });
});

describe('a session that continues another one', () => {
  const next: PSession = { sessionId: 'next', summary: 'Carry on' };

  test('its chip names the old one, cut to fit, after who launched it and before whom it launched', () => {
    handoffs.set({
      next: { from: ['lead'], title: 'A title that is much too long to fit in the chip of a row' },
      a: { from: ['b'], title: 'Plain child' },
      lead: { from: ['b'], title: 'Plain child' },
    });
    const index = buildLaunchIndex([...sessions, next]);
    expect(launchChip(next, index)).toEqual({
      text: 'Continued',
      title: 'Continued from A title that is much too long to fit in the chip of a row',
    });
    expect(launchChip(sessions[1] ?? next, index)?.title).toBe('Launched by Fix parser');
    expect(launchChip(sessions[0] ?? next, index)?.title).toBe('Continued from Plain child');
  });

  test('its menu opens the previous one: the latest link that is still listed', () => {
    handoffs.set({ next: { from: ['a', 'b', 'gone'], title: 'Plain child' } });
    const { launches } = make();
    const open = vi.fn();
    const items = launches.launchMenuItems(next, launches.buildLaunchIndex([...sessions, next]), open);
    expect(items.map((item) => [item.label, item.hint])).toEqual([['Open previous session', 'Plain child']]);
    items[0]?.onClick?.();
    expect(open).toHaveBeenCalledWith(sessions[2]);
  });

  test('its menu has no such row when the old one is listed no more', () => {
    handoffs.set({ next: { from: ['gone'], title: 'Gone' } });
    const { launches } = make();
    expect(launches.launchMenuItems(next, launches.buildLaunchIndex([next]), vi.fn())).toEqual([]);
  });
});
