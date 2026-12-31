// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// commit-message.js — a commit message for what is staged, written by rules
// alone: no network, no AI, no clock, no randomness. The same input always
// gives the same text. Pure: git-actions.js (readStagedChanges) reads the
// repository, this file only reads what it is given.
//
// Input: `git diff --cached -M` as --name-status -z and --numstat -z, plus the
// diff text with --unified=0, which only the whitespace rule reads.
//
// Message:  type(scope): summary          (subject, at most 72 characters)
//
//           Added:                        (body, with two files or more)
//           - path (+12 -0)
//           ...Modified, Deleted, Renamed ("old -> new"); "(binary)" for a
//           binary file; at most 20 files, then "- and N more" and a total.
//
// 1. Each file has one category, the first that fits:
//    ci      .github/workflows/, .github/actions/, and other CI services' files
//    test    under test/, tests/, __tests__/, __mocks__/, __snapshots__/, or
//            named *.test.*, *.spec.*, *_test.go|py|rb, test_*.py
//    docs    under docs/ or doc/
//    build   package.json, lockfiles, build manifests (Cargo.toml, go.mod,
//            Dockerfile, Makefile, tsconfig*.json, app.json, eas.json ...),
//            bundler and packager configs, build/, scripts named
//            build|bundle|pack|release|after-pack|before-pack|notarize|dist|sign
//    docs    *.md, *.mdx, *.rst, *.adoc, README, LICENSE, CHANGELOG ...
//    style   *.css, *.scss, *.sass, *.less, *.styl
//    config  dotfiles and dot folders, *.config.js|ts, *.yml, *.toml, *.ini ...
//    asset   images, fonts, media, PDF, and any other binary file
//    source  everything else
//
// 2. Type:
//    - every file in one category: ci, test, docs, build or style; config and
//      asset are chore.
//    - no source file: the first present of build, ci, style, test, chore
//      (config or asset), docs. Documentation never wins over anything else.
//    - source files: tests, docs and the rest that come with them do not
//      count; style sheets count as code. Then, over the code files:
//        a new file                                  feat
//        a deleted or renamed file                   refactor
//        only whitespace changed (see below)         style
//        no line changed (a mode change)             chore
//        at most 30 lines added and removed          fix
//        added lines at least 3 times the removed    feat
//        otherwise                                   refactor
//    Whitespace only: every staged file is modified text of a language where
//    indentation means nothing, and every hunk of the diff reads the same
//    without whitespace.
//
// 3. Scope:
//    - one staged file: its name up to the first dot (git-actions). A name that says
//      little (index, main, package, README ...) or a dotfile takes the
//      workspace instead, if any.
//    - several: the workspace they all share (apps/<name>, packages/<name>:
//      desktop, mobile, shared); outside workspaces, the deepest shared folder
//      whose name says something (none under a dot folder). Files of two workspaces, or in and out of
//      one: no scope. A rename counts both of its paths. Documentation that
//      comes with other files does not count.
//    - never the type again (docs(docs)), never longer than 24 characters.
//
// 4. Summary: about the files that decided the type (the new ones for a feat
//    with new files; otherwise the code files, or those of the winning
//    category). The verb is their status: add, remove, rename, else update.
//    One or two are named ("add a.js and remove b.js" when they differ). More
//    are counted: "add 3 files in public" for those added (removed, renamed),
//    "update 7 files" for every staged file. A subject over 72 characters
//    gives up the names, then the scope, then is cut with "…".

import { present } from '../common/present';
import { baseName, categorize, type FileCategory } from './commit-categories';

export { categorize };

export type FileStatus = 'added' | 'modified' | 'deleted' | 'renamed';
export type CommitType = 'feat' | 'fix' | 'refactor' | 'style' | 'chore' | 'ci' | 'test' | 'docs' | 'build';

/** A staged file: its status, path (and old path for a rename) and line counts. */
export interface StagedFile {
  status: FileStatus;
  path: string;
  oldPath: string | null;
  added: number;
  deleted: number;
  binary: boolean;
}

export interface CategorizedFile extends StagedFile {
  category: FileCategory;
}

