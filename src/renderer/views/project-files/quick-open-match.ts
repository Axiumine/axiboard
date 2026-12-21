// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which files Go to File shows for what is typed, the likeliest first.

export interface QuickOpenFile {
  /** The project's folder that holds it. */
  folder: string;
  /** Its path from there, with '/'. */
  rel: string;
}

const NO_MATCH = -1;

/** Are the letters in the text, in this order? */
export function inOrder(text: string, letters: string): boolean {
  let at = 0;
  for (const letter of letters) {
    at = text.indexOf(letter, at) + 1;
    if (!at) return false;
  }
  return true;
}

/** How well a path answers: 0 is best (its name, whole), then the start of the name, a part of it, every word of it, a part of the path, and the letters in order. */
function rankOf(rel: string, typed: string, words: string[]): number {
  const name = rel.slice(rel.lastIndexOf('/') + 1);
  const ranks = [name === typed, name.startsWith(typed), name.includes(typed), words.every(word => name.includes(word)), rel.includes(typed), words.every(word => rel.includes(word))];
  const rank = ranks.indexOf(true);
  if (rank !== NO_MATCH) return rank;
  const letters = words.join('');
  if (inOrder(name, letters)) return ranks.length;
  return inOrder(rel, letters) ? ranks.length + 1 : NO_MATCH;
}

export function matchFiles(files: QuickOpenFile[], query: string, limit = 50): QuickOpenFile[] {
  const typed = query.trim().toLowerCase().replaceAll('\\', '/');
  if (!typed) return [];
  const words = typed.split(/\s+/);
  return files
    .map(file => ({ file, rank: rankOf(file.rel.toLowerCase(), typed, words) }))
    .filter(found => found.rank !== NO_MATCH)
    .sort((a, b) => a.rank - b.rank || a.file.rel.length - b.file.rel.length || a.file.rel.localeCompare(b.file.rel))
    .slice(0, limit)
    .map(found => found.file);
}
