// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { all, CRASH, endScreen, FILE, hold, layouts, mockDevice, mockGestures, mockWheel, open, press, run, startScreen, stub, text, type Screen } from '../testing/screen';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { pressLabel, textsOf } from '@/activity/testing/press';
import { asked, desktop, settle } from '@/agents/testing/desktop';
import { queryClient } from '@/remote/query';
import { useMapPrefs } from '@/session-map/prefs';
import { NO_FILTERS } from '@axiboard/shared/session-map/filters';

// The session map with more to show than the demo has, and its small map.

/** The demo's answer to a method, changed. */
function altered(method: string, change: (data: any, params: any[]) => unknown) {
  const answer = desktop.answers[method]!;
  desktop.answers[method] = async (params) => change(await answer(params), params);
}
const refresh = async () => {
  await run(() => queryClient.invalidateQueries());
  await settle();
};
/** Presses every button that shows it is pressed. */
async function holdDown(screen: Screen) {
  for (const view of all(screen, () => true)) {
    for (let fiber = view.unstable_fiber as any; fiber; fiber = fiber.return) {
      if (typeof fiber.memoizedProps?.style === 'function') fiber.memoizedProps.style({ pressed: true });
    }
  }
}

describe('with more to show', () => {
  beforeEach(() => {
    Object.assign(desktop.state, { notices: { attention: new Set(['demo-date-crash']), ready: new Set(['demo-order-form']) } });
    mockDevice.isShown = true;
    altered('get-projects', (folders) => {
      const [first] = folders;
      const [one] = first.sessions;
      const more = (sessionId: string, over: object) => ({ ...one, sessionId, name: sessionId, launchedBy: undefined, projectId: null, projectPath: '/elsewhere', ...over });
      first.sessions.push(more('night-run', { scheduleId: 'demo-schedule', origin: 'schedule', launchedBy: 'demo-offline-maps' }), more('old-run', { scheduleId: 'gone', origin: 'schedule' }));
      return folders;
    });
    altered('get-project-tree', (tree) => {
      delete tree.projects[2].schedules;
      return tree;
    });
    altered('get-session-map', (data) => ({
      ...data,
      from: { ...data.from, 'demo-json-output': { sessionId: 'never-listed', link: 'continued' } },
      things: [...data.things, { id: 'more', sessionId: 'demo-offline-maps', kind: 'more', name: '3 more files', place: '', note: '', at: null }],
    }));
  });

  it('asks for the starters the computer named, and shows the files left out by their session', async () => {
    const screen = await open();
    expect(asked('get-session-map').at(-1)![1]).toContain('never-listed');
    await press(screen, '3 more files');
    await text(screen, 'Beside the map');
    expect(stub(screen, 'project').start.session).toBe('demo-offline-maps');
    await holdDown(screen);
  });

  it('follows a link of the details, and loses a card no longer there', async () => {
    const screen = await open();
    await press(screen, CRASH);
    await press(screen, 'Measure tile sizes');
    await press(screen, 'Add offline maps,');
    await holdDown(screen);
    await press(screen, FILE);
    await text(screen, 'Beside the map');
    altered('get-session-map', (data) => ({ ...data, things: [] }));
    await refresh();
    expect(stub(screen, 'file')).toBeUndefined();
    await hold(screen, CRASH);
    altered('get-projects', (folders) => folders.map((folder: any) => ({ ...folder, sessions: folder.sessions.filter((one: any) => one.sessionId !== 'demo-date-crash') })));
    await refresh();
    expect(stub(screen, 'session-menu').session).toBeNull();
  });

  it('chooses a card the filters took away, from a link', async () => {
    const screen = await open();
    await press(screen, 'Filter by Kind');
    await holdDown(screen);
    await press(screen, 'close sheet');
    await press(screen, 'Filter by State');
    await press(screen, 'Needs you');
    await press(screen, 'Hide the others');
    await press(screen, 'close sheet');
    await press(screen, CRASH);
    jest.useFakeTimers();
    await run(() => pressLabel(screen, 'Measure tile sizes'));
    await run(() => jest.advanceTimersByTime(400));
    jest.useRealTimers();
  });

  it('has sessions with no project, and small moves of the map', async () => {
    useMapPrefs.setState({ filters: { ...NO_FILTERS, showsAlone: true } });
    const screen = await open();
    await run(() => mockWheel.pan(1, 1));
    await run(() => mockWheel.zoom(1.01, { x: 0, y: 0 }));
    await run(() => mockGestures.pan!.onActivate!({ translationX: 0, translationY: 0 }));
    await run(() => mockGestures.pan!.onUpdate!({ translationX: 1, translationY: 1 }));
    const background = all(screen, (view) => view.props.accessible === false)[0]!;
    let fiber = background.unstable_fiber as any;
    while (fiber && !fiber.memoizedProps?.onPress) fiber = fiber.return;
    await press(screen, CRASH);
    await run(() => fiber.memoizedProps.onPress());
    expect(textsOf(screen)).not.toContain('Go to it');
    await press(screen, 'Tree');
    await holdDown(screen);
    expect(textsOf(screen)).toContain('No project');
  });
});