export interface StagedInput {
  nameStatus?: string | null;
  numstat?: string | null;
  diff?: string | null;
}

export interface CommitMessage {
  type: CommitType;
  scope: string | null;
  subject: string;
  body: string;
  message: string;
  files: number;
}

interface LineCounts {
  added: number;
  deleted: number;
  binary: boolean;
}

interface TypeDecision {
  type: CommitType;
  deciding: CategorizedFile[];
}

const MAX_SUBJECT = 72;
const MAX_SCOPE = 24;
const MAX_BODY_FILES = 20;
const SMALL_CHANGE_LINES = 30;
const ADDITIONS_FOR_FEAT = 3;

const STATUS_BY_LETTER: Record<string, FileStatus | undefined> = { A: 'added', C: 'added', D: 'deleted', R: 'renamed', M: 'modified', T: 'modified', U: 'modified' };
const VERBS: Record<FileStatus, string> = { added: 'add', modified: 'update', deleted: 'remove', renamed: 'rename' };
const BODY_GROUPS: [FileStatus, string][] = [
  ['added', 'Added'],
  ['modified', 'Modified'],
  ['deleted', 'Deleted'],
  ['renamed', 'Renamed'],
];

function dirName(path: string): string {
  return path.slice(0, Math.max(0, path.lastIndexOf('/')));
}

// --- Reading git's records -------------------------------------------------

/** `--name-status -z`: a status, a NUL, a path (two paths after R and C). */
function parseNameStatus(output: string | null | undefined): Pick<StagedFile, 'status' | 'path' | 'oldPath'>[] {
  const fields = (output || '').split('\0');
  const files: Pick<StagedFile, 'status' | 'path' | 'oldPath'>[] = [];
  for (let i = 0; i < fields.length;) {
    const letter = present(fields[i++], 'status').trim().charAt(0);
    const status = STATUS_BY_LETTER[letter];
    if (!status) continue;
    const twoPaths = letter === 'R' || letter === 'C';
    const oldPath = twoPaths ? fields[i++] : null;
    const path = fields[i++];
    if (path) files.push({ status, path, oldPath: letter === 'R' ? present(oldPath, 'old path') : null });
  }
  return files;
}

/** `--numstat -z`: "added TAB removed TAB path" NUL, a rename "added TAB removed TAB" NUL old NUL new NUL. */
function parseNumstat(output: string | null | undefined): Map<string, LineCounts> {
  const fields = (output || '').split('\0');
  const counts = new Map<string, LineCounts>();
  for (let i = 0; i < fields.length; i += 1) {
    const match = /^(\d+|-)\t(\d+|-)\t([\s\S]*)$/.exec(present(fields[i], 'numstat field'));
    if (!match) continue;
    let path: string | undefined = match[3];
    if (!path) {
      i += 2;
      path = fields[i];
    }
    if (!path) continue;
    const binary = match[1] === '-';
    counts.set(path, { added: binary ? 0 : Number(match[1]), deleted: binary ? 0 : Number(match[2]), binary });
  }
  return counts;
}

/** The staged files, sorted by path: {status, path, oldPath, added, deleted, binary}. */
export function parseStagedChanges(nameStatus: string | null | undefined, numstat: string | null | undefined): StagedFile[] {
  const counts = parseNumstat(numstat);
  return parseNameStatus(nameStatus)
    .map((file) => ({ ...file, added: 0, deleted: 0, binary: false, ...counts.get(file.path) }))
    .sort((a, b) => compare(a.path, b.path));
}

// Code-point order, so the message does not depend on the machine's language.
function compare(a: string, b: string): number {
  return Number(a > b) - Number(a < b);
}

// --- Type ------------------------------------------------------------------

const TYPE_OF_CATEGORY: Record<Exclude<FileCategory, 'source'>, CommitType> = { ci: 'ci', test: 'test', docs: 'docs', build: 'build', style: 'style', config: 'chore', asset: 'chore' };
const WITHOUT_SOURCE: [Exclude<FileCategory, 'source'>, ...Exclude<FileCategory, 'source'>[]][] = [['build'], ['ci'], ['style'], ['test'], ['config', 'asset'], ['docs']];
// A change of indentation changes what these mean.
const INDENTED_RE = /\.(py|pyi|yml|yaml|haml|pug|jade|coffee|nim|fs|sass|styl|md|mdx|mk)$|(^|\/)(makefile|gnumakefile)$/i;

