// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// plan-serializer.js — a plan kept as data, written back as the Markdown of
// plan-tracker.md and todos.md. The inverse of plan-parser: parsePlan of
// renderTracker's text gives the same phases, parseTodos of renderTodos's the
// same todos.
//
// The desktop keeps the plan in its database. A phone made before that still
// names an item by its line in the file, so the lines of this text are what the
// desktop answers and reads back (with the text the phone saw there, checked
// first). `ids` says which entry each line holds: ids[line] is its id, or null
// for a heading, a blank line or a line without an id.

import { textOf } from './text-of';

/** A phase, an item or a todo. `done` is null for a phase whose heading has no checkbox of its own. */
type SerialEntry = { id?: string | null; text: string; done: boolean | null };
type SerialPhase = SerialEntry & { items: SerialEntry[] };
/** A phase as it may come to be written: a new one may list no items yet. */
type GivenPhase = SerialEntry & { items?: SerialEntry[] | undefined };
type Rendered = { text: string; ids: (string | null)[] };

/** One line of text: line breaks and surrounding blanks go, so the line stays one line of the file. */
function oneLine(text: unknown): string {
  return textOf(text ?? '')
    .replace(/[\r\n]+/g, ' ')
    .trim();
}

function box(done: boolean | null): string {
  return done ? '[x]' : '[ ]';
}

function start(heading: string | null | undefined, lines: string[], ids: (string | null)[]) {
  if (!heading) return;
  lines.push(`# ${oneLine(heading)}`, '');
  ids.push(null, null);
}

/**
 * The tracker: "## Title" for each phase ("## [x] Title" when the heading has
 * its own checkbox), its items under it as "- [ ] text", a blank line between
 * phases. `heading` starts the file with "# heading".
 */
function renderTracker(phases: GivenPhase[] | null | undefined, heading?: string | null): Rendered {
  const lines: string[] = [];
  const ids: (string | null)[] = [];
  start(heading, lines, ids);
  (phases || []).forEach((phase, i) => {
    if (i > 0) {
      lines.push('');
      ids.push(null);
    }
    const title = oneLine(phase.text);
    // Neither null nor left out: the heading has a checkbox of its own.
    lines.push(phase.done == null ? `## ${title}` : `## ${box(phase.done)} ${title}`);
    ids.push(phase.id ?? null);
    for (const item of phase.items || []) {
      lines.push(`- ${box(item.done)} ${oneLine(item.text)}`);
      ids.push(item.id ?? null);
    }
  });
  return { text: lines.length ? `${lines.join('\n')}\n` : '', ids };
}

/** The todos: one "- [ ] text" line each. `heading` starts the file with "# heading". */
function renderTodos(todos: SerialEntry[] | null | undefined, heading?: string | null): Rendered {
  const lines: string[] = [];
  const ids: (string | null)[] = [];
  start(heading, lines, ids);
  for (const todo of todos || []) {
    lines.push(`- ${box(todo.done)} ${oneLine(todo.text)}`);
    ids.push(todo.id ?? null);
  }
  return { text: lines.length ? `${lines.join('\n')}\n` : '', ids };
}

export type { SerialEntry, SerialPhase, Rendered };

export { oneLine, renderTracker, renderTodos };
