// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLI's input box of a session whose terminal is on screen, read for the prompt improver as the desktop reads its
// xterm (shared/src/tui-prompt-reader.ts). Each terminal box says it is there, and what is drawn over it is not read.
import { readTuiPrompt, type ReadResult, type Row } from '@axiboard/shared/tui-prompt-reader';
import { RGBA, TextAttributes, type CapturedLine, type CliRenderer, type EmbeddedTerminalRenderable } from '@opentui/core';
import { useEffect, useRef } from 'react';
import type { Link } from '../link/link';
import { useShell } from './hooks';
import { cellsOf } from './terminal-screen';

type Shown = () => EmbeddedTerminalRenderable | null;

const engines = new WeakMap<Link, Map<string, Shown>>();
/** The id a session has now, for each one it had before. */
const renames = new WeakMap<Link, Map<string, string>>();

function mapOf<T>(maps: WeakMap<Link, Map<string, T>>, link: Link): Map<string, T> {
  const known = maps.get(link);
  if (known) return known;
  const made = new Map<string, T>();
  maps.set(link, made);
  return made;
}

/** A terminal box on screen says how its terminal is reached, for as long as it is there. */
export function useReadableTerminal(sessionId: string, terminal: Shown): void {
  const { link } = useShell();
  const latest = useRef(terminal);
  latest.current = terminal;
  useEffect(() => {
    const shown = mapOf(engines, link);
    const read: Shown = () => latest.current();
    shown.set(sessionId, read);
    return () => {
      // Another box may have taken the session meanwhile.
      if (shown.get(sessionId) === read) shown.delete(sessionId);
    };
  }, [link, sessionId]);
}

/** A session takes another id: what holds the old one reaches it by idNow. */
export function rekeyPrompt(link: Link, from: string, to: string): void {
  const moved = mapOf(renames, link);
  moved.set(from, to);
  // A session may take an id it had before, as when its CLI resumes it: the one it has now leads nowhere.
  moved.delete(to);
}

export function idNow(link: Link, sessionId: string): string {
  const moved = mapOf(renames, link);
  let at = sessionId;
  for (let next = moved.get(at); next !== undefined; next = moved.get(at)) at = next;
  return at;
}

/** The colours a cell has when the program gave it none: the theme's, as the terminal box sets them. */
interface Defaults {
  readonly foreground: string;
  readonly background: string;
}

const inkOf = (color: RGBA): number => {
  const [red, green, blue] = color.toInts();
  return (red << 16) | (green << 8) | blue;
};

/**
 * A painted line as the reader takes a row, without the spaces at its end. A cell in reverse comes painted with its
 * colours swapped, so its text has the colour of the ground of the terminal.
 */
function rowOf({ spans }: CapturedLine, plain: { readonly ink: number; readonly ground: number }): Row {
  const row: Row = { chars: [], dim: [], bold: [], inverse: [], fg: [] };
  for (const span of spans) {
    const ink = inkOf(span.fg);
    const inverse = ink === plain.ground && inkOf(span.bg) !== plain.ground;
    for (const char of span.text) {
      row.chars.push(char);
      row.dim.push((span.attributes & TextAttributes.DIM) !== 0);
      row.bold.push((span.attributes & TextAttributes.BOLD) !== 0);
      row.inverse.push(inverse);
      row.fg.push(ink === plain.ink ? null : ink);
    }
  }
  const end = row.chars.findLastIndex((char) => char !== ' ') + 1;
  for (const marks of [row.chars, row.dim, row.bold, row.inverse, row.fg]) marks.length = end;
  return row;
}

interface Look {
  readonly renderer: CliRenderer;
  readonly colors: Defaults;
}

/** What the reader says of the box, and whether there was a terminal to look at. */
export type BoxNow = ReadResult & { readonly seen: boolean };

const unread = (reason: string): BoxNow => ({ text: '', confident: false, reason, seen: false });

/** What the CLI's box of a session holds now, with the desktop's words for why it cannot be told. */
export function readPrompt(link: Link, { sessionId, cli }: { sessionId: string; cli: string }, { renderer, colors }: Look): BoxNow {
  const terminal = mapOf(engines, link).get(sessionId)?.() ?? null;
  if (!terminal) return unread('The terminal is not open.');
  const lines = cellsOf(terminal, renderer);
  if (!lines) return unread('The terminal could not be read.');
  const plain = { ink: inkOf(RGBA.fromHex(colors.foreground)), ground: inkOf(RGBA.fromHex(colors.background)) };
  const read = readTuiPrompt(
    lines.map((line) => rowOf(line, plain)),
    cli,
    { cols: terminal.width },
  );
  return { ...read, seen: true };
}
