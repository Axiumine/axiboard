// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// project-search.js — search and replace across the files of a folder, the way
// VS Code's Search view does it: a query (match case, whole word, regular
// expression), files to include and to exclude, results by file and line,
// and replacing all of them, the ones of a file, or one match.
//
// Which files: in a Git checkout, the ones Git knows plus the untracked ones it
// does not ignore (git ls-files), so .gitignore is respected; with includeIgnored,
// the ignored ones too (a .env), but the dependency and build folders. Elsewhere,
// every file but the folders a code editor leaves out (node_modules, .git, …).
// Binary files and files over 2 MB are not searched.
//
// The work runs in a worker thread (workers/search-files.js), so a big folder
// never freezes the window; `search` and `replace` are what main.js calls.

import fs from 'fs';
import path from 'path';
import { execFileSync } from 'child_process';
import * as textSearchModule from '../../shared/src/text-search';
import type { Worker as WorkerThread } from 'worker_threads';
import { writeFileThrough } from './atomic-write';
import { listedFiles, ownWriteAsync } from './agent-setup/own-writes';
import { beginWrite, changesOf, createGate, endWrite, requestStop } from './replace-gate';
import type { ReplaceGate } from './replace-gate';
import { outsideToolFolders } from './search-ignored';
import { fieldsOf, messageOf as errorMessage, isList } from '../common/unknown-values';

/** What this module uses of the search helpers the window shares (shared/src/text-search.ts). */
interface TextSearchApi {
  buildSearchRegExp(options: SearchOptions): RegExp;
  matchesInLine(regex: RegExp, line: string, limit?: number): Array<{ column: number; length: number; text: string }>;
  replacementFor(options: SearchOptions, matchText: string, replace: string, context?: { line: string; column: number } | null): string;
  expandReplacement(replace: string, m: RegExpExecArray): string;
  preserveCase(matched: string, replacement: string): string;
  globListMatcher(list: string): ((relPath: string) => boolean) | null;
}
const textSearch: TextSearchApi = textSearchModule;

/** The options of a search or a replace, as the window or a phone sends them. */
interface SearchOptions {
  query: string;
  isRegex: boolean;
  matchCase: boolean;
  wholeWord: boolean;
  preserveCase: boolean;
  include: string;
  exclude: string;
  /** Also the files .gitignore ignores, outside the folders tools fill (search-ignored.ts). */
  includeIgnored: boolean;
  maxResults: number;
}

interface SearchMatch {
  line: number;
  column: number;
  length: number;
  text: string;
  before: string;
  after: string;
}

export interface SearchFileResult {
  path: string;
  matches: SearchMatch[];
}

export interface SearchFailure {
  ok: false;
  error: string;
  cancelled?: true;
}

export interface SearchSuccess {
  ok: true;
  files: SearchFileResult[];
  matchCount: number;
  fileCount: number;
  limitHit: boolean;
  timedOut: boolean;
}

export interface ReplaceSuccess {
  ok: true;
  replaced: number;
  files: number;
  skipped: Array<{ path: string; reason: string }>;
  /** It stopped before the end, out of time: the files and matches above are what it changed. */
  timedOut?: true;
  /** It was ended while a write did not end, as one to a mount that does not answer: the last file may not have been written. */
  lastFileUnsure?: true;
}

export type SearchResult = SearchSuccess | SearchFailure;
export type ReplaceResult = ReplaceSuccess | SearchFailure;

/** What the window or a phone sends: the search options, and for a replace the replacement and the files (with the matches to change). */
export interface RawSearchOptions {
  query?: unknown;
  isRegex?: unknown;
  matchCase?: unknown;
  wholeWord?: unknown;
  preserveCase?: unknown;
  include?: unknown;
  exclude?: unknown;
  includeIgnored?: unknown;
  maxResults?: unknown;
  replace?: unknown;
  files?: unknown;
}

interface ReplaceTarget {
  path?: unknown;
  matches?: unknown;
}

interface ReplaceMatch {
  line?: unknown;
  column?: unknown;
  text?: unknown;
}

interface ReplaceEdit {
  column: number;
  length: number;
  value: string;
}

/** What a search runs against a folder: the options, and when it must stop. */
interface WorkerJob {
  type: 'search' | 'replace';
  root: string;
  options: RawSearchOptions;
  deadline?: number;
  /** For a replace: the memory it shares with this thread, so that it is not ended in the middle of a write. */
  gate?: ReplaceGate;
}

