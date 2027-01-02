// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What others wrote, as plain text: without the escape sequences, which would be drawn as text or change the screen. In a
// title, a name or a text a carriage return writes over nothing, it goes, so that nothing hides what stands before it:
// only in a program's output (outputText) it does what a terminal does.
import { stripVTControlCharacters } from 'node:util';

/** What is not drawn: with none of these a text is drawn as it is, and a long one is not taken apart. */
const CONTROLS = /[\x00-\x08\x0b-\x1f\x7f-\x9f]/g; // eslint-disable-line no-control-regex -- control characters are what it removes

/** One line: a sequence never reaches past its line, so an opening in one line and an end in another hide nothing. */
const plainLine = (line: string): string => stripVTControlCharacters(line).replace(CONTROLS, '');

/** One line of a program's output: what a carriage return wrote over is gone. */
function writtenLine(line: string): string {
  const stripped = stripVTControlCharacters(line);
  let end = stripped.length;
  while (stripped[end - 1] === '\r') end -= 1;
  const written = stripped.slice(0, end);
  return written.slice(written.lastIndexOf('\r') + 1).replace(CONTROLS, '');
}

const eachLine = (text: string, of: (line: string) => string): string => (text.search(CONTROLS) >= 0 ? text.split('\n').map(of).join('\n') : text);

/**
 * What goes into a field to be changed, and back from it: no control character is left but the tab and the new line, and
 * what stood before a carriage return is not lost.
 */
export function editableText(text: string): string {
  return eachLine(text, plainLine);
}

/**
 * The joiner of an emoji made of several, as a family. OpenTUI counts its parts one by one where tmux draws them as one:
 * the row breaks and old characters stay. Without it they are drawn apart, and both count the same.
 */
const JOINER = /\u200D(?=\p{Extended_Pictographic})/gu;

/** Text as it is drawn. */
export function plainText(text: string): string {
  return editableText(text).replace(JOINER, '');
}

/** What a program wrote, as a terminal would leave it: of a progress line that wrote over itself, the last words. */
export function writtenText(text: string): string {
  return eachLine(text, writtenLine);
}

/** The same as it is drawn. */
export function outputText(text: string): string {
  return writtenText(text).replace(JOINER, '');
}

/** The text of a file or of a diff as it is drawn. */
export function sourceText(text: string): string {
  return plainText(text);
}

/** A file's name as the heading of its diff draws it: on one line, with nothing of it written over. */
export function nameText(name: string): string {
  return sourceText(name).replaceAll('\n', ' ');
}

/** Lines of a page whose words are others' (titles, commands, questions): each as plain text. */
export const plainLines = <T extends { readonly text: string }>(lines: readonly T[]): T[] => lines.map((line) => ({ ...line, text: plainText(line.text) }));