/** The lines of each hunk: what follows its `@@` line up to the next one, or to the next file. */
function hunksOf(lines: string[]): string[][] {
  const hunks: string[][] = [];
  let current: string[] | null = null;
  for (const line of lines) {
    if (line.startsWith('@@')) {
      current = [];
      hunks.push(current);
    } else if (line.startsWith('diff --git ')) current = null;
    else current?.push(line);
  }
  return hunks;
}

/** A hunk that reads the same before and after the change, whitespace aside. */
function sameWithoutWhitespace(hunk: string[]): boolean {
  const text = (sign: string): string =>
    hunk
      .filter((line) => line.startsWith(sign))
      .map((line) => line.slice(1))
      .join('')
      .replace(/\s+/g, '');
  return text('-') === text('+');
}

/** Every hunk of a --unified=0 diff says the same with and without its change, whitespace aside. */
function isWhitespaceOnlyDiff(diff: string | null | undefined): boolean {
  const lines = (diff || '').split('\n');
  if (lines.some((line) => line.startsWith('Binary files ') || line.startsWith('Subproject commit '))) return false;
  const hunks = hunksOf(lines);
  return hunks.length > 0 && hunks.every(sameWithoutWhitespace);
}

/** The type of a change to code files (source, and the style sheets with it). */
function codeType(code: CategorizedFile[], files: CategorizedFile[], diff: string | null | undefined): CommitType {
  if (code.some((file) => file.status === 'added')) return 'feat';
  if (code.some((file) => file.status !== 'modified')) return 'refactor';
  const reformat = files.every((file) => file.status === 'modified' && !file.binary && !INDENTED_RE.test(file.path));
  if (reformat && isWhitespaceOnlyDiff(diff)) return 'style';
  const added = code.reduce((sum, file) => sum + file.added, 0);
  const deleted = code.reduce((sum, file) => sum + file.deleted, 0);
  if (added + deleted === 0) return 'chore';
  if (added + deleted <= SMALL_CHANGE_LINES) return 'fix';
  return added >= ADDITIONS_FOR_FEAT * deleted ? 'feat' : 'refactor';
}

/** The type, and the files that decided it. */
function decideType(files: CategorizedFile[], diff: string | null | undefined): TypeDecision {
  const categories = new Set(files.map((file) => file.category));
  // With no source file among them, the first group of WITHOUT_SOURCE that has one of the files decides.
  const winner = categories.has('source') ? undefined : WITHOUT_SOURCE.find((group) => group.some((category) => categories.has(category)));
  if (winner) return { type: TYPE_OF_CATEGORY[winner[0]], deciding: files.filter((file) => winner.some((category) => category === file.category)) };
  const code = files.filter((file) => file.category === 'source' || file.category === 'style');
  const type = codeType(code, files, diff);
  const added = code.filter((file) => file.status === 'added');
  return { type, deciding: type === 'feat' && added.length ? added : code };
}

// --- Scope -----------------------------------------------------------------

const WORKSPACE_RE = /^(?:apps|packages)\/([^/]+)\//;
const GENERIC_NAMES = new Set([
  'index',
  'main',
  'app',
  'readme',
  'license',
  'licence',
  'changelog',
  'notice',
  'authors',
  'contributing',
  'agents',
  'claude',
  'package',
  'package-lock',
  'config',
  'types',
  'utils',
  'util',
  'helpers',
  'constants',
  'setup',
  '__init__',
  'mod',
  'lib',
  'style',
  'styles',
  '_layout',
  'page',
  'layout',
]);
const GENERIC_DIRS = new Set(['src', 'lib', 'app', 'apps', 'packages', 'public', 'source', 'sources', 'dist']);

function workspaceOf(path: string): string | null {
  return WORKSPACE_RE.exec(path)?.[1] || null;
}

