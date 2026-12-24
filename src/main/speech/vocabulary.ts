// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words an engine is told to expect: the app's own, which an Italian
// sentence is full of, and the names of the user's projects. They are kept in
// memory only. An engine that hears no words may recite this list instead,
// which is found here too.

/** In the order the engines were tried with: the first ones weigh the most. */
const APP_WORDS = [
  'Axiboard', 'Claude Code', 'Codex', 'OpenCode', 'GitHub', 'Git', 'pull request', 'merge', 'commit', 'push', 'branch', 'worktree', 'rebase', 'diff',
  'issue', 'tab', 'sidebar', 'terminal', 'prompt', 'backend', 'frontend', 'deploy', 'release', 'review', 'Docker',
];

/** A longer list takes the engine longer at each sentence. */
const MOST_WORDS = 100;
/** So many entries one after the other, in the order of the list, are recited: who dictates says two or three of them. */
const RECITED_ENTRIES = 6;
/** Nobody says a letter in less: the fastest talk takes twice as much. */
const LEAST_MS_FOR_A_LETTER = 25;

export function vocabularyOf(projects: readonly string[]): string[] {
  const seen = new Set<string>();
  const words = [...APP_WORDS, ...projects.map((name) => name.trim())].filter((word) => {
    const key = word.toLowerCase();
    if (!key || seen.has(key)) return false;
    seen.add(key);
    return true;
  });
  return words.slice(0, MOST_WORDS);
}

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[\p{L}\p{N}]+/gu) ?? [];

/** How many words of `said`, from `at` on, are entries of the list one after the other: none when they are only a few entries. */
function recitedFrom(said: readonly string[], at: number, entries: readonly string[][]): number {
  let words = 0;
  let count = 0;
  for (const entry of entries) {
    if (!entry.every((word, offset) => said[at + words + offset] === word)) break;
    words += entry.length;
    count += 1;
  }
  return count >= RECITED_ENTRIES ? words : 0;
}

/** Whether most of a text is the vocabulary, recited in its order: nobody said it. */
export function repeatsVocabulary(text: string, vocabulary: readonly string[]): boolean {
  const said = wordsOf(text);
  const entries = vocabulary.map(wordsOf);
  const runs = said.flatMap((_, at) => entries.map((_entry, from) => recitedFrom(said, at, entries.slice(from))));
  const longest = Math.max(0, ...runs);
  return longest > 0 && longest * 2 >= said.length;
}

/** Whether a text is longer than what can be said in `voiceMs` of voice: an engine made it up from a noise. */
export function isTooMuchFor(text: string, voiceMs: number): boolean {
  return wordsOf(text).join('').length * LEAST_MS_FOR_A_LETTER > voiceMs;
}
