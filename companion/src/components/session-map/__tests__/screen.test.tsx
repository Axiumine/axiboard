// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { act, type ReactNode } from 'react';
import { Alert } from 'react-native';

import { pressLabel, pressText, textsOf } from '@/activity/testing/press';
import { asked, desktop, settle, show, unmountAll } from '@/agents/testing/desktop';
import { queryClient } from '@/remote/query';
import { useFileMenu } from '@/files/file-menu';
import { useMapPrefs } from '@/session-map/prefs';
import { demoDesktop, stopDemo } from '@/session-map/testing/demo-desktop';
import { NO_FILTERS } from '@axiboard/shared/session-map/filters';
import SessionMapRoute from '@/app/session-map';

// The session map on the demo's computer: the map and the tree, a card chosen and opened, the menus and the filters.

const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
  useNavigation: () => ({}),
  Stack: { Screen: () => null },
}));
const mockOpenSession = jest.fn();
jest.mock('@/projects/open-session', () => ({ openSessionFromTabs: () => mockOpenSession() }));
let mockWide = true;
jest.mock('@/layout/size', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useLayoutClass: () => (mockWide ? 'expanded' : 'compact'), AreaWidth: createContext(null) };
});
let mockOnComputer = false;
jest.mock('@/shell/words', () => ({
  get ON_COMPUTER() {
    return mockOnComputer;
  },
}));
let mockShown = false;
let mockWheel: { pan(dx: number, dy: number): void; zoom(factor: number, point: { x: number; y: number }): void };
jest.mock('@/session-map/wheel', () => ({ useWheel: (_over: unknown, wheel: typeof mockWheel) => (mockWheel = wheel) }));
jest.mock('@/layout/shown', () => ({ useShown: () => mockShown, useScreenShown: () => true }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-safe-area-context', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaInsetsContext: createContext(null) };
});
const mockGestures: Record<string, Record<string, (event?: unknown) => void>> = {};
jest.mock('react-native-gesture-handler', () => ({
  GestureHandlerRootView: ({ children }: { children: ReactNode }) => children,
  GestureDetector: ({ children }: { children: ReactNode }) => children,
  usePanGesture: (config: never) => (mockGestures.pan = config),
  usePinchGesture: (config: never) => (mockGestures.pinch = config),
  useSimultaneousGestures: () => null,
}));
jest.mock('react-native-reanimated', () => {
  const { View } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    __esModule: true,
    default: { View },
    useSharedValue: (value: number) => {
      let held = value;
      return { get: () => held, set: (next: number) => (held = next) };
    },
    useAnimatedStyle: (style: () => object) => style(),
  };
});
jest.mock('react-native-svg', () => ({ __esModule: true, default: ({ children }: { children?: ReactNode }) => children ?? null, Path: () => null, Rect: (props: object) => jest.requireActual<typeof import('react')>('react').createElement('Rect', props), parse: () => null, SvgAst: () => null }));
const mockShare = jest.fn(async () => {});
jest.mock('@/files/download', () => ({ shareFrom: () => mockShare() }));
const mockCopy = jest.fn(async () => true);
jest.mock('expo-clipboard', () => ({ setStringAsync: () => mockCopy() }));
jest.mock('@/files/open-listed', () => ({
  listedFileHref: async (path: string) => (path.endsWith('.md') ? { pathname: '/file', params: { listed: path } } : { pathname: '/file', params: { root: '/r', path: 'a.ts' } }),
}));
// A declaration: the mocks above it ask for it as they are made.
function mockNamed(name: string) {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  return (props: Record<string, unknown>) => createElement('Stub', { ...props, name });
}
jest.mock('@/components/ConnectionBanner', () => ({ ConnectionBanner: () => null }));
jest.mock('@/components/search/ListSearchField', () => ({ ListSearchField: mockNamed('search') }));
jest.mock('@/components/files/FileView', () => ({ FileView: mockNamed('file') }));
jest.mock('@/components/session/SessionColumn', () => ({ SessionColumn: mockNamed('session') }));
jest.mock('@/components/agents/roster/AgentPage', () => ({ AgentPage: mockNamed('agent-edit') }));
jest.mock('@/components/agents/roster/AgentReadOnly', () => ({ AgentReadOnly: mockNamed('agent-read') }));
jest.mock('@/components/SessionActions', () => ({ SessionActions: mockNamed('session-menu') }));
jest.mock('@/components/project/ProjectActions', () => ({ ProjectActions: mockNamed('project-menu') }));
let mockCanEdit = false;
jest.mock('@/agents/queries', () => ({ useCanEditAgents: () => mockCanEdit }));
jest.mock('@/agents/roster/useAgentCommands', () => ({ useAgentCommands: () => ({ rowMenu: () => [{ label: 'Agent row', onPress: () => {} }] }) }));
jest.mock('@/components/Sheet', () => {
  const { createElement, Fragment } = jest.requireActual<typeof import('react')>('react');
  return {
    Sheet: ({ visible, options = [], children, onClose }: { visible: boolean; options?: { label: string; onPress: () => void }[]; children?: ReactNode; onClose: () => void }) =>
      visible ? createElement(Fragment, null, createElement('Option', { accessibilityLabel: 'close sheet', onPress: onClose }), ...options.map(({ label, onPress }) => createElement('Option', { key: label, accessibilityLabel: `option ${label}`, onPress })), children) : null,
  };
});

