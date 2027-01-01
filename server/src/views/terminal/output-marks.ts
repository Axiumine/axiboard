// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a program's output says beside what is drawn: the links it names (OSC 8), which the embedded terminal keeps no
// trace of, the folder it is in (OSC 7), which the desktop's terminal follows to read a file's path from, and what it
// copies (OSC 52), by the rules of the desktop's terminal.
import { stripVTControlCharacters } from 'node:util';
import { decodeOsc52Payload } from '../../../../src/renderer/terminal/terminal-input';

/** A link a program wrote: where it goes, and the words it was written with. */
export interface NamedLink {
  readonly uri: string;
  readonly label: string;
}

export interface OutputMarks {
  readonly write: (data: string) => void;
  /** Starts over with what was written before. */
  readonly replay: (data: string) => void;
  /** The newest last. */
  readonly links: () => readonly NamedLink[];
  readonly folder: () => string | null;
}

const OSC = '\u001b]';
const BELL = 7;
const ESCAPE = 27;
const KEPT = 500;
/** A sequence or a label longer than this is none, but for what is copied. */
const LONGEST = 4096;
const COPY = `${OSC}52;`;
/** As many characters as xterm, the desktop's terminal, takes after "52;". */
export const MOST_COPIED = 10_000_000;

type Copy = (text: string) => void;

interface Reading {
  /** What was written and may be the start of a sequence, in the pieces it came in. */
  readonly rest: string[];
  /** The characters of those pieces. */
  held: number;
  /** The link whose words are being written. */
  open: { uri: string; label: string } | null;
  folder: string | null;
  readonly links: NamedLink[];
}

/** A folder's name from a program must not bring a control character. */
const hasControlChar = (text: string): boolean => Array.from(text).some((char) => char < ' ' || char === '\u007f');

/** The folder of an OSC 7 address, whatever computer it names, as the desktop's terminal reads it. */
function folderIn(address: string): string | null {
  try {
    const url = new URL(address);
    const folder = url.protocol === 'file:' ? decodeURIComponent(url.pathname) : '';
    return folder && !hasControlChar(folder) ? folder : null;
  } catch {
    return null;
  }
}

function add(reading: Reading, { uri, label }: { uri: string; label: string }): void {
  const words = stripVTControlCharacters(label).trim();
  if (!uri || !words) return;
  const at = reading.links.findIndex((one) => one.uri === uri && one.label === words);
  if (at >= 0) reading.links.splice(at, 1);
  reading.links.push({ uri, label: words });
  if (reading.links.length > KEPT) reading.links.shift();
}

/** Only writes: a question of what the clipboard holds gets no answer, and what is not base64 is left. */
function copied(payload: string, copy: Copy): void {
  if (payload.length > MOST_COPIED) return;
  let text: string | null;
  try {
    text = decodeOsc52Payload(payload);
  } catch {
    return;
  }
  if (text !== null) copy(text);
}

/** What one sequence says: 7 is the folder, 8 opens a link with an address and closes it without one, 52 copies. */
function sequence(reading: Reading, body: string, copy: Copy | undefined): void {
  if (copy && body.startsWith('52;')) copied(body.slice(3), copy);
  if (body.startsWith('7;')) reading.folder = folderIn(body.slice(2)) ?? reading.folder;
  if (!body.startsWith('8;')) return;
  const uri = body.slice(body.indexOf(';', 2) + 1);
  if (reading.open) add(reading, reading.open);
  reading.open = uri ? { uri, label: '' } : null;
}

/**
 * The first end after `from`, with its length: the bell, or escape and a backslash; another escape breaks the sequence
 * off. null while there is none. It reads no further than the end: a long replay has thousands of sequences.
 */
function endAfter(text: string, from: number): { at: number; length: number } | null {
  for (let at = from; at < text.length; at += 1) {
    const code = text.charCodeAt(at);
    if (code === BELL) return { at, length: 1 };
    if (code === ESCAPE && at + 1 < text.length) return { at, length: text.charAt(at + 1) === '\\' ? 2 : 0 };
  }
  return null;
}

const words = (reading: Reading, text: string): void => {
  if (reading.open && reading.open.label.length < LONGEST) reading.open.label += text;
};

function forget(reading: Reading): void {
  reading.rest.length = 0;
  reading.held = 0;
}

/** Keeps what may be the start of a sequence, unless it is too long to be one. */
function hold(reading: Reading, piece: string): void {
  reading.rest.push(piece);
  reading.held += piece.length;
  const most = String(reading.rest[0]).startsWith(COPY) ? COPY.length + MOST_COPIED : LONGEST;
  if (reading.held > most) forget(reading);
}

/** A long copy comes in many pieces, which are joined once, when its end may have come. */
const moreOfACopy = ({ rest }: Reading, data: string): boolean => !!rest[0]?.startsWith(COPY) && !String(rest.at(-1)).endsWith('\u001b') && !data.includes('\u0007') && !data.includes('\u001b');

/** `copy` is left out for what was written before: nothing in it is copied again. */
function read(reading: Reading, data: string, copy?: Copy): void {
  if (moreOfACopy(reading, data)) {
    hold(reading, data);
    return;
  }
  let text = reading.rest.join('') + data;
  forget(reading);
  for (;;) {
    const start = text.indexOf(OSC);
    if (start < 0) break;
    const end = endAfter(text, start + OSC.length);
    if (!end) {
      words(reading, text.slice(0, start));
      hold(reading, text.slice(start));
      return;
    }
    words(reading, text.slice(0, start));
    sequence(reading, text.slice(start + OSC.length, end.at), copy);
    text = text.slice(end.at + end.length);
  }
  // A sequence cut after its escape waits for the rest.
  const cut = text.endsWith('\u001b') ? 1 : 0;
  words(reading, text.slice(0, text.length - cut));
  if (cut) hold(reading, '\u001b');
}

/** `copy` gets what the program copies as it writes. */
export function createOutputMarks(copy?: Copy): OutputMarks {
  const reading: Reading = { rest: [], held: 0, open: null, folder: null, links: [] };
  return {
    write: (data) => read(reading, data, copy),
    replay: (data) => {
      forget(reading);
      reading.open = null;
      reading.links.length = 0;
      read(reading, data);
    },
    links: () => reading.links,
    folder: () => reading.folder,
  };
}
