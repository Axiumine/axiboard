// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the self-drawing Settings sections share (sections.tsx, ImproverSection.tsx).

/**
 * A native `change` listener, as the legacy sections bind (React's onChange is
 * `input` for a text field and `click` for a checkbox): a callback ref.
 */
const bound = new WeakSet<Element>();
export function onNativeChange<E extends HTMLInputElement | HTMLSelectElement>(handler: (el: E) => void) {
  return (el: E | null) => {
    if (!el || bound.has(el)) return;
    bound.add(el);
    el.addEventListener('change', () => handler(el));
  };
}

/** A small store: a snapshot React reads, replaced at each draw. */
export class Store<S> {
  snap: S;
  seq = 0;
  private readonly listeners = new Set<() => void>();
  constructor(initial: S) {
    this.snap = initial;
  }
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  get = () => this.snap;
  set(next: S) {
    this.snap = next;
    this.seq++;
    for (const l of [...this.listeners]) l();
  }
}