/** The folder all the paths are in ('' for none). */
function commonDir(paths: string[]): string {
  let common: string[] = [];
  paths.forEach((path, index) => {
    const parts = dirName(path).split('/').filter(Boolean);
    if (index === 0) common = parts;
    else {
      let same = 0;
      while (same < common.length && common[same] === parts[same]) same += 1;
      common = common.slice(0, same);
    }
  });
  return common.join('/');
}

function cleanScope(name: string | null | undefined): string | null {
  const scope = (name || '')
    .toLowerCase()
    .replace(/\s+/g, '-')
    .replace(/[^a-z0-9._-]/g, '')
    .replace(/^[._-]+/, '')
    // The lookbehind tries the last run of marks from its start only.
    .replace(/(?<![._-])[._-]+$/, '');
  return scope && scope.length <= MAX_SCOPE ? scope : null;
}

function scopeOf(files: CategorizedFile[]): string | null {
  if (files.length === 1) {
    const stem = baseName(present(files[0], 'file').path).split('.')[0];
    if (stem && !GENERIC_NAMES.has(stem.toLowerCase())) return cleanScope(stem);
    return cleanScope(workspaceOf(present(files[0], 'file').path));
  }
  const others = files.filter((file) => file.category !== 'docs');
  const paths = (others.length ? others : files).flatMap((file) => (file.oldPath ? [file.oldPath, file.path] : [file.path]));
  const workspaces = new Set(paths.map(workspaceOf));
  if (workspaces.size > 1) return null;
  const [workspace] = workspaces;
  if (workspace) return cleanScope(workspace);
  const folders = commonDir(paths).split('/').filter(Boolean);
  if (folders.some((part) => part.startsWith('.'))) return null;
  return cleanScope(folders.findLast((part) => !GENERIC_DIRS.has(part.toLowerCase())));
}

// --- Subject ---------------------------------------------------------------

// A file name may hold a line break or another control character.
function printable(path: string): string {
  // eslint-disable-next-line no-control-regex -- the control characters are what it takes out
  return path.replace(/[\x00-\x1f\x7f]/g, '?');
}

/** How to name a few files: their names, with as much of the folder as tells them apart. */
function shortNames(paths: string[]): string[] {
  const depth = (path: string, parts: number): string => path.split('/').slice(-parts).join('/');
  return paths.map((path) => {
    let parts = 1;
    while (parts < path.split('/').length && paths.some((other) => other !== path && depth(other, parts) === depth(path, parts))) parts += 1;
    return printable(depth(path, parts));
  });
}

function renamePhrase(file: CategorizedFile): string {
  const oldPath = String(file.oldPath);
  const sameFolder = dirName(oldPath) === dirName(file.path);
  const from = sameFolder ? baseName(oldPath) : oldPath;
  const to = sameFolder ? baseName(file.path) : file.path;
  return `rename ${printable(from)} to ${printable(to)}`;
}

/** One or two files by name; null for two renames, which would not fit and are counted. */
function namedSummary(deciding: CategorizedFile[]): string | null {
  const names = shortNames(deciding.map((file) => file.path));
  const phrase = (file: CategorizedFile, i: number): string => (file.oldPath ? renamePhrase(file) : `${VERBS[file.status]} ${names[i]}`);
  if (deciding.length === 1) return phrase(present(deciding[0], 'first file'), 0);
  const [first, second] = [present(deciding[0], 'first file'), present(deciding[1], 'second file')];
  if (first.status === 'renamed' && second.status === 'renamed') return null;
  if (first.status === second.status) return `${VERBS[first.status]} ${names[0]} and ${names[1]}`;
  return `${phrase(first, 0)} and ${phrase(second, 1)}`;
}

