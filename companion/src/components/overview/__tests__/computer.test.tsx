// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import '@/overview/testing/native';
import { act } from 'react';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { askEdit, dropEdit } from '@/overview/edit/open-edits';
import { fakeAppState } from '@/overview/testing/app-state';
import { computer } from '@/overview/testing/fake-connection';
import { keepsLayouts, shown } from '@/overview/testing/layouts';
import { newOverview, NOW, type OverviewScreen } from '@/overview/testing/overview';
import { newScreen } from '@/overview/testing/screen';
import { queryClient } from '@/remote/query';
import type { RunAction } from '../bodies/parts';
import { Strip } from '../bodies/Strip';
import { Announcer } from '../edit/Announcer.web';

// What is not as on a phone in Axiboard Remote, on a computer.

jest.mock('@/shell/words', () => ({ ...jest.requireActual<typeof import('@/shell/words')>('@/shell/words'), ON_COMPUTER: true }));

let day = 0;

beforeEach(() => {
  day += 1;
  jest.useFakeTimers({ now: NOW + day * 86_400_000 });
  computer.reset();
});

afterEach(() => {
  jest.restoreAllMocks();
  jest.useRealTimers();
});

describe('the Overview', () => {
  let page: OverviewScreen;
  const PROJECT_ONLY = 'Only this project. Shop gets its own Overview, and no longer follows the common one.';

  beforeEach(async () => {
    fakeAppState();
    keepsLayouts(shown());
    page = newOverview({ width: 1200 });
    await page.draw();
  });

  afterEach(async () => {
    await page.clear();
    dropEdit('p');
    await jest.advanceTimersByTimeAsync(20_000);
    queryClient.clear();
    computer.changes();
  });

  it('asks which projects it is for in a sheet over the grid, whose Cancel gives up the edit', async () => {
    await page.tap('Edit overview');
    expect(page.has('Continue')).toBe(true);
    expect(page.has('Add widgets')).toBe(true);
    // The one of the sheet is over the one of the bar.
    await page.tap('Cancel', 1);
    expect(page.has('Add widgets')).toBe(false);
    expect(page.has('Edit overview')).toBe(true);
    await page.tap('Edit overview');
    await page.tap(PROJECT_ONLY);
    await page.tap('Continue');
    expect(page.has('Continue')).toBe(false);
    expect(page.has('Only this project')).toBe(true);

    // Now the sheet only closes.
    await page.tap('Only this project');
    await page.tap('Cancel', 1);
    expect(page.has('Add widgets')).toBe(true);
    expect(page.has('Only this project')).toBe(true);
  });

  it('is dragged with a mouse as soon as it moves, and by a finger that stays still first', async () => {
    await act(async () => {
      askEdit('p');
    });
    await page.tap('Continue');
    const [detector] = page.all(({ type }) => type === 'GestureDetector');
    const gesture = detector?.props.gesture as { of: { kind: string; does: Record<string, unknown> }[] };
    expect(gesture.of.map(({ kind, does }) => [kind, does.minDistance, does.activateAfterLongPress])).toEqual([
      ['pan', 5, undefined],
      ['pan', undefined, 250],
      ['tap', undefined, undefined],
    ]);
    const fail = jest.fn();
    const onTouchesDown = gesture.of[0]?.does.onTouchesDown as (event: object, manager: object) => void;
    onTouchesDown({ pointerType: 2 }, { fail });
    expect(fail).not.toHaveBeenCalled();
    onTouchesDown({ pointerType: 0 }, { fail });
    expect(fail).toHaveBeenCalledTimes(1);
  });

  it('keeps the focus of a field while the page scrolls', () => {
    const [scroll] = page.all(({ type }) => type === 'RCTScrollView');
    expect(scroll?.props.keyboardDismissMode).toBe('none');
  });
});

it('presses each cell of a strip with the pointer, however narrow', async () => {
  const screen = newScreen();
  const onAction = jest.fn<RunAction>(async () => true);
  const cells = Array.from({ length: 20 }, (_, i) => ({ key: `${i}`, level: 2 as const, title: `Run ${i}`, open: { op: 'open-run' as const, repoPath: '/work/shop', runId: i } }));
  await screen.draw(<Strip cells={cells} rowsPerColumn={1} caption="20 runs" title="CI health" height={120} width={200} onAction={onAction} />);
  await screen.tap('Run 7');
  expect(onAction.mock.calls[0]?.[0]).toEqual({ op: 'open-run', repoPath: '/work/shop', runId: 7 });
  await screen.clear();
});

it('says each step in a part of the page that is read when it changes, the same words twice too', async () => {
  const screen = newScreen();
  const step = (turn: number, text: string) => screen.draw(<Announcer last={{ turn, text, id: null, isNew: false }} />);
  const said = () => screen.all(({ type }) => type === 'Text')[0];
  await step(1, 'Plan stays in column 1, row 1');
  const before = said();
  await step(2, 'Plan stays in column 1, row 1');
  expect(screen.texts()).toEqual(['Plan stays in column 1, row 1']);
  expect(said()).not.toBe(before);
  expect(said()?.parent?.props['aria-live'] ?? said()?.parent?.props.accessibilityLiveRegion).toBe('polite');
  await screen.clear();
});
