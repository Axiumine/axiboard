// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A text from an editor, written over a file. An editor holds lines and gives them back with one kind of line end: in a
// file that has more than one kind, each line the user did not touch gets its own end back, a lone CR too.
import { AsyncLocalStorage } from 'node:async_hooks';
import { detectEol } from '../../shared/src/editor-text';
import { editScript } from '../../shared/src/git-line-diff';
import type { SessionOrigin } from '../../shared/src/session-origin';
import { sha1Hex } from './project-files';

/** Past this many changes the lines between the common start and end are taken as replaced one for one. */
const MOST_EDITS = 1500;
const MOST_KEPT = 32;

interface Line {
  readonly text: string;
  /** '' for a last line with none. */
  readonly end: string;
}

function linesOf(text: string): Line[] {
  const parts = text.split(/(\r\n|\r|\n)/);
  const lines: Line[] = [];
  for (let at = 0; at < parts.length; at += 2) lines.push({ text: String(parts[at]), end: parts[at + 1] ?? '' });
  if (parts.at(-1) === '') lines.pop();
  return lines;
}

const kindsOf = (lines: readonly Line[]): Set<string> => new Set(lines.flatMap((line) => line.end || []));

const phoneSave = new AsyncLocalStorage<true>();

/**
 * Runs `call` as what `who` asked. A phone's editor (Axiboard Remote's too) writes LF whatever the file has, and offers
 * no other choice: what it saves is never a change of line ends, not of a text it did not touch, nor of a file with
 * one kind of them.
 */
export function savingFor<T>(who: SessionOrigin, call: () => T): T {
  return who === 'phone' ? phoneSave.run(true, call) : call();
}

const chosenSave = new AsyncLocalStorage<true>();

/**
 * Runs `call`, the save of an editor that offers the kinds of line end: `chosen`, its own field, says that the user made
 * that choice, also when it is the kind most lines of the file have already. Who leaves it out is judged by what is sent.
 */
export function savingChosen<T>(chosen: unknown, call: () => T): T {
  return chosen === true ? chosenSave.run(true, call) : call();
}

/** The kind an editor sent for a file that now has another one in most of its lines, by that file's text: it goes on sending it. */
const sentFor = new Map<string, string>();
const keyOf = (text: string): string => sha1Hex(Buffer.from(text, 'utf8'));

/** Only the kind the editor has had all along, the file's or one remembered for it: one the user chose is not that. */
function remember(disk: string, written: string, sent: ReadonlySet<string>): void {
  const [kind] = sent;
  if (sent.size !== 1 || detectEol(written) === kind) return;
  if (kind !== detectEol(disk) && kind !== sentFor.get(keyOf(disk))) return;
  sentFor.set(keyOf(written), String(kind));
  const [oldest] = sentFor.keys();
  if (sentFor.size > MOST_KEPT) sentFor.delete(String(oldest));
}

/** Whether the one kind the editor sent is the user's choice for the whole file, not the kind it writes by itself. */
function isChosen(disk: string, edited: string, sent: ReadonlySet<string>): boolean {
  const [kind] = sent;
  if (phoneSave.getStore() || sent.size !== 1) return false;
  if (chosenSave.getStore()) return true;
  if (kind === detectEol(disk) || kind === sentFor.get(keyOf(disk))) return false;
  // An editor that cannot show a line end writes LF, whatever the file has: that is a choice when nothing else changed.
  return kind !== '\n' || disk.replaceAll(/\r\n?/g, '\n') === edited;
}

/** How many lines the two have the same at their start, and then at their end. */
function commonEnds(old: readonly string[], now: readonly string[]): { head: number; tail: number } {
  const most = Math.min(old.length, now.length);
  let head = 0;
  while (head < most && old[head] === now[head]) head += 1;
  let tail = 0;
  while (tail < most - head && old[old.length - 1 - tail] === now[now.length - 1 - tail]) tail += 1;
  return { head, tail };
}

/** What became of the lines, in order: ' ' kept, '-' gone, '+' new. */
function stepsOf(old: readonly string[], now: readonly string[]): string[] {
  const { head, tail } = commonEnds(old, now);
  const gone = old.slice(head, old.length - tail);
  const come = now.slice(head, now.length - tail);
  const middle = editScript(gone, come, MOST_EDITS)?.map((op) => op.type) ?? [...gone.map(() => '-'), ...come.map(() => '+')];
  return [...new Array<string>(head).fill(' '), ...middle, ...new Array<string>(tail).fill(' ')];
}

/**
 * For each new line, the old line whose end it takes: itself when it is the same, the one it stands for when it takes
 * the place of another, else the one before it.
 */
function sourcesOf(steps: readonly string[]): number[] {
  const sources: number[] = [];
  let at = 0;
  let from = 0;
  let added = 0;
  const replaced = (): void => {
    for (let k = 0; k < added; k += 1) sources.push(at > from ? Math.min(from + k, at - 1) : Math.max(0, from - 1));
    added = 0;
  };
  for (const step of steps) {
    if (step === '+') added += 1;
    else if (step === '-') at += 1;
    else {
      replaced();
      sources.push(at);
      at += 1;
      from = at;
    }
  }
  replaced();
  return sources;
}

/** `edited`, each of its line ends that of the line of `old` it comes from. */
function withEndsOf(old: readonly Line[], edited: readonly Line[]): string {
  const textOf = (line: Line): string => line.text;
  const sources = sourcesOf(stepsOf(old.map(textOf), edited.map(textOf)));
  // The old last line may have no end: the one before it says then.
  const endAt = (at: number): string => old[at]?.end || String(old[at - 1]?.end);
  return edited.map((line, at) => (line.end ? line.text + endAt(Number(sources[at])) : line.text)).join('');
}

/** `edited`, each line with the end of the line of `source` it comes from, as a text an editor changed keeps them. */
export function withOwnEnds(source: string, edited: string): string {
  return withEndsOf(linesOf(source), linesOf(edited));
}

/**
 * What to write over `disk` for `edited`, the text an editor sends. A file with one kind of line end gets the editor's
 * text as it is, unless the editor is a phone's, which cannot have that kind; so does one whose every line end the user
 * changed.
 */
export function keepLineEnds(disk: string, edited: string): string {
  const old = linesOf(disk);
  const kinds = kindsOf(old).size;
  // With no line end there is none to keep.
  if (kinds === 0 || (kinds === 1 && !phoneSave.getStore())) return edited;
  const now = linesOf(edited);
  const sent = kindsOf(now);
  if (isChosen(disk, edited, sent)) return edited;
  const written = withEndsOf(old, now);
  remember(disk, written, sent);
  return written;
}
