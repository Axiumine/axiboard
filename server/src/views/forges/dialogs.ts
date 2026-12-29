// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the forge views ask through the shell's dialogs: a menu of actions and a choice of many.
import type { Choice, Dialogs } from '../../ui/contract';

/** One entry of a menu: it runs when it is chosen. A `false` in the list is an action that is not offered. */
export interface MenuEntry {
  readonly title: string;
  readonly detail?: string;
  readonly run: () => unknown;
}

export async function menu(dialogs: Dialogs, title: string, entries: readonly (MenuEntry | false | null | undefined)[]): Promise<void> {
  const open = entries.filter((entry): entry is MenuEntry => !!entry);
  const choices = open.map(({ title: name, detail }, at) => ({ id: String(at), title: name, ...(detail ? { detail } : {}) }));
  const chosen = await dialogs.pick({ title, choices });
  if (chosen !== null) await open[Number(chosen)]?.run();
}

const DONE = '\u0000done';

function marked(choices: readonly Choice[], chosen: ReadonlySet<string>): Choice[] {
  const rows = choices.map((choice) => ({ ...choice, title: `${chosen.has(choice.id) ? '[x]' : '[ ]'} ${choice.title}` }));
  return [{ id: DONE, title: 'Done', detail: `${chosen.size} chosen` }, ...rows];
}

/** Several of a list: each choice turns on or off, until Done. null when the user leaves it. */
export async function pickMany(dialogs: Dialogs, title: string, choices: readonly Choice[], initial: Iterable<string, unknown, unknown>): Promise<Set<string> | null> {
  const chosen = new Set(initial);
  let last = DONE;
  for (;;) {
    const id = await dialogs.pick({ title, choices: marked(choices, chosen), initial: last });
    if (id === null) return null;
    if (id === DONE) return chosen;
    if (!chosen.delete(id)) chosen.add(id);
    last = id;
  }
}

/** A text the user writes, or null: nothing written is no answer either. */
export async function written(dialogs: Dialogs, title: string, initial = ''): Promise<string | null> {
  const text = await dialogs.prompt({ title, initial, multiline: true });
  return text?.trim() ? text : null;
}
