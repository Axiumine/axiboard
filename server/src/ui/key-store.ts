// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys that work now, which the status line shows: each component with keys adds its own and takes them back.
import type { KeyBinding } from './contract';
import { createStore, type Store } from './store';

export interface KeyStore {
  readonly shown: Store<readonly (readonly KeyBinding[])[]>;
  readonly showKeys: (bindings: readonly KeyBinding[]) => () => void;
}

export function createKeyStore(): KeyStore {
  const shown = createStore<readonly (readonly KeyBinding[])[]>([]);
  return {
    shown,
    showKeys: (bindings) => {
      shown.set((was) => [...was, bindings]);
      return () => shown.set((was) => was.filter((one) => one !== bindings));
    },
  };
}

const NAMES: Readonly<Record<string, string>> = { up: '↑', down: '↓', left: '←', right: '→', return: 'enter', escape: 'esc', space: 'space', pageup: 'pgup', pagedown: 'pgdn' };

export const keyLabel = (key: string): string =>
  key
    .split('+')
    .map((part) => NAMES[part] ?? part)
    .join('+');

export interface Hint {
  readonly keys: string;
  readonly label: string;
  /** What the page is for (contract.ts). */
  readonly lead?: boolean;
}

/** One hint for each label, with the keys that do it: '↑↓ move'. */
export function hintsOf(shown: readonly (readonly KeyBinding[])[]): Hint[] {
  const byLabel = new Map<string, string[]>();
  const leading = new Set<string>();
  for (const { key, label, lead } of shown.flat()) {
    if (!label) continue;
    const keys = byLabel.get(label) ?? [];
    const name = keyLabel(key);
    if (!keys.includes(name)) keys.push(name);
    byLabel.set(label, keys);
    if (lead) leading.add(label);
  }
  return [...byLabel].map(([label, keys]) => ({ keys: keys.every((key) => Array.from(key).length === 1) ? keys.join('') : keys.join('/'), label, ...(leading.has(label) ? { lead: true } : {}) }));
}

const lengthOf = (text: string): number => Array.from(text).length;

/** As the status line writes it: two spaces, the keys, a space, the label. */
const widthOf = ({ keys, label }: Hint): number => 3 + lengthOf(keys) + lengthOf(label);

/** The hints that fit whole in `room` columns, in their order; '…' says there are more. */
export function fitHints(hints: readonly Hint[], room: number): Hint[] {
  if (hints.reduce((used, hint) => used + widthOf(hint), 0) <= room) return [...hints];
  const fitting: Hint[] = [];
  let left = room - widthOf({ keys: '…', label: '' });
  for (const hint of hints) {
    left -= widthOf(hint);
    if (left < 0) break;
    fitting.push(hint);
  }
  return [...fitting, { keys: '…', label: '' }];
}

/** The hints on as many lines of `room` columns as they need, each one whole. */
export function wrapHints(hints: readonly Hint[], room: number): Hint[][] {
  let line: Hint[] = [];
  const lines: Hint[][] = [line];
  let left = room;
  for (const hint of hints) {
    if (widthOf(hint) > left && line.length) {
      line = [];
      lines.push(line);
      left = room;
    }
    line.push(hint);
    left -= widthOf(hint);
  }
  return lines;
}

/** What the page is for comes first, then the ways out of it; the arrows that move, which everyone knows, last. */
function waysOutFirst(hints: readonly Hint[]): Hint[] {
  const rank = ({ keys, label, lead }: Hint): number => {
    if (lead) return -1;
    if (keys.startsWith('esc')) return 0;
    if (label === 'list') return 1;
    return label === 'move' ? 3 : 2;
  };
  return [...hints].sort((a, b) => rank(a) - rank(b));
}

/** As fitHints; where some must go, those that matter least go first. */
export function fitStatus(hints: readonly Hint[], room: number): Hint[] {
  const fitted = fitHints(hints, room);
  return fitted.at(-1)?.keys === '…' ? fitHints(waysOutFirst(hints), room) : fitted;
}
