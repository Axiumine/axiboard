// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the tests of an agent's list, page, settings and words share: a router that can be watched, the profiles of a
// made-up computer, and the ways to touch a control. A test puts the router in place with
//   jest.mock('expo-router', () => jest.requireActual<typeof import('@/agents/testing/roster-words')>('@/agents/testing/roster-words').expoRouter);
import { jest } from '@jest/globals';
import { act } from 'react';
import { Alert, type AlertButton } from 'react-native';
import type { createRoot } from 'test-renderer';

import type { AgentFigures, AgentProfile, AgentProfileRow } from '@axiboard/shared/agent-profile';
import { desktop, settle } from './desktop';

export const nav = {
  push: jest.fn<(to: unknown) => void>(),
  replace: jest.fn<(to: unknown) => void>(),
  back: jest.fn(),
  setParams: jest.fn<(params: Record<string, unknown>) => void>(),
  canGoBack: true,
  focused: true,
  params: {} as Record<string, string | undefined>,
  titles: [] as string[],
  /** What runs when the screen is left while something holds it; null when nothing does. */
  leave: null as null | ((event: { repeat: () => void }) => void),
};

type Options = { title?: string; headerRight?: () => React.ReactNode };

export const expoRouter = {
  router: { push: (to: unknown) => nav.push(to), replace: (to: unknown) => nav.replace(to), back: () => nav.back(), canGoBack: () => nav.canGoBack },
  Stack: {
    Screen: ({ options }: { options: Options }) => {
      nav.titles.push(options.title ?? '');
      return options.headerRight?.() ?? null;
    },
  },
  useLocalSearchParams: () => nav.params,
  useNavigation: () => ({ setParams: (params: Record<string, unknown>) => nav.setParams(params), isFocused: () => nav.focused }),
  usePreventRemove: (held: boolean, ask: (event: { repeat: () => void }) => void) => {
    nav.leave = held ? ask : null;
  },
};

export function resetNav(): void {
  nav.push.mockClear();
  nav.replace.mockClear();
  nav.back.mockClear();
  nav.setParams.mockClear();
  Object.assign(nav, { canGoBack: true, focused: true, params: {}, titles: [], leave: null });
}

/** The alerts raised, none of them shown. */
export function watchAlerts() {
  const spy = jest.spyOn(Alert, 'alert').mockImplementation(() => {});
  spy.mockClear();
  return {
    spy,
    last: () => spy.mock.calls.at(-1)!.slice(0, 2),
    /** Presses the button of the last alert that says `label`. */
    press: async (label: string) => {
      const buttons = spy.mock.calls.at(-1)![2] as AlertButton[];
      await act(async () => {
        buttons.find((button) => button.text === label)!.onPress?.();
      });
      await settle();
    },
  };
}

export const profile = (over: Partial<AgentProfile> = {}): AgentProfile => ({
  id: 'a1',
  slug: 'reviewer',
  name: 'Reviewer',
  role: 'Reads the changes',
  instructions: 'Read the diff.',
  revision: 2,
  cli: 'claude',
  model: '',
  effort: '',
  claudeConfigDir: '',
  permissions: {},
  toolGroups: null,
  callable: true,
  proposes: false,
  icon: 'search',
  color: 'blue',
  status: 'active',
  sortOrder: 0,
  origin: 'user',
  approved: true,
  catalogId: null,
  firstUsedAt: null,
  createdAt: '2026-12-01T10:00:00.000Z',
  updatedAt: '2026-12-02T10:00:00.000Z',
  ...over,
});

export const figures = (over: Partial<AgentFigures> = {}): AgentFigures => ({ memory: 0, proposals: 0, skills: 0, actions: 0, sessions: 0, running: 0, attention: 0, ...over });

export function row(over: Partial<Omit<AgentProfileRow, 'figures'>> & { figures?: Partial<AgentFigures> } = {}): AgentProfileRow {
  const { instructions: _left, ...rest } = profile();
  const { figures: own, ...fields } = over;
  return { ...rest, scheduled: false, ...fields, figures: figures(own) };
}

/** A computer that has exactly the methods of `answers`. */
export function computer(answers: Record<string, (params: any[]) => unknown>): void {
  desktop.answers = { ...answers };
  desktop.methods = new Set(Object.keys(answers));
}

export type Screen = ReturnType<typeof createRoot>;
type Fiber = { memoizedProps?: Record<string, any>; return: Fiber | null };

function fiberWith(renderer: Screen, label: string, prop: string): Fiber | null {
  // A field's name is often written above it too: the control that has that name first, then the text.
  const host = renderer.container.queryAll((node) => node.props.accessibilityLabel === label)[0] ?? renderer.container.queryAll((node) => node.type === 'Text' && node.children.join('') === label)[0];
  let at = (host?.unstable_fiber ?? null) as unknown as Fiber | null;
  while (at && typeof at.memoizedProps?.[prop] !== 'function') at = at.return;
  return at;
}

/** The props of the control that a text or a screen reader's name `label` belongs to, the one that has `prop`. */
export const propsOf = (renderer: Screen, label: string, prop = 'onPress'): Record<string, any> | undefined => fiberWith(renderer, label, prop)?.memoizedProps;

/** Calls a handler of a control, as a touch or the keyboard would. */
export async function fire(renderer: Screen, label: string, prop: string, ...args: unknown[]): Promise<void> {
  const props = propsOf(renderer, label, prop);
  if (!props) throw new Error(`Nothing called "${label}" has ${prop}`);
  await act(async () => {
    props[prop](...args);
  });
  await settle();
}

/** Two taps before the screen is drawn again. */
export async function tapTwice(renderer: Screen, label: string): Promise<void> {
  const press = propsOf(renderer, label)!.onPress;
  await act(async () => {
    press();
    press();
  });
  await settle();
}

export const type = (renderer: Screen, label: string, text: string) => fire(renderer, label, 'onChangeText', text);

/** A promise answered by hand: the computer that is slow. */
export function later<T = unknown>() {
  let give!: (value: T) => void;
  let fail!: (error: Error) => void;
  const promise = new Promise<T>((resolve, reject) => {
    give = resolve;
    fail = reject;
  });
  return { promise, give, fail };
}