describe('the small map', () => {
  const mini = (screen: Screen) => all(screen, (view) => view.props.testID === 'mini-map')[0];
  const rects = (screen: Screen) => all(screen, (view) => view.type === 'Rect').map((view) => view.props as Record<string, any>);
  const frame = (screen: Screen) => rects(screen).find((one) => one.stroke)!;
  const touch = (screen: Screen, handler: string, x = 0, y = 0) => run(() => (mini(screen)!.props[handler] as any)({ nativeEvent: { locationX: x, locationY: y } }));

  it('has a mark for each card and a frame on what is in sight, which follows', async () => {
    const screen = await open();
    expect(rects(screen).length).toBeGreaterThan(8);
    expect(mini(screen)!.props).toMatchObject({ 'aria-hidden': true, accessibilityElementsHidden: true });
    const before = frame(screen);
    await press(screen, 'Zoom in');
    expect(frame(screen).width).toBeLessThan(before.width);
  });

  it('moves the map with a tap and a drag', async () => {
    const screen = await open();
    await press(screen, 'Actual size');
    expect((mini(screen)!.props.onStartShouldSetResponder as () => boolean)()).toBe(true);
    expect((mini(screen)!.props.onResponderTerminationRequest as () => boolean)()).toBe(false);
    await touch(screen, 'onResponderGrant', 5, 5);
    const start = frame(screen);
    await touch(screen, 'onResponderMove', 150, 120);
    expect(frame(screen).x).toBeGreaterThan(start.x);
    expect(frame(screen).y).toBeGreaterThan(start.y);
    await touch(screen, 'onResponderRelease');
    await touch(screen, 'onResponderTerminate');
  });

  it('is not in the tree', async () => {
    const screen = await open();
    await press(screen, 'Tree');
    expect(mini(screen)).toBeUndefined();
  });

  it('is smaller on a phone, and goes above the sheet of the details', async () => {
    mockDevice.isWide = false;
    useMapPrefs.setState({ mode: 'map' });
    const screen = await open(390);
    const size = () => (mini(screen)!.props.style as any[]).at(-1) as { bottom: number };
    const low = size().bottom;
    await press(screen, CRASH);
    await layouts(screen, 390);
    // The height of the sheet, as it is measured.
    expect(size().bottom).toBeGreaterThan(low + 800);
  });

  it('goes above the zoom buttons where both do not fit side by side', async () => {
    const screen = await open();
    const bottom = () => ((mini(screen)!.props.style as any[]).at(-1) as { bottom: number }).bottom;
    const beside = bottom();
    await layouts(screen, 300);
    expect(bottom()).toBeGreaterThan(beside);
  });

  it('marks faint what the filters dim', async () => {
    const screen = await open();
    await press(screen, 'Filter by CLI');
    await press(screen, 'Codex');
    await press(screen, 'close sheet');
    expect(rects(screen).some((one) => one.opacity === 0.22)).toBe(true);
  });
});

beforeEach(startScreen);
afterEach(async () => {
  await endScreen();
});