/** "add 3 files" for those that were all added (removed, renamed), else "update N files" for all of them. */
function countedSummary(deciding: CategorizedFile[], files: CategorizedFile[], scope: string | null): { long: string; short: string } {
  const statuses = new Set(deciding.map((file) => file.status));
  const verb = statuses.size === 1 ? VERBS[present(deciding[0], 'deciding file').status] : 'update';
  const counted = verb === 'update' ? files : deciding;
  const count = `${verb} ${counted.length} files`;
  let dir = commonDir(counted.map((file) => file.path));
  // Say only what the scope does not: src/public → public.
  const workspace = /^(?:apps|packages)\/([^/]+)(?:\/|$)/.exec(dir);
  if (workspace && cleanScope(workspace[1]) === scope) dir = dir.slice(workspace[0].length);
  else if (dir === 'apps' || dir === 'packages' || (dir && cleanScope(baseName(dir)) === scope)) dir = '';
  return { long: dir ? `${count} in ${printable(dir)}` : count, short: count };
}

// Code points, so that a subject is measured and cut without splitting one.
const codePoints = (text: string): string[] => Array.from(text);

function subjectOf(type: CommitType, scope: string | null, deciding: CategorizedFile[], files: CategorizedFile[]): { subject: string; scope: string | null } {
  const shownScope = scope && scope !== type ? scope : null;
  const tag = shownScope ? `(${shownScope})` : '';
  const scoped = `${type}${tag}: `;
  const bare = `${type}: `;
  // Null for more than two files and for two renames, which are counted; one file alone always has its name.
  const named = deciding.length <= 2 ? namedSummary(deciding) : null;
  const counted = countedSummary(deciding, files, shownScope);
  let candidates: string[];
  if (named === null) candidates = [scoped + counted.long, scoped + counted.short, bare + counted.short];
  else if (deciding.length === 1) candidates = [scoped + named, bare + named];
  else candidates = [scoped + named, scoped + counted.long, scoped + counted.short];
  const fitting = candidates.find((subject) => codePoints(subject).length <= MAX_SUBJECT);
  const subject =
    fitting ||
    codePoints(present(candidates.at(-1), 'candidate'))
      .slice(0, MAX_SUBJECT - 1)
      .join('') + '…';
  return { subject, scope: subject.startsWith(scoped) ? shownScope : null };
}

// --- Body ------------------------------------------------------------------

function bodyLine(file: CategorizedFile): string {
  const name = file.oldPath ? `${printable(file.oldPath)} -> ${printable(file.path)}` : printable(file.path);
  const changed = file.binary ? 'binary' : `+${file.added} -${file.deleted}`;
  return `- ${name} (${changed})`;
}

function bodyOf(files: CategorizedFile[]): string {
  if (files.length < 2) return '';
  const groups = BODY_GROUPS.map(([status, title]) => ({ title, files: files.filter((file) => file.status === status), shown: 0 })).filter((group) => group.files.length);
  // One file of each group in turn, so a long group does not hide the others.
  for (let left = Math.min(MAX_BODY_FILES, files.length); left > 0;) {
    for (const group of groups) {
      if (!left || group.shown >= group.files.length) continue;
      group.shown += 1;
      left -= 1;
    }
  }
  const blocks = groups.map((group) => {
    const lines = [`${group.title}:`, ...group.files.slice(0, group.shown).map(bodyLine)];
    if (group.shown < group.files.length) lines.push(`- and ${group.files.length - group.shown} more`);
    return lines.join('\n');
  });
  if (files.length > MAX_BODY_FILES) {
    const added = files.reduce((sum, file) => sum + file.added, 0);
    const deleted = files.reduce((sum, file) => sum + file.deleted, 0);
    blocks.push(`${files.length} files changed, +${added} -${deleted}`);
  }
  return blocks.join('\n\n');
}

/** The commit message for staged changes, or null when nothing is staged. */
export function generateCommitMessage({ nameStatus, numstat, diff }: StagedInput = {}): CommitMessage | null {
  const files = parseStagedChanges(nameStatus, numstat).map((file) => ({ ...file, category: categorize(file.path, file.binary) }));
  if (!files.length) return null;
  const { type, deciding } = decideType(files, diff);
  const { subject, scope } = subjectOf(type, scopeOf(files), deciding, files);
  const body = bodyOf(files);
  return { type, scope, subject, body, message: body ? `${subject}\n\n${body}` : subject, files: files.length };
}
