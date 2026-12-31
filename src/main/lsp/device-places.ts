// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired device is told of the places and the words a language server answers (device-code.ts): a path
// only when it is a file of a project's folder, and no path of the computer in any text.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { fileURLToPath } from 'url';
import { resolveProjectEntry } from '../project-files';
import { within } from './project-servers';
import { isRecord } from '../../common/unknown-values';
import type { CodePlaces } from '../../../shared/src/remote/dto-code';

/** A place as a server or the graph names it: a file of the computer, counted from 0. */
export interface FilePlace {
  file: string;
  line: number;
  character: number;
}

/** The most places a device is told of; the rest are not looked at. */
const MAX_PLACES = 200;
const MAX_LINE = 200;
const MAX_HOVER = 1500;
export const OUTSIDE = '(outside the project)';

/** The folder of `roots` a file is in, the deepest one, and the path inside it; null for a file a device may not see. */
export function deviceFile(roots: string[], file: string): { root: string; relativePath: string } | null {
  const [root] = roots.filter((folder) => within(folder, file)).sort((a, b) => b.length - a.length);
  if (!root) return null;
  const relativePath = path.relative(root, file).split(path.sep).join('/');
  try {
    // A link that leaves the folder is outside it, as for reading a file.
    resolveProjectEntry(root, relativePath);
  } catch {
    return null;
  }
  return { root, relativePath };
}

function linesOf(texts: Map<string, string[]>, file: string): string[] {
  let lines = texts.get(file);
  if (!lines) {
    try {
      lines = fs.statSync(file).size > 2 * 1024 * 1024 ? [] : fs.readFileSync(file, 'utf8').split(/\r\n|\r|\n/);
    } catch {
      lines = [];
    }
    texts.set(file, lines);
  }
  return lines;
}

/** The places a device may open, with their lines (`own`: the file asked about, with the device's text). */
export function devicePlaces(roots: string[], places: FilePlace[], own: { file: string; text: string }): CodePlaces {
  const texts = new Map([[own.file, own.text.split(/\r\n|\r|\n/)]]);
  const seen: CodePlaces = { places: [], outside: 0 };
  for (const { file, line, character } of places.slice(0, MAX_PLACES)) {
    const at = deviceFile(roots, file);
    if (!at) seen.outside++;
    else seen.places.push({ ...at, line, character, text: (linesOf(texts, file)[line] ?? '').trim().slice(0, MAX_LINE) });
  }
  return seen;
}

/** A file: URI as a path; '' for any other (a server's own scheme), which is outside every project. */
export function pathOfUri(uri: unknown): string {
  try {
    return fileURLToPath(String(uri));
  } catch {
    return '';
  }
}

/** Location | Location[] | LocationLink[] as places. */
export function serverPlaces(answer: unknown): FilePlace[] {
  const list: unknown[] = Array.isArray(answer) ? answer : [answer];
  return list.flatMap((entry) => {
    if (!isRecord(entry)) return [];
    const range = entry.targetSelectionRange ?? entry.targetRange ?? entry.range;
    const start = isRecord(range) && isRecord(range.start) ? range.start : null;
    if (!start) return [];
    return [{ file: pathOfUri(entry.targetUri ?? entry.uri), line: Number(start.line) || 0, character: Number(start.character) || 0 }];
  });
}

// An absolute path, or one from the home folder; not the path of a web address.
// eslint-disable-next-line security/detect-unsafe-regex -- a segment cannot hold the separator that ends it: linear
const PATH = /(?<![\w.:/\\])(?:~[\\/]|[A-Za-z]:\\|\/)(?:[^\s'"`()<>:,;\\/]+[\\/])+[^\s'"`()<>:,;\\/]*/g;

/** `text` with the project's folders taken off its paths, and every other path of the computer left out. */
export function withoutPaths(text: string, roots: string[], home: string = os.homedir()): string {
  let out = text;
  for (const root of [...roots].sort((a, b) => b.length - a.length)) out = out.split(root + path.sep).join('');
  return out.split(home).join('~').replace(PATH, OUTSIDE);
}

/** One part of a hover: a string, or { language, value } and { kind, value }. */
function partOf(part: unknown): string {
  if (typeof part === 'string') return part;
  return isRecord(part) && typeof part.value === 'string' ? part.value : '';
}

/** A hover's contents as plain text, without the fences of its code and without paths. */
export function hoverText(answer: unknown, roots: string[]): string {
  const contents = isRecord(answer) ? answer.contents : null;
  const list: unknown[] = Array.isArray(contents) ? contents : [contents];
  const text = list.map(partOf).filter(Boolean).join('\n\n');
  const plain = text
    .split('\n')
    .filter((line) => !/^\s*(```|---\s*$)/.test(line))
    .join('\n');
  return withoutPaths(plain.replace(/\n{3,}/g, '\n\n').trim(), roots).slice(0, MAX_HOVER);
}
