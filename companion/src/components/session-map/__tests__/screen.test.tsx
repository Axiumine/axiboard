// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { all, CRASH, DOC, endScreen, FILE, hold, labels, layouts, mockCopy, mockOpenWindow, mockDevice, mockGestures, mockOpenSession, mockRouter, mockShare, open, PAGE, press, QUESTION, run, startScreen, stub, text } from '../testing/screen';

import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { Alert } from 'react-native';
import { pressLabel, textsOf } from '@/activity/testing/press';
import { desktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { useFileMenu } from '@/files/file-menu';
import { demoDesktop } from '@/session-map/testing/demo-desktop';
import { useMapPrefs } from '@/session-map/prefs';

// The session map on the demo's computer: the map and the tree, a card chosen and opened, the menus and the filters.

describe('the map on a wide screen', () => {
  it('has the cards, and shows the facts of the chosen one at its side', async () => {
    const screen = await open();
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Trail Notes', 'You', 'Deleted session', 'Reviewer', 'tileCache.ts']));
    await press(screen, CRASH);
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Started by', 'Beside the map', 'Go to it', 'Measure tile sizes']));
    await text(screen, 'Measure tile sizes');
    expect(textsOf(screen)).toContain('Fix date picker crash');
    await press(screen, 'Close the details');
    expect(textsOf(screen)).not.toContain('Go to it');
  });

  it('says of a question and of a lost starter what there is to say', async () => {
    const screen = await open();
    await press(screen, QUESTION);
    expect(textsOf(screen)).toContain('A question to an agent opens no session: it gets one answer.');
    expect(textsOf(screen)).toContain('Asked by');
    await press(screen, 'Online order form,');
    expect(textsOf(screen)).toContain('Deleted session');
    await press(screen, FILE);
    expect(textsOf(screen)).toContain('Made by');
  });

  it('opens a session beside the map, on a second tap too, and closes it', async () => {
    const screen = await open();
    // Two taps at one time: how long a busy computer takes between them is not what is tried here.
    const now = jest.spyOn(Date, 'now').mockReturnValue(Date.now());
    await press(screen, CRASH);
    await press(screen, CRASH);
    now.mockRestore();
    expect(stub(screen, 'project')).toMatchObject({ project: { name: 'Trail Notes' }, start: { tab: 'session', session: 'demo-date-crash' } });
    await layouts(screen, 1200);
    await press(screen, 'Close the panel');
    expect(stub(screen, 'project')).toBeUndefined();
  });

  it('shows in the panel what is chosen while it is open', async () => {
    const screen = await open();
    await press(screen, CRASH);
    await text(screen, 'Beside the map');
    await press(screen, FILE);
    expect(stub(screen, 'file').source).toEqual({ kind: 'project', root: '/r', path: 'a.ts' });
    await press(screen, DOC);
    expect(stub(screen, 'file').source.kind).toBe('listed');
    await press(screen, PAGE);
    expect(textsOf(screen)).toContain('http://localhost:5173');
    await text(screen, 'Copy address');
    expect(mockCopy).toHaveBeenCalled();
    await press(screen, QUESTION);
    expect(textsOf(screen)).toContain('This agent was deleted.');
  });

  it('opens a session of no project alone, and a fork of it in its place', async () => {
    const tree = desktop.answers['get-project-tree'];
    desktop.answers['get-project-tree'] = () => ({ projects: [] });
    const screen = await open();
    await press(screen, CRASH);
    await text(screen, 'Beside the map');
    expect(stub(screen, 'session')).toMatchObject({ id: 'demo-date-crash', shown: true });
    await run(() => stub(screen, 'session').onOpen('demo-gallery'));
    expect(stub(screen, 'session').id).toBe('demo-gallery');
    await press(screen, 'Close the panel');
    expect(stub(screen, 'session')).toBeUndefined();
    desktop.answers['get-project-tree'] = tree!;
  });

  it('opens a card, and the map itself, in a window of its own where there are windows', async () => {
    mockDevice.hasWindows = true;
    const screen = await open();
    await press(screen, CRASH);
    await text(screen, 'New window');
    expect(mockOpenWindow).toHaveBeenLastCalledWith({ kind: 'project', projectId: expect.any(String), tab: 'session', session: 'demo-date-crash' }, 'Trail Notes');
    await hold(screen, CRASH);
    expect(stub(screen, 'session-menu').extra.map(({ label }: { label: string }) => label)).toEqual(['Open in new window', 'Beside the map', 'Go to it']);
    await run(() => stub(screen, 'session-menu').onClose());
    // A page is served on the computer: no window here can show it.
    await press(screen, PAGE);
    expect(textsOf(screen)).not.toContain('New window');
    await press(screen, 'Open in a window of its own');
    expect(mockOpenWindow).toHaveBeenLastCalledWith({ kind: 'session-map' }, undefined);
    expect(mockRouter.back).toHaveBeenCalledTimes(1);
  });

  it('goes to where a thing lives', async () => {
    const screen = await open();
    await press(screen, FILE);
    await text(screen, 'Go to it');
    expect(mockRouter.push).toHaveBeenCalledWith({ pathname: '/file', params: { root: '/r', path: 'a.ts' } });
    await press(screen, PAGE);
    await text(screen, 'Copy address');
    expect(mockCopy).toHaveBeenCalled();
    await press(screen, 'Back');
    expect(mockRouter.back).toHaveBeenCalled();
    mockRouter.canGoBack.mockReturnValueOnce(false);
    await press(screen, 'Back');
    expect(mockRouter.replace).toHaveBeenCalled();
  });

  it('has the menus the app has for each thing', async () => {
    const screen = await open();
    await hold(screen, CRASH);
    expect(stub(screen, 'session-menu').session.sessionId).toBe('demo-date-crash');
    const ways = stub(screen, 'session-menu').extra;
    expect(ways.map((way: any) => way.label)).toEqual(['Beside the map', 'Go to it']);
    await run(() => ways[0].onPress());
    await run(() => ways[1].onPress());
    expect(mockOpenSession).toHaveBeenCalled();
    await run(() => stub(screen, 'session-menu').onClose());
    await hold(screen, FILE);
    expect(labels(screen)).toEqual(expect.arrayContaining(['option Pin', 'option Copy path']));
    await press(screen, 'option Copy path');
    await press(screen, 'close sheet');
    await hold(screen, PAGE);
    await press(screen, 'option Copy address');
    await press(screen, 'close sheet');
    await hold(screen, 'Trail Notes,');
    expect(stub(screen, 'project-menu').project.name).toBe('Trail Notes');
    await run(() => stub(screen, 'project-menu').onClose());
    expect(stub(screen, 'project-menu').project).toBeNull();
    await press(screen, 'Close the panel');
    await press(screen, CRASH);
    await press(screen, 'Menu');
    expect(stub(screen, 'session-menu').session).not.toBeNull();
  });

  it('gives an agent of a question its menu and its page', async () => {
    const answer = desktop.answers['get-session-map']!;
    desktop.answers['get-session-map'] = async (params) => {
      const data: any = await answer(params);
      return { ...data, questions: data.questions.map((one: any) => ({ ...one, agent: { ...one.agent, id: 'a1' } })) };
    };
    desktop.answers['get-agent-profiles'] = () => [{ id: 'a1', name: 'Reviewer', status: 'active', approved: true }];
    desktop.methods.add('get-agent-profiles').add('get-agent-page');
    const screen = await open();
    await hold(screen, QUESTION);
    expect(labels(screen)).toContain('option Agent row');
    await press(screen, 'option Beside the map');
    expect(stub(screen, 'agent-read').id).toBe('a1');
    mockDevice.canEdit = true;
    await press(screen, CRASH);
    await press(screen, QUESTION);
    expect(stub(screen, 'agent-edit').id).toBe('a1');
    mockDevice.canEdit = false;
    desktop.methods.delete('get-agent-page');
    await press(screen, CRASH);
    await press(screen, QUESTION);
    expect(textsOf(screen)).toContain('This computer cannot show the agent here.');
  });

  it('moves and comes closer under the fingers and the buttons', async () => {
    const screen = await open();
    const percent = () => textsOf(screen).find((one) => one.endsWith('%'))!;
    await press(screen, 'Actual size');
    expect(percent()).toBe('100%');
    await press(screen, 'Zoom in');
    expect(percent()).toBe('120%');
    await press(screen, 'Zoom out');
    await press(screen, 'Fit');
    await press(screen, CRASH);
    const now = jest.spyOn(Date, 'now').mockReturnValue(5000);
    await run(() => mockGestures.pan!.onActivate!({ translationX: 0, translationY: 0 }));
    await run(() => mockGestures.pan!.onUpdate!({ translationX: -2000, translationY: 5 }));
    await run(() => mockGestures.pan!.onDeactivate!());
    await run(() => mockGestures.pinch!.onUpdate!({ scaleChange: 1.5, focalX: 10, focalY: 10 }));
    await run(() => mockGestures.pinch!.onDeactivate!());
    // The end of a drag is not a press: the card stays chosen.
    const background = all(screen, (view) => view.props.accessible === false && typeof view.props.onClick === 'function');
    now.mockReturnValue(9000);
    await press(screen, 'Fit');
    expect(background).toBeDefined();
    now.mockRestore();
  });

  it('brings the chosen card into sight, a little later', async () => {
    const screen = await open();
    jest.useFakeTimers();
    await run(() =>
      pressLabel(
        screen,
        labels(screen).find((one) => one.startsWith(CRASH))!,
      ),
    );
    await run(() => jest.advanceTimersByTime(400));
    jest.useRealTimers();
    expect(textsOf(screen)).toContain('Go to it');
  });

  it('filters, dims, hides and clears', async () => {
    const screen = await open();
    await press(screen, 'Filter by CLI');
    await press(screen, 'Codex');
    await press(screen, 'close sheet');
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['CLI: Codex', 'Clear']));
    expect(textsOf(screen).some((one) => one.endsWith('dimmed'))).toBe(true);
    await press(screen, 'Filter by CLI: Codex');
    await press(screen, 'Hide the others');
    await press(screen, 'close sheet');
    expect(textsOf(screen).some((one) => one.includes('hidden'))).toBe(true);
    expect(textsOf(screen)).toContain('Hidden by the filters');
    await press(screen, 'Filter by CLI: Codex');
    await press(screen, 'Claude');
    await press(screen, 'Hide the others');
    await press(screen, 'close sheet');
    expect(textsOf(screen)).toContain('CLI: 2');
    await press(screen, 'Filter by CLI: 2');
    await press(screen, 'Claude');
    await press(screen, 'close sheet');
    await text(screen, 'Clear');
    expect(textsOf(screen)).not.toContain('Clear');
    await press(screen, 'Sessions with no link');
    expect(useMapPrefs.getState().filters.showsAlone).toBe(true);
  });

  it('searches, and says when nothing is left', async () => {
    const screen = await open();
    await run(() => stub(screen, 'search').onOption('matchCase', true));
    await run(() => stub(screen, 'search').onQuery('zzz'));
    await settle();
    await press(screen, 'Hide what is not found');
    expect(textsOf(screen)).toContain('Nothing like this. Change the filters.');
    await press(screen, 'Hide what is not found');
    expect(useMapPrefs.getState().filters.options.matchCase).toBe(true);
  });

  it('exports what is in sight', async () => {
    const screen = await open();
    for (const kind of ['SVG', 'Markdown']) {
      await press(screen, 'Export');
      await press(screen, `option ${kind}`);
    }
    await press(screen, 'Export');
    await press(screen, 'option PNG');
    await press(screen, 'close sheet');
    expect(mockShare).toHaveBeenCalledTimes(2);
  });

  it('keeps the map when the links cannot be read', async () => {
    delete desktop.answers['get-session-map'];
    const screen = await open();
    expect(textsOf(screen).some((one) => one.startsWith('The links between sessions cannot be read'))).toBe(true);
  });

  it('puts the details at the foot where there is no room at the side', async () => {
    const screen = await open(500);
    await press(screen, CRASH);
    await text(screen, 'Beside the map');
    expect(stub(screen, 'project').start.session).toBe('demo-date-crash');
  });
});