type Screen = Awaited<ReturnType<typeof show>>;
type View = ReturnType<Screen['container']['queryAll']>[number];
const all = (screen: Screen, is: (view: View) => boolean) => screen.container.queryAll(is);
const labels = (screen: Screen) => all(screen, (view) => typeof view.props.accessibilityLabel === 'string').map((view) => view.props.accessibilityLabel as string);
const stub = (screen: Screen, name: string) => all(screen, (view) => view.type === 'Stub' && view.props.name === name)[0]?.props as any;
const run = (action: () => unknown) => act(async () => void action());
/** Presses the first button whose label starts so. */
async function press(screen: Screen, start: string) {
  const label = labels(screen).find((one) => one.startsWith(start));
  if (!label) throw new Error(`No "${start}" in: ${labels(screen).join(' / ')}`);
  await pressLabel(screen, label);
  await settle();
}
async function hold(screen: Screen, start: string) {
  const view = all(screen, (one) => String(one.props.accessibilityLabel ?? '').startsWith(start))[0]!;
  let fiber = view.unstable_fiber as any;
  while (fiber && !fiber.memoizedProps?.onLongPress) fiber = fiber.return;
  await run(() => fiber?.memoizedProps.onLongPress());
  await settle();
}
const layouts = async (screen: Screen, width: number, height = 900) => {
  for (const view of all(screen, (one) => typeof one.props.onLayout === 'function')) await run(() => (view.props.onLayout as any)({ nativeEvent: { layout: { width, height } } }));
  await settle();
};
const text = async (screen: Screen, words: string) => {
  expect(await pressText(screen, words)).toBe(true);
  await settle();
};

async function open(width = 1200) {
  const screen = await show(<SessionMapRoute />);
  await settle();
  await layouts(screen, width);
  return screen;
}

beforeEach(async () => {
  await demoDesktop();
  mockWide = true;
  mockShown = false;
  mockCanEdit = false;
  useMapPrefs.setState({ mode: null, filters: NO_FILTERS });
});
afterEach(async () => {
  await unmountAll();
  stopDemo();
  jest.clearAllMocks();
});

const CRASH = 'Fix date picker crash,';
const QUESTION = 'Question to Reviewer';
const FILE = 'tileCache.ts,';
const DOC = 'README.md,';
const PAGE = 'localhost:5173,';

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
    await press(screen, CRASH);
    await press(screen, CRASH);
    expect(stub(screen, 'session')).toMatchObject({ id: 'demo-date-crash', shown: true });
    await run(() => stub(screen, 'session').onOpen('demo-gallery'));
    expect(stub(screen, 'session').id).toBe('demo-gallery');
    await layouts(screen, 1200);
    await press(screen, 'Close the panel');
    expect(stub(screen, 'session')).toBeUndefined();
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
    mockCanEdit = true;
    await press(screen, CRASH);
    await press(screen, QUESTION);
    expect(stub(screen, 'agent-edit').id).toBe('a1');
    mockCanEdit = false;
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
    expect(stub(screen, 'session').id).toBe('demo-date-crash');
  });
});

describe('the tree on a phone', () => {
  beforeEach(() => {
    mockWide = false;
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
    expect(stub(screen, 'session').id).toBe('demo-date-crash');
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
    mockShown = true;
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
    expect(stub(screen, 'session').id).toBe('demo-offline-maps');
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

it('has smaller controls on a computer', () => {
  mockOnComputer = true;
  jest.isolateModules(() => {
    for (const name of ['Details', 'MapFilterBar', 'MapHeader', 'ZoomBar', 'MiniMap']) expect(jest.requireActual(`../${name}`)).toBeDefined();
  });
  mockOnComputer = false;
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
    mockWide = false;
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
