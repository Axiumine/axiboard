// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the forge views ask through the shell's dialogs: a menu of actions and a choice of many.
import { titleProblem } from '@axiboard/shared/pulls-detail-model';
import type { Choice, Dialogs } from '../../ui/contract';
import { plainText } from '../../ui/plain-text';

/** One entry of a menu: it runs when it is chosen. A `false` in the list is an action that is not offered. */
export interface MenuEntry {
  readonly title: string;
  readonly detail?: string;
  readonly run: () => unknown;
}

export async function menu(dialogs: Dialogs, title: string, entries: readonly (MenuEntry | false | null | undefined)[]): Promise<void> {
  const open = entries.filter((entry): entry is MenuEntry => !!entry);
  // The names are often others' words, as a job's or a branch's.
  const choices = open.map(({ title: name, detail }, at) => ({ id: String(at), title: plainText(name), ...(detail ? { detail: plainText(detail) } : {}) }));
  const chosen = await dialogs.pick({ title: plainText(title), choices });
  if (chosen !== null) await open[Number(chosen)]?.run();
}

const DONE = '\u0000done';

function marked(choices: readonly Choice[], chosen: ReadonlySet<string>): Choice[] {
  // The names and what is said of them are often others' words.
  const rows = choices.map((choice) => ({ ...choice, title: plainText(`${chosen.has(choice.id) ? '[x]' : '[ ]'} ${choice.title}`), ...(choice.detail ? { detail: plainText(choice.detail) } : {}) }));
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

/** A text the user writes, or null: nothing written is no answer either. `label` says what it is written to. */
export async function written(dialogs: Dialogs, title: string, initial = '', label = ''): Promise<string | null> {
  const text = await dialogs.prompt({ title, verb: 'send', initial, multiline: true, ...(label ? { label } : {}) });
  return text?.trim() ? text : null;
}

/** A new title in place of `current`, trimmed; null when left, unchanged, or one a forge does not take, which is said. */
export async function askTitle(dialogs: Dialogs, current: string): Promise<string | null> {
  const title = await dialogs.prompt({ title: 'Edit title', label: 'Title', verb: 'save', initial: current });
  if (title === null || title.trim() === current) return null;
  const problem = titleProblem(title);
  if (!problem) return title.trim();
  dialogs.notice(problem, 'error');
  return null;
}
