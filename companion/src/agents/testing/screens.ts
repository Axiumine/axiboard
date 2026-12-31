// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';

import { settle, type show } from './desktop';

// What a user does on a screen of Ask, Learn, Export and Import, beside the taps of activity/testing/press.

type Screen = Awaited<ReturnType<typeof show>>;
type Node = ReturnType<Screen['container']['queryAll']>[number];

export const labelled = (screen: Screen, label: string): Node | undefined => screen.container.queryAll((node) => node.props.accessibilityLabel === label)[0];

export const field = (screen: Screen, label: string): Node | undefined => screen.container.queryAll((node) => node.type === 'TextInput' && node.props.accessibilityLabel === label)[0];

export async function type(screen: Screen, label: string, text: string): Promise<void> {
  await act(async () => field(screen, label)!.props.onChangeText(text));
  await settle();
}

export async function blur(screen: Screen, label: string): Promise<void> {
  await act(async () => field(screen, label)!.props.onBlur?.({}));
  await settle();
}

/** Whether the button that says `label` is shut; undefined when there is none. */
export function isOff(screen: Screen, label: string): boolean | undefined {
  type Fiber = { memoizedProps?: { onPress?: unknown; disabled?: boolean }; return: Fiber | null };
  const text = screen.container.queryAll((node) => node.type === 'Text' && node.children.join('') === label)[0];
  // A button that is busy draws a spinner in place of its words.
  let at = (text?.unstable_fiber as unknown as Fiber | undefined) ?? null;
  while (at && typeof at.memoizedProps?.onPress !== 'function') at = at.return;
  return at ? !!at.memoizedProps!.disabled : undefined;
}

/** Holds an answer back until the test gives it. */
export function held<T>(): { answer: () => Promise<T>; give: (value: T) => Promise<void>; refuse: (message: string) => Promise<void> } {
  let resolve!: (value: T) => void;
  let reject!: (error: Error) => void;
  const promise = new Promise<T>((yes, no) => {
    resolve = yes;
    reject = no;
  });
  return {
    answer: () => promise,
    give: async (value) => {
      await act(async () => resolve(value));
      await settle();
    },
    refuse: async (message) => {
      await act(async () => reject(new Error(message)));
      await settle();
    },
  };
}
