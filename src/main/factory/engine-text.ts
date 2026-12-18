// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text the engine publishes (pull request titles and bodies, comments on issues) is made of fixed sentences the engine
// composes, plus at most a short excerpt of what an agent wrote, with the paths of this computer taken out. Raw output of
// git or gh never goes out through these.
import { attributionProblems } from '../../common/factory/attribution';

const EXCERPT_CHARS = 300;
const TITLE_CHARS = 100;
const PLACEHOLDER = '[path]';

/** What may stand before and after a path in running text: brackets and quotes before it, the end of a sentence after it. */
const BEFORE_PATH = /^[("'`<[]+/;
const AFTER_PATH = ')"\'`>].,;:!?';

/** Emoji, with what joins or colours them: a pull request title has none. */
const EMOJI = /\p{Extended_Pictographic}|\p{Regional_Indicator}|\p{Emoji_Modifier}|\u200D|\uFE0F|\u20E3/gu;

/** `text` cut to `max` characters, the last being an ellipsis when something was cut. */
function cut(text: string, max: number): string {
  const letters = Array.from(text);
  return letters.length <= max ? text : `${letters.slice(0, max - 1).join('').trimEnd()}…`;
}

/** A path of this computer: `/a/b` (two segments or more), `~/a` or `C:\a`. A URL or a word with a slash is not one. */
function isAbsolutePath(word: string): boolean {
  if (word.startsWith('~/')) return word.length > 2;
  if (/^[A-Za-z]:\\./.test(word)) return true;
  return word.startsWith('/') && word.split('/').filter(Boolean).length >= 2;
}

/** The characters at the end of `word` that may follow a path. */
function pathEnding(word: string): string {
  let start = word.length;
  while (start > 0 && AFTER_PATH.includes(word.charAt(start - 1))) start -= 1;
  return word.slice(start);
}

/** A word of the text, or `[path]` in its place when it is a path (the brackets and the full stop around it stay). */
function hidePath(word: string): string {
  const before = BEFORE_PATH.exec(word)?.[0] ?? '';
  const after = pathEnding(word.slice(before.length));
  const core = word.slice(before.length, word.length - after.length);
  return isAbsolutePath(core) ? `${before}${PLACEHOLDER}${after}` : word;
}

/** What of an agent's `text` may go out: no paths, no control characters, at most 300 characters; nothing when it names an assistant. */
function publicText(text: string): string {
  const lines = text
    .replace(/\p{Cc}/gu, (char) => (char === '\n' || char === '\t' ? char : ''))
    .split('\n')
    .map((line) => line.replace(/\S+/g, hidePath).replace(/[ \t]+/g, ' ').trim())
    .filter((line) => line !== '');
  const excerpt = cut(lines.join('\n'), EXCERPT_CHARS);
  return attributionProblems(excerpt).length === 0 ? excerpt : '';
}

/** A pull request title: one line, no emoji, at most 100 characters; empty when nothing is left. */
function cleanTitle(title: string): string {
  return cut(title.replace(EMOJI, '').replace(/\s+/g, ' ').trim(), TITLE_CHARS);
}

export { cleanTitle, publicText };