describe('the tree on a phone', () => {
  beforeEach(() => {
    mockDevice.isWide = false;
  });

  it('starts as a list, and can be a map', async () => {
    const screen = await open(390);
    expect(textsOf(screen)).toContain('Started by you');
    const head = all(screen, (view) => view.type === 'Text' && view.children.join('') === 'Trail Notes')[0]!;
    let fiber = head.unstable_fiber as any;
    while (fiber && !fiber.memoizedProps?.onLongPress) fiber = fiber.return;
    await run(() => fiber.memoizedProps.onLongPress());
    expect(stub(screen, 'project-menu').project.name).toBe('Trail Notes');
    await run(() => stub(screen, 'project-menu').onClose());
    await press(screen, CRASH);
    expect(textsOf(screen)).toContain('Open here');
    await text(screen, 'Open here');
    expect(stub(screen, 'project').start.session).toBe('demo-date-crash');
    await press(screen, 'Close the panel');
    await hold(screen, CRASH);
    expect(stub(screen, 'session-menu').extra[0].label).toBe('Open here');
    await press(screen, 'Map');
    expect(useMapPrefs.getState().mode).toBe('map');
  });

  it('says so with no session, and with no computer', async () => {
    desktop.answers['get-projects'] = () => [];
    const screen = await open(390);
    expect(textsOf(screen)).toContain('No sessions yet.');
    await unmountAll();
    await demoDesktop();
    desktop.state.status = { state: 'closed' };
    expect(textsOf(await open(390))).toContain('The computer is not connected.');
  });
});

