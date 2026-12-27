// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user has in view, for a component that begins its work only then:
// jsdom lays nothing out and has no IntersectionObserver of its own.
import { act } from '@testing-library/react';
import { vi } from 'vitest';

export interface View {
  /** The elements that are watched now, in the order in which they began to be. */
  watched: () => Element[];
  /** The user looks at the element: who watches it is told. */
  look: (element: Element) => Promise<void>;
}

/** Everything is in view from the start, or with `false` only what the test looks at. */
export function stubView(isInView = true): View {
  const watches = new Map<Element, (() => void)[]>();
  class Observer {
    readonly #callback: IntersectionObserverCallback;
    constructor(callback: IntersectionObserverCallback) {
      this.#callback = callback;
    }
    observe(element: Element): void {
      const tell = (): void => {
        Reflect.apply(this.#callback, undefined, [[{ target: element, isIntersecting: true }], this]);
      };
      if (isInView) tell();
      else watches.set(element, [...(watches.get(element) ?? []), tell]);
    }
    disconnect(): void {
      /* it is told once, by the test */
    }
  }
  vi.stubGlobal('IntersectionObserver', Observer);
  return {
    watched: () => [...watches.keys()],
    look: (element) =>
      act(async () => {
        for (const tell of watches.get(element) ?? []) tell();
        for (let turn = 0; turn < 5; turn++) await Promise.resolve();
      }),
  };
}
