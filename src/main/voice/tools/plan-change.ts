// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One change to a plan asked by voice, got ready: as the plan takes it
// (plan-store.ts), and as the user reads it before their yes.

import { quoted, visible } from '../../manage/confirm-text';
import type { PlanEntry } from '../../manage/plan-undo';
import { refuse } from '../../session-control-messages';
import { choice, text, type ToolProperty } from '../../tool-schema';
import { entryNamed, type Looking } from './plan-entries';

export const OPS = ['add_phase', 'add_item', 'add_todo', 'set_done', 'set_text', 'delete', 'archive', 'move'] as const;
type Op = (typeof OPS)[number];
export interface Change {
  op: Op;
  entry?: string;
  phase?: string;
  text?: string;
  done?: boolean;
  after?: string;
}
type Key = 'entry' | 'phase' | 'after';

const NAME = { minLength: 1, maxLength: 200 } as const;
export const CHANGE: ToolProperty = {
  type: 'object',
  description: 'One change.',
  properties: {
    op: choice('What to do.', [...OPS]),
    entry: text('The phase, item or todo to change (set_done, set_text, delete, archive, move): its name as the user said it, or its reference.', NAME),
    phase: text('add_item, and move of an item: the phase it goes into, by its name or its reference.', NAME),
    text: text('add_*: the text of the new one; set_text: the new text. One line.', { minLength: 1, maxLength: 2000 }),
    done: { type: 'boolean', description: 'set_done: ticked or not.' },
    after: text('add_* and move: the one it goes after, "" for the first place. Left out, the last place.', { maxLength: 200 }),
  },
  required: ['op'],
  additionalProperties: false,
};

/** A change as the plan takes it, and as the user reads it; `about`: the entries that must still be called as they read. */
export interface Ready {
  op: Record<string, unknown>;
  label: string;
  value: string;
  about: readonly PlanEntry[];
}

const EVERY = ['phase', 'item', 'todo'] as const;

/** What a change says, with the entries it names. */
class Reader {
  readonly about: PlanEntry[] = [];
  readonly #change: Change;
  readonly #looking: Omit<Looking, 'withChosen'>;
  readonly #withChosen: (key: Key, ref: string) => object;

  constructor(change: Change, looking: Omit<Looking, 'withChosen'>, withChosen: (key: Key, ref: string) => object) {
    this.#change = change;
    this.#looking = looking;
    this.#withChosen = withChosen;
  }

  entry(kinds: readonly PlanEntry['kind'][] = EVERY): PlanEntry {
    return this.#named('entry', kinds) ?? this.#lacks('entry');
  }

  phase(): PlanEntry {
    return this.#named('phase', ['phase']) ?? this.#lacks('phase');
  }

  text(): string {
    return this.#change.text ?? this.#lacks('text');
  }

  /** The phase an item moves to, when one is named. */
  otherPhase({ kind }: PlanEntry): PlanEntry | undefined {
    return kind === 'item' ? this.#named('phase', ['phase']) : undefined;
  }

  /** Where it goes in its list: the plan's own words for it, and the user's. */
  place(): { op: { after?: string | null }; words: string } {
    const { after: given } = this.#change;
    if (given === '') return { op: { after: null }, words: ', in the first place' };
    const after = this.#named('after', EVERY);
    return after ? { op: { after: after.id }, words: `, after ${quoted(after.text)}` } : { op: {}, words: '' };
  }

  #named(key: Key, kinds: readonly PlanEntry['kind'][]): PlanEntry | undefined {
    const given = this.#change[key];
    if (!given) return undefined;
    const entry = entryNamed(given, kinds, { ...this.#looking, withChosen: (ref) => this.#withChosen(key, ref) });
    this.about.push(entry);
    return entry;
  }

  #lacks(key: string): never {
    return refuse(`"${this.#change.op}" needs "${key}": which one?`);
  }
}

type Written = Omit<Ready, 'about'>;

function added(what: 'phase' | 'todo', read: Reader): Written {
  const [text, place] = [read.text(), read.place()];
  return { op: { op: `add_${what}`, text, ...place.op }, label: `Add the ${what}`, value: `${visible(text)}${place.words}` };
}

const WRITTEN: Readonly<Record<Op, (read: Reader, change: Change) => Written>> = {
  add_phase: (read) => added('phase', read),
  add_todo: (read) => added('todo', read),
  add_item: (read) => {
    const [phase, text, place] = [read.phase(), read.text(), read.place()];
    return { op: { op: 'add_item', phase: phase.id, text, ...place.op }, label: `Add to the phase ${quoted(phase.text)}`, value: `${visible(text)}${place.words}` };
  },
  set_done: (read, { done = true }) => {
    const { id, kind, text } = read.entry();
    return { op: { op: 'set_done', id, done }, label: `${done ? 'Tick' : 'Untick'} the ${kind}`, value: quoted(text) };
  },
  set_text: (read) => {
    const [{ id, kind, text: was }, text] = [read.entry(), read.text()];
    return { op: { op: 'set_text', id, text }, label: `Rename the ${kind} ${quoted(was)}`, value: visible(text) };
  },
  delete: (read) => {
    const { id, kind, text } = read.entry();
    return { op: { op: 'delete', id }, label: `Delete the ${kind}${kind === 'phase' ? ' and its items' : ''}`, value: quoted(text) };
  },
  archive: (read) => {
    const { id, text } = read.entry(['phase']);
    return { op: { op: 'archive', id }, label: 'Archive the phase', value: quoted(text) };
  },
  move: (read) => {
    const entry = read.entry();
    const [phase, place] = [read.otherPhase(entry), read.place()];
    return {
      op: { op: 'move', id: entry.id, ...(phase && { phase: phase.id }), ...place.op },
      label: `Move the ${entry.kind}`,
      value: [quoted(entry.text), phase && `to the phase ${quoted(phase.text)}`].filter(Boolean).join(', ') + (place.words || ', to the last place'),
    };
  },
};

/** `withChosen`: the arguments of the call, with one of several things that may be meant by an argument of this change. */
export function ready(change: Change, looking: Omit<Looking, 'withChosen'>, withChosen: (key: Key, ref: string) => object): Ready {
  const read = new Reader(change, looking, withChosen);
  return { ...WRITTEN[change.op](read, change), about: read.about };
}
