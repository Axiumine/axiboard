// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a text of instructions, of memory or of a skill cites of a project (files, npm scripts, symbols), and whether it
// is still there. Only what is certain is said to be gone: a path that could be read from somewhere else, a folder that
// is not on the disk or a project with no package.json say nothing.

import nodeFs from 'node:fs';
import path from 'node:path';
import { fieldsOf } from '../../common/unknown-values';

export interface Reference {
  kind: 'file' | 'script' | 'symbol';
  value: string;
}

export interface RefFs {
  exists(target: string): boolean;
  /** The text of a file, or null. */
  read(target: string): string | null;
  /** The names of the folders in a folder. */
  folders(dir: string): string[];
}

/** A file longer than this is not one of instructions. */
export const MOST_READ = 512 * 1024;

function readText(file: string): string | null {
  try {
    const stat = nodeFs.statSync(file);
    // A link to a device has no size and no end.
    return !stat.isFile() || stat.size > MOST_READ ? null : nodeFs.readFileSync(file, 'utf8');
  } catch {
    return null;
  }
}

function foldersIn(dir: string): string[] {
  try {
    return nodeFs.readdirSync(dir, { withFileTypes: true }).flatMap((one) => (one.isDirectory() ? [one.name] : []));
  } catch {
    return [];
  }
}

export const diskFs: RefFs = { exists: (target) => nodeFs.existsSync(target), read: readText, folders: foldersIn };