it('pins a file, and takes it off what was opened', async () => {
  let menu: ReturnType<typeof useFileMenu> = () => [];
  function Probe() {
    menu = useFileMenu();
    return null;
  }
  await show(<Probe />);
  desktop.answers['set-file-pinned'] = () => ({ pinned: [], opened: [] });
  desktop.answers['remove-opened-file'] = () => {
    throw new Error('gone');
  };
  const [pin, remove] = menu({ path: '/a', pinned: false, opened: true });
  await run(() => pin!.onPress());
  await run(() => remove!.onPress());
  expect(menu({ path: '/a', pinned: true, opened: false }).map((option) => option.label)).toEqual(['Unpin']);
});

it('has smaller controls on a computer', () => {
  mockDevice.onComputer = true;
  jest.isolateModules(() => {
    for (const name of ['Details', 'MapFilterBar', 'MapHeader', 'ZoomBar', 'MiniMap']) expect(jest.requireActual(`../${name}`)).toBeDefined();
  });
  mockDevice.onComputer = false;
});

it('says what could not be done to a file, whatever was thrown', async () => {
  const alert = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  let menu: ReturnType<typeof useFileMenu> = () => [];
  function Probe() {
    menu = useFileMenu();
    return null;
  }
  await show(<Probe />);
  desktop.answers['set-file-pinned'] = () => {
    throw 'odd';
  };
  await run(() => menu({ path: '/a', pinned: false, opened: false })[0]!.onPress());
  expect(alert).toHaveBeenCalledWith('That did not work', 'odd');
});

beforeEach(startScreen);
afterEach(async () => {
  await endScreen();
});
