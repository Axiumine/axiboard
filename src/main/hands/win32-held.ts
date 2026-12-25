// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the hands hold down on Windows, by their own memory: asked, Windows
// would tell of what the user holds too, and of nothing at all while it asks for
// the administrator, while the screen is locked, or in front of a program that
// runs above the others. What is let go of meanwhile is lost, and nobody says
// so: it is done again as soon as it comes through.

import type { Held } from './native';
import { tryAll } from './try-all';
import { key, type Input, type Win32Input } from './win32-input';
import type { Win32Targets } from './win32-targets';

const ESCAPE = { key: 0x1b, scan: 1, isExtended: false };

interface HeldDeps {
  input: Win32Input;
  targets: Pick<Win32Targets, 'isOpen' | 'front'>;
  /** Asked only while what Windows says is so. */
  isDown: (number: number) => boolean;
  /** How it is let go of. `number`: by which it is asked about. */
  upOf: (held: Held) => { number: number; up: Input };
  /** All that is down now, told before a thing goes down: if this process dies, another lets go of it. */
  holds: (held: readonly Held[]) => void;
}

interface Down { held: Held; number: number; up: Input; isLate: boolean }

const nameOf = (held: Held): string => ('key' in held ? `key ${held.key}` : held.button);

export class Win32Held {
  private readonly deps: HeldDeps;
  private readonly down = new Map<string, Down>();

  constructor(deps: HeldDeps) {
    this.deps = deps;
  }

  /** `events`: what takes it down. When Windows does not take them, nothing is. */
  press(held: Held, events: readonly Input[]): void {
    this.down.set(nameOf(held), { held, ...this.deps.upOf(held), isLate: false });
    this.tell();
    try {
      this.deps.input.make(...events);
    } catch (err) {
      this.forget(held);
      throw err;
    }
  }

  /** Only what these hands pressed. `before`: what goes before it, in one go. */
  letGo(held: Held, before: readonly Input[] = []): void {
    const down = this.down.get(nameOf(held));
    if (!down) return;
    down.isLate = true;
    this.deps.input.make(...before, down.up);
    this.forgetIfUp(down);
  }

  /** With a button down, what is under it is dragged from now on. */
  moves(): void {
    const dragging = [...this.down.values()].filter(({ held, isLate }) => 'button' in held && !held.isDrag && !isLate);
    for (const down of dragging) down.held = { ...down.held, isDrag: true };
    if (dragging.length) this.tell();
  }

  /** What Windows did not let go up in its time, where the mouse is by now: it may be the user's again, and to take it back would drop what is dragged on something else. */
  letGoOfLate(): void {
    const late = [...this.down.values()].filter(({ isLate }) => isLate).reverse();
    if (!late.length || !this.deps.targets.isOpen()) return;
    tryAll(late.map(down => () => {
      // The user may have clicked since, and then it is up.
      if (this.deps.isDown(down.number)) this.deps.input.make(...this.givingUp(down), down.up);
      this.forgetIfUp(down);
    }));
  }

  /** Of these too, which hands that are gone left down. Whether nothing is down any more. */
  letGoOfAll(left: readonly Held[] = []): boolean {
    for (const held of left) this.down.set(nameOf(held), { held, ...this.deps.upOf(held), isLate: true });
    for (const down of this.down.values()) down.isLate = true;
    this.letGoOfLate();
    return this.down.size === 0;
  }

  /** What is dragged is given up with Escape, once, and only in its own window: in another it would be an answer. */
  private givingUp(down: Down): Input[] {
    const { held } = down;
    if ('key' in held || !held.isDrag) return [];
    const front = this.deps.targets.front();
    if (front === null || front.id !== held.window) return [];
    down.held = { ...held, isDrag: false };
    return [key(ESCAPE, true), key(ESCAPE, false)];
  }

  private forgetIfUp({ held, number }: Down): void {
    if (this.deps.targets.isOpen() && !this.deps.isDown(number)) this.forget(held);
  }

  private forget(held: Held): void {
    this.down.delete(nameOf(held));
    this.tell();
  }

  private tell(): void {
    this.deps.holds([...this.down.values()].map(({ held }) => held));
  }
}