/** What is built or installed: it may well not be there. */
const BUILT = new Set(['node_modules', 'out', 'dist', 'build', 'coverage', 'target', '.next', '.git']);
const EXTENSIONS = new Set('js jsx ts tsx cjs mjs cts mts json md yml yaml toml py go rs sh css html sql kt swift java rb'.split(' '));
/** What ends a word of a text that may be a path. */
const BETWEEN = /[\s`'"()[\]{},;!?|=]+/;
const SEGMENT = /^[\w@.-]+$/;
const EXTENSION = /^\.[A-Za-z][A-Za-z0-9]{0,7}$/;
const SCRIPTS = /\b(?:npm|pnpm|yarn) (run [\w:.-]+|test\b)/g;
const IDENTIFIER = /^[A-Za-z_$][\w$]*$/;
/** A capital inside a name, as code writes and prose does not. */
const HUMP = /[a-z0-9_$][A-Z]/;

const isDottedName = (value: string): boolean => value.split('.').every((part) => IDENTIFIER.test(part));
const isCall = (code: string): boolean => code.endsWith('()') && isDottedName(code.slice(0, -2));
const isHumped = (code: string): boolean => IDENTIFIER.test(code) && HUMP.test(code);

/** Without what follows a path in prose: the dot or colon that ends a sentence, a line number. */
function bare(word: string): string {
  const parts = word.split(':');
  while (parts.length > 1 && /^\d*\.?$/.test(String(parts.at(-1)))) parts.pop();
  let value = parts.join(':');
  while (value.endsWith('.')) value = value.slice(0, -1);
  return value;
}

/** Whether a word reads as the path of a file: folders, and a name with an extension. Never an address. */
function isPath(value: string): boolean {
  const segments = value.split('/').filter(Boolean);
  if (segments.length < 2 || value.startsWith('//') || !segments.every((segment) => SEGMENT.test(segment))) return false;
  return EXTENSION.test(path.posix.extname(value));
}

/** The spans of code of a Markdown text: between backticks, and the lines of its fences. */
export function codeOfText(text: string): string[] {
  const parts = text.split(/^ {0,3}(?:```|~~~)[^\n]*$/m);
  const fenced = parts.filter((_part, index) => index % 2 === 1).flatMap((part) => part.split('\n'));
  const inline = parts.filter((_part, index) => index % 2 === 0).flatMap((part) => [...part.matchAll(/`([^`\n]+)`/g)].map((found) => String(found[1])));
  return [...inline, ...fenced].map((line) => line.trim()).filter(Boolean);
}

const named = (value: string): Reference => ({ kind: 'symbol', value: value.endsWith('()') ? value.slice(0, -2) : value });

/** The script of `npm run x` or `npm x`, or null. */
function scriptOf(value: string): string | null {
  const [runner, first, second, ...more] = value.split(' ');
  if (!['npm', 'pnpm', 'yarn'].includes(String(runner)) || more.length) return null;
  if (first === 'run') return second ?? null;
  return second === undefined ? (first ?? null) : null;
}

const isFileName = (value: string): boolean => EXTENSIONS.has(path.posix.extname(value).slice(1)) || (value.startsWith('.') && EXTENSIONS.has(value.slice(1)));

/** What a piece of evidence names: a path, a script or a symbol; null when it is none of them. */
export function referenceOf(evidence: string): Reference | null {
  const value = bare(evidence.trim());
  const script = scriptOf(value);
  if (script !== null) return { kind: 'script', value: script };
  if (/\s/.test(value) || value.includes('://')) return null;
  if (value.includes('/') || isFileName(value)) return { kind: 'file', value };
  return isDottedName(value) || isCall(value) ? named(value) : null;
}

/** What the text cites. Symbols only between backticks, and only those written as code writes them. */
export function referencesIn(text: string): Reference[] {
  const files = text
    .split(BETWEEN)
    .map(bare)
    .filter(isPath)
    .map((value): Reference => ({ kind: 'file', value }));
  const scripts = [...text.matchAll(SCRIPTS)].map(([, script = '']): Reference => ({ kind: 'script', value: bare(script.startsWith('run ') ? script.slice(4) : script) }));
  const symbols = codeOfText(text)
    .filter((code) => isCall(code) || isHumped(code))
    .map(named);
  return unique([...files, ...scripts, ...symbols]);
}

/** A skill, as far as what it cites is told. */
export interface CitingSkill {
  body: string;
  source: string;
  files: readonly { path: string }[];
}

/**
 * What a skill cites of the projects: not the files it brings, and nothing when it was published for everyone (it comes
 * from an address), as the paths and scripts of its text are then examples.
 */
export function referencesOfSkill({ body, source, files }: CitingSkill): Reference[] {
  if (/^https?:/.test(source)) return [];
  const own = new Set(files.map(({ path: file }) => file));
  return referencesIn(body).filter(({ kind, value }) => kind !== 'file' || !own.has(value.replace(/^\.\//, '')));
}

export const referenceKey = ({ kind, value }: Reference): string => `${kind}:${value}`;

export const unique = (references: readonly Reference[]): Reference[] => [...new Map(references.map((one) => [referenceKey(one), one])).values()];

/** What a reference that is gone is told as. */
export function goneText({ kind, value }: Reference): string {
  if (kind === 'script') return `script not found: npm run ${value}`;
  return `${kind} not found: ${value}`;
}

export interface Place {
  /** The folders of the project, or of the repository. */
  folders: readonly string[];
  /** The folder of the file that cites, when it is one. */
  from?: string;
}

/** Where the folders of a path can be read from, the folder of the citing file first. */
const basesOf = ({ folders, from }: Place): string[] => [...(from === undefined ? [] : [from]), ...folders];

/** Whether a path that is nowhere is certainly meant of these folders, and not read from somewhere else. */
function isMeantHere(value: string, parts: readonly string[], bases: readonly string[], fs: RefFs): boolean {
  const [first = ''] = parts;
  return value.startsWith('./') || (parts.length > 1 && first !== '..' && bases.some((base) => fs.exists(path.join(base, first))));
}

/** A project with more folders than this is not searched whole: nothing in it is then said to be gone. */
const MOST_SEARCHED = 4000;
/** Too large to search, and never what a memory is about. */
const NOT_SEARCHED = new Set(['node_modules', '.git', 'target']);

/** Whether a path may be in a folder under these: it is found, or there are too many folders to tell. */
function mayBeBelow(value: string, bases: readonly string[], fs: RefFs): boolean {
  const queue = [...bases];
  // The loop goes on over what it adds.
  for (const [at, dir] of queue.entries()) {
    if (at >= MOST_SEARCHED || fs.exists(path.join(dir, value))) return true;
    queue.push(...fs.folders(dir).flatMap((name) => (NOT_SEARCHED.has(name) ? [] : [path.join(dir, name)])));
  }
  return false;
}

/**
 * Whether the file is certainly gone. One cited as evidence only has to be nowhere, under any folder, as it is often
 * named without its folders; one met in a text is told only when
 * its first folder is there, as else it may be read from somewhere else.
 */
export function isFileGone(value: string, place: Place, { asEvidence }: { asEvidence: boolean }, fs: RefFs = diskFs): boolean {
  if (path.isAbsolute(value)) return asEvidence && !fs.exists(value);
  const bases = basesOf(place).filter((base) => fs.exists(base));
  const parts = value.split('/').filter((part) => part !== '' && part !== '.');
  if (parts.length === 0 || bases.length === 0 || value.startsWith('~') || parts.some((part) => BUILT.has(part))) return false;
  if (bases.some((base) => fs.exists(path.resolve(base, value)))) return false;
  return asEvidence ? !mayBeBelow(value, bases, fs) : isMeantHere(value, parts, bases, fs);
}

/** The scripts of a package.json; empty for one that cannot be read. */
function scriptsOf(file: string, fs: RefFs): string[] | null {
  const text = fs.read(file);
  if (text === null) return null;
  try {
    return Object.keys(fieldsOf(fieldsOf(JSON.parse(text) as unknown).scripts));
  } catch {
    return [];
  }
}

/** The folders a package.json is looked for in: each folder, and two levels under it. */
function packageFolders(folder: string, depth: number, fs: RefFs): string[] {
  if (depth === 0) return [folder];
  const inner = fs.folders(folder).filter((name) => !BUILT.has(name) && !name.startsWith('.'));
  return [folder, ...inner.flatMap((name) => packageFolders(path.join(folder, name), depth - 1, fs))];
}

/** The scripts of every package.json of the folders; null when there is none. */
export function scriptNames(folders: readonly string[], fs: RefFs = diskFs): Set<string> | null {
  const found = folders
    .flatMap((folder) => packageFolders(folder, 2, fs))
    .map((folder) => scriptsOf(path.join(folder, 'package.json'), fs))
    .filter((scripts) => scripts !== null);
  return found.length ? new Set(found.flat()) : null;
}

export interface Looked {
  /** Cited as evidence: its path only has to be nowhere. */
  evidence: ReadonlySet<string>;
  place: Place;
  /** The scripts of the folders, asked once. */
  scripts: () => Set<string> | null;
}

/** The files and scripts among these that are certainly gone. Symbols are asked to the code graph (memory-check.ts). */
export function goneOf(references: readonly Reference[], { evidence, place, scripts }: Looked, fs: RefFs = diskFs): Reference[] {
  return references.filter((one) => {
    if (one.kind === 'file') return isFileGone(one.value, place, { asEvidence: evidence.has(referenceKey(one)) }, fs);
    if (one.kind === 'symbol') return false;
    const known = scripts();
    return known !== null && !known.has(one.value);
  });
}
