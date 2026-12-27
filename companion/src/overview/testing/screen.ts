// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, type ReactElement } from 'react';
import { jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

// What a part of the Overview shows, and a finger on it, for the component tests: what is drawn is found by its words, or by
// the name a screen reader gives it.

type Node = ReturnType<ReturnType<typeof createRoot>['container']['queryAll']>[number];
type Props = Record<string, unknown>;
type Fiber = { memoizedProps?: Props | null; return: Fiber | null };

const textOf = (node: Node | string): string => (typeof node === 'string' ? node : node.children.map(textOf).join(''));

/** The handler of that name on what holds the node, from the node up. */
function handlerOver(node: Node, name: string): ((event?: unknown) => unknown) | null {
  for (let at = node.unstable_fiber as Fiber | null; at; at = at.return) {
    const props = at.memoizedProps;
    if (typeof props?.[name] === 'function') return props.disabled ? null : (props[name] as () => unknown);
    // What is pressed, and does nothing with this.
    if (typeof props?.onPress === 'function') return null;
  }
  return null;
}

export function newScreen() {
  const root = createRoot();
  const all = (match: (node: Node) => boolean = () => true): Node[] => root.container.queryAll(match);
  const isText = (node: Node | null): boolean => node?.type === 'Text';
  const labelled = (name: string): Node[] => all(({ props }) => props.accessibilityLabel === name || props['aria-label'] === name);
  const written = (text: string): Node[] => all((node) => isText(node) && textOf(node) === text);

  /** By the name a screen reader gives it, else by its words; `at` is for the one after others with the same name. */
  function find(name: string, at = 0): Node {
    const named = labelled(name);
    const isInside = (node: Node | null): boolean => node !== null && (named.includes(node) || isInside(node.parent));
    const found = [...named, ...written(name).filter((node) => !isInside(node))][at];
    if (!found) throw new Error(`“${name}” is not on screen. There is: ${texts().join(' | ')} — ${labels().join(' | ')}`);
    return found;
  }
  const texts = (): string[] =>
    all((node) => isText(node) && !isText(node.parent))
      .map(textOf)
      .filter(Boolean);
  const labels = (): string[] => all(({ props }) => typeof props.accessibilityLabel === 'string').map(({ props }) => props.accessibilityLabel as string);

  const does = (name: string, event: string, given?: unknown, at = 0): Promise<void> =>
    act(async () => {
      const handler = handlerOver(find(name, at), event);
      if (!handler) throw new Error(`“${name}” has no ${event}`);
      // The end of what it starts comes with what the test does next.
      void handler(given);
    });

  const pass = (ms: number) =>
    act(async () => {
      await jest.advanceTimersByTimeAsync(ms);
    });

  return {
    /** So much time goes by, of a clock that is held still (jest.useFakeTimers). */
    pass,
    /** A press that is not the second of a double tap. */
    tap: async (name: string, at = 0) => {
      await pass(400);
      await does(name, 'onPress', undefined, at);
    },
    draw: (what: ReactElement) =>
      act(async () => {
        root.render(what);
      }),
    clear: () =>
      act(async () => {
        root.unmount();
      }),
    all,
    find,
    /** The words on it, each text whole. */
    texts,
    /** The names a screen reader reads. */
    labels,
    has: (name: string): boolean => labelled(name).length + written(name).length > 0,
    can: (name: string, event = 'onPress'): boolean => handlerOver(find(name), event) !== null,
    press: (name: string, at = 0) => does(name, 'onPress', undefined, at),
    longPress: (name: string) => does(name, 'onLongPress'),
    does,
  };
}

export type Screen = ReturnType<typeof newScreen>;
