// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session map's screen is drawn over in its tests, and how they touch it. A test of the screen imports this
// before anything else.
import { expect, jest } from '@jest/globals';
import { act, type ReactNode } from 'react';

import { pressLabel, pressText } from '@/activity/testing/press';
import { settle, show, unmountAll } from '@/agents/testing/desktop';
import SessionMapRoute from '@/app/session-map';
import { useMapPrefs } from '@/session-map/prefs';
import { demoDesktop, stopDemo } from '@/session-map/testing/demo-desktop';
import { NO_FILTERS } from '@axiboard/shared/session-map/filters';

/** The device of a test: what it is like. */
export const mockDevice = { hasWindows: false, isInWindow: false, isWide: true, onComputer: false, isShown: false, canEdit: false };

export const mockRouter = { push: jest.fn(), replace: jest.fn(), back: jest.fn(), canGoBack: jest.fn(() => true) };
jest.mock('expo-router', () => ({
  get router() {
    return mockRouter;
  },
  useNavigation: () => ({}),
  Stack: { Screen: () => null },
}));
export const mockOpenSession = jest.fn();
jest.mock('@/projects/open-session', () => ({ openSessionFromTabs: () => mockOpenSession() }));
jest.mock('@/layout/size', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useLayoutClass: () => (mockDevice.isWide ? 'expanded' : 'compact'), AreaWidth: createContext(null) };
});
jest.mock('@/shell/words', () => ({
  get ON_COMPUTER() {
    // Read first as the modules load, before the switches are there.
    return mockDevice?.onComputer ?? false;
  },
}));
export let mockWheel: { pan(dx: number, dy: number): void; zoom(factor: number, point: { x: number; y: number }): void };
jest.mock('@/session-map/wheel', () => ({ useWheel: (_over: unknown, wheel: typeof mockWheel) => (mockWheel = wheel) }));
jest.mock('@/layout/shown', () => ({ useShown: () => mockDevice.isShown, useScreenShown: () => true }));
jest.mock('@/store/connection', () => jest.requireActual<typeof import('@/agents/testing/desktop')>('@/agents/testing/desktop').connection);
jest.mock('@expo/vector-icons/Ionicons', () => ({ __esModule: true, default: () => null }));
jest.mock('react-native-safe-area-context', () => {
  const { createContext } = jest.requireActual<typeof import('react')>('react');
  return { useSafeAreaInsets: () => ({ top: 0, bottom: 0, left: 0, right: 0 }), SafeAreaInsetsContext: createContext(null) };
});
export const mockGestures: Record<string, Record<string, (event?: unknown) => void>> = {};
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
export const mockShare = jest.fn(async () => {});
jest.mock('@/files/download', () => ({ shareFrom: () => mockShare() }));
export const mockCopy = jest.fn(async () => true);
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
jest.mock('../InProject', () => {
  const { createElement } = jest.requireActual<typeof import('react')>('react');
  // Its header closes the panel.
  return { InProject: (props: { onClose: () => void }) => createElement('Stub', { ...props, name: 'project', accessibilityLabel: 'Close the panel', onPress: props.onClose }) };
});
export const mockOpenWindow = jest.fn<(spec: unknown, name?: string) => boolean>(() => true);
jest.mock('@/windows/open', () => ({ useCanOpenWindows: () => mockDevice.hasWindows, openWindow: (spec: unknown, name?: string) => mockOpenWindow(spec, name) }));
jest.mock('@/components/session/SessionColumn', () => ({ SessionColumn: mockNamed('session') }));
jest.mock('@/components/agents/roster/AgentPage', () => ({ AgentPage: mockNamed('agent-edit') }));
jest.mock('@/components/agents/roster/AgentReadOnly', () => ({ AgentReadOnly: mockNamed('agent-read') }));
jest.mock('@/components/SessionActions', () => ({ SessionActions: mockNamed('session-menu') }));
jest.mock('@/components/project/ProjectActions', () => ({ ProjectActions: mockNamed('project-menu') }));
jest.mock('@/agents/queries', () => ({ useCanEditAgents: () => mockDevice.canEdit }));
jest.mock('@/agents/roster/useAgentCommands', () => ({ useAgentCommands: () => ({ rowMenu: () => [{ label: 'Agent row', onPress: () => {} }] }) }));
jest.mock('@/components/Sheet', () => {
  const { createElement, Fragment } = jest.requireActual<typeof import('react')>('react');
  return {
    Sheet: ({ visible, options = [], children, onClose }: { visible: boolean; options?: { label: string; onPress: () => void }[]; children?: ReactNode; onClose: () => void }) =>
      visible ? createElement(Fragment, null, createElement('Option', { accessibilityLabel: 'close sheet', onPress: onClose }), ...options.map(({ label, onPress }) => createElement('Option', { key: label, accessibilityLabel: `option ${label}`, onPress })), children) : null,
  };
});

export type Screen = Awaited<ReturnType<typeof show>>;
type View = ReturnType<Screen['container']['queryAll']>[number];
export const all = (screen: Screen, is: (view: View) => boolean) => screen.container.queryAll(is);
export const labels = (screen: Screen) => all(screen, (view) => typeof view.props.accessibilityLabel === 'string').map((view) => view.props.accessibilityLabel as string);
export const stub = (screen: Screen, name: string) => all(screen, (view) => view.type === 'Stub' && view.props.name === name)[0]?.props as any;
export const run = (action: () => unknown) => act(async () => void action());
/** Presses the first button whose label starts so. */
export async function press(screen: Screen, start: string) {
  const label = labels(screen).find((one) => one.startsWith(start));
  if (!label) throw new Error(`No "${start}" in: ${labels(screen).join(' / ')}`);
  await pressLabel(screen, label);
  await settle();
}
export async function hold(screen: Screen, start: string) {
  const view = all(screen, (one) => String(one.props.accessibilityLabel ?? '').startsWith(start))[0]!;
  let fiber = view.unstable_fiber as any;
  while (fiber && !fiber.memoizedProps?.onLongPress) fiber = fiber.return;
  await run(() => fiber?.memoizedProps.onLongPress());
  await settle();
}
export const layouts = async (screen: Screen, width: number, height = 900) => {
  for (const view of all(screen, (one) => typeof one.props.onLayout === 'function')) await run(() => (view.props.onLayout as any)({ nativeEvent: { layout: { width, height } } }));
  await settle();
};
export const text = async (screen: Screen, words: string) => {
  expect(await pressText(screen, words)).toBe(true);
  await settle();
};

export async function open(width = 1200) {
  const screen = await show(<SessionMapRoute />);
  await settle();
  await layouts(screen, width);
  return screen;
}

export const CRASH = 'Fix date picker crash,';
export const QUESTION = 'Question to Reviewer';
export const FILE = 'tileCache.ts,';
export const DOC = 'README.md,';
export const PAGE = 'localhost:5173,';

export async function startScreen(): Promise<void> {
  await demoDesktop();
  mockDevice.isWide = true;
  mockDevice.hasWindows = false;
  mockDevice.isShown = false;
  mockDevice.canEdit = false;
  useMapPrefs.setState({ mode: null, filters: NO_FILTERS });
}

export async function endScreen(): Promise<void> {
  await unmountAll();
  stopDemo();
  jest.clearAllMocks();
}