export const MAX_FILE_BYTES = 2 * 1024 * 1024;
const MAX_FILES = 200000;
const DEFAULT_MAX_RESULTS = 20000;
const BEFORE_CHARS = 60;
const AFTER_CHARS = 200;
const MAX_MATCHES_PER_LINE = 1000;
// Left out of a folder that is not a Git checkout, as VS Code's files.exclude and search.exclude do.
const SKIPPED_NAMES = new Set(['.git', '.svn', '.hg', 'CVS', '.DS_Store', 'Thumbs.db', 'node_modules', 'bower_components']);

// --- Which files ---

function gitFiles(root: string, which: string[]): string[] | null {
  try {
    const out = execFileSync('git', ['ls-files', '-z', ...which, '--exclude-standard'], {
      cwd: root, maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'ignore'],
      env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', LC_ALL: 'C' },
    });
    return [...new Set(String(out).split('\0').filter(Boolean))];
  } catch {
    return null;
  }
}

function walkFiles(root: string): string[] {
  const out: string[] = [];
  const stack = [''];
  while (stack.length && out.length < MAX_FILES) {
    const rel = String(stack.pop());
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(path.join(root, rel), { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (SKIPPED_NAMES.has(entry.name)) continue;
      const child = rel ? `${rel}/${entry.name}` : entry.name;
      // Symbolic links to folders are not followed (a link to a parent would never end).
      if (entry.isDirectory()) stack.push(child);
      else if (entry.isFile() || entry.isSymbolicLink()) out.push(child);
    }
  }
  return out.sort();
}

/** The folder's files, relative with '/' separators, in a stable order; with `includeIgnored`, the ones .gitignore ignores too. */
export function listFiles(root: string, includeIgnored = false): string[] {
  const known = gitFiles(root, ['--cached', '--others']);
  const ignored = known && includeIgnored ? outsideToolFolders(gitFiles(root, ['--others', '--ignored'])) : [];
  const files = known ? known.concat(ignored) : walkFiles(root);
  // A node_modules committed to the repository is still left out, as VS Code does.
  return files.filter(rel => !rel.split('/').some(part => SKIPPED_NAMES.has(part))).slice(0, MAX_FILES).sort();
}

/** The file's text, or null for one that is not searched (too big, binary, gone). */
function readText(absolute: string): { buffer: Buffer; text: string } | null {
  let stat: fs.Stats;
  try { stat = fs.statSync(absolute); } catch { return null; }
  if (!stat.isFile() || stat.size > MAX_FILE_BYTES) return null;
  let buffer: Buffer;
  try { buffer = fs.readFileSync(absolute); } catch { return null; }
  if (buffer.subarray(0, 8000).includes(0)) return null;
  return { buffer, text: buffer.toString('utf8') };
}

function normalizeOptions(opts: RawSearchOptions = {}): SearchOptions {
  return {
    query: String(opts.query || ''),
    isRegex: !!opts.isRegex,
    matchCase: !!opts.matchCase,
    wholeWord: !!opts.wholeWord,
    // Replace in the case of each match (VS Code's Preserve Case).
    preserveCase: !!opts.preserveCase,
    include: typeof opts.include === 'string' ? opts.include : '',
    exclude: typeof opts.exclude === 'string' ? opts.exclude : '',
    includeIgnored: !!opts.includeIgnored,
    maxResults: typeof opts.maxResults === 'number' && Number.isInteger(opts.maxResults) && opts.maxResults > 0 ? Math.min(opts.maxResults, DEFAULT_MAX_RESULTS) : DEFAULT_MAX_RESULTS,
  };
}

/** The lines of a text without their line endings (\n or \r\n). */
function splitLines(text: string): string[] {
  return text.split('\n').map(line => (line.endsWith('\r') ? line.slice(0, -1) : line));
}

// --- Search ---

/**
 * { ok, files: [{ path, matches: [{ line, column, length, text, before, after }] }],
 * matchCount, fileCount, limitHit } for the query in `root`. Lines are 1-based,
 * columns 0-based UTF-16 offsets, as a JavaScript string counts them.
 */
export function searchRoot(root: string, rawOptions: RawSearchOptions | undefined, { deadline = Infinity }: { deadline?: number } = {}): SearchResult {
  const options = normalizeOptions(rawOptions);
  let regex: RegExp;
  try { regex = textSearch.buildSearchRegExp(options); } catch (err) { return { ok: false, error: errorMessage(err) }; }
  const include = textSearch.globListMatcher(options.include);
  const exclude = textSearch.globListMatcher(options.exclude);
  // A plain query is looked for in the whole text first: most files do not have it.
  const quick = options.isRegex ? null : new RegExp(regex.source, regex.flags.replace('g', ''));
  const files: SearchFileResult[] = [];
  let matchCount = 0;
  let limitHit = false;
  let timedOut = false;
  for (const rel of listFiles(root, options.includeIgnored)) {
    if (include && !include(rel)) continue;
    if (exclude && exclude(rel)) continue;
    if (Date.now() > deadline) { timedOut = true; break; }
    const read = readText(path.join(root, rel));
    if (!read) continue;
    if (quick && !quick.test(read.text)) continue;
    const matches: SearchMatch[] = [];
    const lines = splitLines(read.text);
    for (let i = 0; i < lines.length && !limitHit; i += 1) {
      const line = lines[i];
      for (const m of textSearch.matchesInLine(regex, line, MAX_MATCHES_PER_LINE)) {
        matches.push({
          line: i + 1, column: m.column, length: m.length, text: m.text,
          before: line.slice(Math.max(0, m.column - BEFORE_CHARS), m.column),
          after: line.slice(m.column + m.length, m.column + m.length + AFTER_CHARS),
        });
        matchCount += 1;
        if (matchCount >= options.maxResults) { limitHit = true; break; }
      }
    }
    if (matches.length) files.push({ path: rel, matches });
    if (limitHit) break;
  }
  return { ok: true, files, matchCount, fileCount: files.length, limitHit: limitHit || timedOut, timedOut };
}

// --- Replace ---

/** The file inside `root` for a relative path, refusing one outside it (also through a link). */
function fileInside(root: string, rel: unknown): string {
  if (typeof rel !== 'string' || !rel || rel.includes('\0') || path.isAbsolute(rel)) throw new Error('Not a file of this folder');
  const absolute = path.resolve(root, rel);
  const realRoot = fs.realpathSync(root);
  const real = fs.realpathSync(absolute);
  const relative = path.relative(realRoot, real);
  if (!relative || relative.startsWith('..') || path.isAbsolute(relative)) throw new Error('Not a file of this folder');
  return absolute;
}

/** What a replace holds across its files: the options, the answer being made, and the memory shared with the thread that may end it. */
interface ReplaceRun {
  options: SearchOptions;
  replace: string;
  regex: RegExp;
  sticky: RegExp;
  gate: ReplaceGate;
  out: ReplaceSuccess;
}

/** What a replace is given besides the folder and the options: when to stop, and the memory shared with the thread that may end it. */
interface ReplaceBudget {
  deadline?: number;
  gate?: ReplaceGate;
}

/** A file's new text, ready to be written. */
interface ReplacedFile {
  absolute: string;
  rel: string;
  next: string;
  count: number;
}

/** The piece at `index` of a file, with its ending. */
const pieceAt = (pieces: string[], index: number): string => pieces.slice(index, index + 1).join('');

/** The line at `index` of a file's pieces, without its ending. */
function lineAt(pieces: string[], index: number): string {
  return pieceAt(pieces, index).replace(/\r?\n$/, '');
}

/** The line and column a match of the search names, or null when the file has no such line. */
function placeOf(pieces: string[], match: ReplaceMatch): { index: number; column: number } | null {
  const index = Number(match?.line) - 1;
  const column = Number(match?.column);
  return Number.isInteger(index) && index >= 0 && index < pieces.length && Number.isInteger(column) ? { index, column } : null;
}

/** The edit for a match the search found, or null when the line no longer has it there. */
function editForMatch(pieces: string[], match: ReplaceMatch, run: ReplaceRun): (ReplaceEdit & { index: number }) | null {
  const place = placeOf(pieces, match);
  if (!place) return null;
  run.sticky.lastIndex = place.column;
  const m = run.sticky.exec(lineAt(pieces, place.index));
  if (!m || m[0] !== match.text || m[0].length === 0) return null;
  const value = run.options.isRegex ? textSearch.expandReplacement(run.replace, m) : run.replace;
  return { index: place.index, column: place.column, length: m[0].length, value: run.options.preserveCase ? textSearch.preserveCase(m[0], value) : value };
}

/**
 * The edits to make in the lines of a file, by line index: the matches given
 * for it (each checked against the line as it is now), or every match of the
 * query when none are given. `stale` counts the given matches that moved.
 */
function planEdits(pieces: string[], target: ReplaceTarget, run: ReplaceRun): { edits: Map<number, ReplaceEdit[]>; stale: number } {
  const edits = new Map<number, ReplaceEdit[]>();
  const add = (index: number, edit: ReplaceEdit) => {
    const list = edits.get(index);
    if (list) list.push(edit); else edits.set(index, [edit]);
  };
  let stale = 0;
  if (isList(target.matches)) {
    for (const match of target.matches) {
      const edit = editForMatch(pieces, fieldsOf(match), run);
      if (edit) add(edit.index, edit); else stale += 1;
    }
    return { edits, stale };
  }
  for (let index = 0; index < pieces.length; index += 1) {
    const line = lineAt(pieces, index);
    for (const m of textSearch.matchesInLine(run.regex, line, MAX_MATCHES_PER_LINE)) {
      add(index, { column: m.column, length: m.length, value: textSearch.replacementFor(run.options, m.text, run.replace, { line, column: m.column }) });
    }
  }
  return { edits, stale };
}

/** Make the edits in the pieces of a file, from the end of each line so earlier columns stay right (overlapping ones are dropped); how many were made. */
function applyEdits(pieces: string[], edits: Map<number, ReplaceEdit[]>): number {
  let count = 0;
  for (const [index, list] of edits) {
    let line = lineAt(pieces, index);
    const ending = pieceAt(pieces, index).slice(line.length);
    list.sort((a, b) => b.column - a.column);
    let limit = Infinity;
    for (const edit of list) {
      if (edit.column + edit.length > limit) continue;
      line = line.slice(0, edit.column) + edit.value + line.slice(edit.column + edit.length);
      limit = edit.column;
      count += 1;
    }
    pieces[index] = line + ending;
  }
  return count;
}

/** Write a file's new text, taking the gate for the write; false when the thread that started the replace asked it to stop. */
function writeReplaced({ absolute, rel, next, count }: ReplacedFile, run: ReplaceRun): boolean {
  if (!beginWrite(run.gate)) return false;
  let written = 0;
  try {
    writeFileThrough(absolute, next);
    written = count;
    run.out.replaced += count;
    run.out.files += 1;
  } catch (err) {
    run.out.skipped.push({ path: rel, reason: errorMessage(err) });
  }
  endWrite(run.gate, written);
  return true;
}

/** Replace in one file of the list; false when it was asked to stop before writing it. */
function replaceInFile(root: string, target: ReplaceTarget, run: ReplaceRun): boolean {
  const raw = target.path;
  const rel = String(raw);
  const { skipped } = run.out;
  let absolute: string;
  try { absolute = fileInside(root, raw); } catch (err) { skipped.push({ path: rel, reason: errorMessage(err) }); return true; }
  const read = readText(absolute);
  if (!read) { skipped.push({ path: rel, reason: 'Not a text file, too big, or gone' }); return true; }
  if (!Buffer.from(read.text, 'utf8').equals(read.buffer)) { skipped.push({ path: rel, reason: 'Not UTF-8 text' }); return true; }
  // Lines with their endings, so the file keeps its own (\n or \r\n).
  const pieces = read.text.split(/(?<=\n)/);
  const { edits, stale } = planEdits(pieces, target, run);
  if (stale) skipped.push({ path: rel, reason: `${stale} match${stale === 1 ? '' : 'es'} changed since the search` });
  if (!edits.size) return true;
  const count = applyEdits(pieces, edits);
  const next = pieces.join('');
  return next === read.text || writeReplaced({ absolute, rel, next, count }, run);
}

/**
 * Replace in the listed files: the matches given for a file (each checked
 * against the file as it is now; one that changed is left alone), or every
 * match of the query in a file listed without matches. Each file is written
 * whole, and the loop looks at the deadline between two files: past it, it
 * stops and says so (`timedOut`) with what it has changed. Returns { ok,
 * replaced, files, skipped: [{ path, reason }], timedOut? }.
 */
export function replaceInRoot(root: string, rawOptions: RawSearchOptions | undefined, { deadline = Infinity, gate = createGate() }: ReplaceBudget = {}): ReplaceResult {
  const options = normalizeOptions(rawOptions);
  let regex: RegExp;
  try { regex = textSearch.buildSearchRegExp(options); } catch (err) { return { ok: false, error: errorMessage(err) }; }
  const out: ReplaceSuccess = { ok: true, replaced: 0, files: 0, skipped: [] };
  const replace = typeof rawOptions?.replace === 'string' ? rawOptions.replace : '';
  const run: ReplaceRun = { options, replace, regex, sticky: new RegExp(regex.source, regex.flags.replace('g', '') + 'y'), gate, out };
  const targets: unknown[] = isList(rawOptions?.files) ? rawOptions.files : [];
  for (const target of targets) {
    if (Date.now() > deadline || !replaceInFile(root, fieldsOf(target), run)) { out.timedOut = true; break; }
  }
  return out;
}

// --- In a worker ---

const running = new Map<string, { worker: WorkerThread; resolve: (result: SearchResult) => void }>(); // caller key → { worker, resolve }
const SEARCH_TIMEOUT_MS = 60 * 1000;
// How long a worker that is still writing a file is given before it is asked again.
const WRITE_WAIT_MS = 50;
// How long a write that does not end (a mount that does not answer) is waited for, after the time of the replace is out.
const WRITE_HANG_MS = 10 * 1000;

/** What a replace answers when it was ended: the files and matches it had changed; `hung` when a write was still under way. */
function endedReplace(gate: ReplaceGate, hung: boolean): ReplaceSuccess {
  const { files, matches } = changesOf(gate);
  const ended: ReplaceSuccess = { ok: true, replaced: matches, files, skipped: [], timedOut: true };
  if (hung) ended.lastFileUnsure = true;
  return ended;
}

function runInWorker(key: string | null, job: WorkerJob): Promise<SearchResult | ReplaceResult> {
  const { Worker } = require('worker_threads') as typeof import('worker_threads');
  const previous = key ? running.get(key) : null;
  if (previous) {
    previous.resolve({ ok: false, cancelled: true, error: 'A newer search replaced this one' });
    void previous.worker.terminate();
  }
  return new Promise((resolve) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout>;
    const finish = (result: SearchResult | ReplaceResult) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      if (key && running.get(key)?.worker === worker) running.delete(key);
      resolve(result);
    };
    const worker = new Worker((require('./app-paths') as typeof import('./app-paths')).worker('search-files'), { workerData: job });
    let waits = 0;
    const giveUp = () => {
      // A replace is not ended in the middle of a write: it is asked to stop, and the write under way is waited for, for a while.
      const writing = !!job.gate && !requestStop(job.gate);
      if (writing && waits < WRITE_HANG_MS / WRITE_WAIT_MS) { waits += 1; timer = setTimeout(giveUp, WRITE_WAIT_MS); return; }
      finish(job.gate ? endedReplace(job.gate, writing) : { ok: false, error: 'The search took too long' });
      void worker.terminate();
    };
    timer = setTimeout(giveUp, SEARCH_TIMEOUT_MS + 5000);
    if (key) running.set(key, { worker, resolve: finish });
    worker.once('message', (result: SearchResult | ReplaceResult) => { finish(result); void worker.terminate(); });
    worker.once('error', (err: Error) => finish({ ok: false, error: err.message }));
    worker.once('exit', () => finish({ ok: false, error: 'The search stopped' }));
  });
}

function checkedRoot(root: unknown): string | null {
  if (typeof root !== 'string' || !path.isAbsolute(root)) return null;
  try { return fs.statSync(root).isDirectory() ? root : null; } catch { return null; }
}

/** Search a folder; a new search by the same `caller` stops the one before it. */
export function search(root: string, options: RawSearchOptions, { caller = 'window' }: { caller?: string } = {}): Promise<SearchResult | ReplaceResult> {
  if (!checkedRoot(root)) return Promise.resolve({ ok: false, error: 'Folder not found' });
  return runInWorker(`${caller}\0${root}`, { type: 'search', root, options, deadline: Date.now() + SEARCH_TIMEOUT_MS });
}

export function replace(root: string, options: RawSearchOptions): Promise<SearchResult | ReplaceResult> {
  if (!checkedRoot(root)) return Promise.resolve({ ok: false, error: 'Folder not found' });
  return ownWriteAsync(listedFiles(root, fieldsOf(options).files), () => runInWorker(null, { type: 'replace', root, options, deadline: Date.now() + SEARCH_TIMEOUT_MS, gate: createGate() }));
}
