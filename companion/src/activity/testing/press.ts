// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import type { createRoot } from 'test-renderer';

// A tap for the component tests of the Activity tab: the test renderer has host views only, so the press is found on the component
// that holds the text, walking up to the first one that can be pressed.

type Renderer = ReturnType<typeof createRoot>;
type Fiber = { memoizedProps?: { onPress?: () => void; disabled?: boolean }; return: Fiber | null };

/** The words on the screen, in the order they are drawn. */
export const textsOf = (renderer: Renderer): string[] => renderer.container.queryAll((node) => node.type === 'Text').map((node) => node.children.join(''));

/** The press handler above a text, or null when what holds it cannot be pressed (or is shut). */
function handlerAbove(fiber: Fiber | null): (() => void) | null {
  for (let at = fiber; at; at = at.return) {
    const props = at.memoizedProps;
    if (typeof props?.onPress === 'function') return props.disabled ? null : props.onPress;
  }
  return null;
}

type Test = Parameters<Renderer['container']['queryAll']>[0];

/** Taps the first view that `is` finds; false when there is none, or what holds it is not pressable. */
async function pressFirst(renderer: Renderer, is: Test): Promise<boolean> {
  const press = handlerAbove((renderer.container.queryAll(is)[0]?.unstable_fiber as Fiber | undefined) ?? null);
  if (!press) return false;
  await act(async () => {
    press();
  });
  return true;
}

/** Taps the first text that says `label`. */
export const pressText = (renderer: Renderer, label: string): Promise<boolean> => pressFirst(renderer, (node) => node.type === 'Text' && node.children.join('') === label);

/** Taps the first button without words that a screen reader calls `label`. */
export const pressLabel = (renderer: Renderer, label: string): Promise<boolean> => pressFirst(renderer, (node) => node.props.accessibilityLabel === label);
