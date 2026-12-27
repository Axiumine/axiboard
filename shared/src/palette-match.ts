// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the command palette of both apps orders its rows: what a typed text
// names, and the ones used last first.

/** The ones on top of the list; more are kept, as some of them may not run where the user is. */
const RECENT_SHOWN = 5;
const RECENT_KEPT = 20;

/** Are the letters in the text, in this order? */
function inOrder(text: string, letters: string): boolean {
  let at = 0;
  for (const letter of letters) {
    at = text.indexOf(letter, at) + 1;
    if (!at) return false;
  }
  return true;
}

/** How well a command answers what was typed: 0 is best, -1 not at all. */
function rankOf(command: { label: string; group: string }, typed: string, words: string[]): number {
  const label = command.label.toLowerCase();
  const all = `${command.group} ${command.label}`.toLowerCase();
  const ranks = [label.startsWith(typed), label.includes(` ${typed}`), label.includes(typed), words.every((word) => all.includes(word))];
  const rank = ranks.indexOf(true);
  if (rank >= 0) return rank;
  return inOrder(label, words.join('')) ? ranks.length : -1;
}

/** The commands a typed text names, the likeliest first; nothing typed is the whole list. */
function matchCommands<T extends { label: string; group: string }>(commands: T[], query: string): T[] {
  const typed = query.trim().toLowerCase();
  if (!typed) return commands;
  const words = typed.split(/\s+/);
  return commands
    .map((command, at) => ({ command, at, rank: rankOf(command, typed, words) }))
    .filter((found) => found.rank >= 0)
    .sort((a, b) => a.rank - b.rank || a.at - b.at)
    .map(({ command }) => command);
}

/** The five used last (`recent`, the last one first) among the commands and the places, then the other commands in their order. */
function recentFirst<T extends { id: string }>(recent: readonly string[], commands: T[], jumps: T[] = []): T[] {
  const all = [...commands, ...jumps];
  const used = recent.flatMap((id) => all.find((command) => command.id === id) ?? []).slice(0, RECENT_SHOWN);
  return [...used, ...commands.filter((command) => !used.includes(command))];
}

/** The ids used, with `id` used now. */
const usedNow = (recent: readonly string[], id: string): string[] => [id, ...recent.filter((each) => each !== id)].slice(0, RECENT_KEPT);

export { inOrder, matchCommands, recentFirst, usedNow };
