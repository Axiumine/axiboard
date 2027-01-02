// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The team folder of a repository on the disk. Whoever can commit there writes it, so it is read as something hostile:
// no link is followed, nothing large is read, and a name is a name or it is told why it is not. It is written inside that
// folder only, all of a change or none of it, and git is never asked anything.

import { createHash } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { AgentPackageFile } from '../../../common/ipc/agents-package-api';
import type { RepositoryItemKind } from '../../../common/ipc/agents-repository-api';
import { Refusal } from '../../session-control-messages';
import { IGNORED, readPackageFolder, readPlainFile, type PackageFolder } from '../agent-package-read';
import { isFileId, WRONG_ID } from '../agents-file/read';
import { isSkillPath } from '../skill-files';
import { TEAM_FOLDER, withLf } from './layout';

/** More than any team has, and few enough to be read at once when the list is opened. */
const MOST_ENTRIES = 500;
const MOST_TOGETHER = 20_000_000;
/** What an entry counts beside its size, so that a folder of empty files ends too. */
const ENTRY_COST = 1000;
/** The largest file of a squad, and the largest notice. */
const MOST_TEXT = 100_000;
export const NOTICE = 'NOTICE.txt';
const SQUAD_END = '.json';
const TOO_LARGE = 'It is too large to be read, alone or with the others of this folder.';
/** What one agent's folder holds at most: more than an agent is, and little enough to be read before a yes. */
const MOST_FOLDER_BYTES = 5_000_000;
const MOST_FOLDER_FILES = 500;
const MOST_FILE_LINES = 20_000;
const MOST_FOLDER_LINES = 100_000;
const MANY_BYTES = 'more than 5 MB';
const MANY_FILES = `more than ${MOST_FOLDER_FILES} files`;

const KINDS = { agent: 'agents', squad: 'squads' } as const;

export interface TeamEntry {
  what: RepositoryItemKind;
  id: string;
  /** Why it is not read; '' when it can be. */
  reason: string;
}

/** What is left to read of a repository, in bytes. */
export interface Budget {
  left: number;
}
export const budget = (): Budget => ({ left: MOST_TOGETHER });

/** Where an agent's folder or a squad's file is, from the root of the working copy. */
export const placeOf = (what: RepositoryItemKind, id: string): string => `${TEAM_FOLDER}/${KINDS[what]}/${id}${what === 'squad' ? SQUAD_END : ''}`;

const inside = (root: string, at: string): string => path.join(root, ...at.split('/'));

/** Whether an id can name a folder on every computer: `con` cannot on Windows. */
export const isTeamId = (id: string): boolean => isFileId(id) && isSkillPath(id);

/** The entries of a folder; none when it is not there, and a refusal when it is a link or a file. */
function entriesOf(root: string, at: string): fs.Dirent[] {
  const dir = inside(root, at);
  const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
  if (!stat) return [];
  if (!stat.isDirectory()) throw new Refusal(`${at} is not a folder, or is a link: a link is not followed.`);
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  if (entries.length > MOST_ENTRIES) throw new Refusal(`${at} has more than ${MOST_ENTRIES} entries: it is not read.`);
  return entries;
}

/** What a folder of agents or of squads has; what is neither is not a part of it, as a README. */
function kindIn(root: string, what: RepositoryItemKind): TeamEntry[] {
  return entriesOf(root, `${TEAM_FOLDER}/${KINDS[what]}`).flatMap((entry) => {
    const isLink = entry.isSymbolicLink();
    const isOne = isLink || (what === 'agent' ? entry.isDirectory() : entry.isFile());
    if (!isOne || (what === 'squad' && !entry.name.endsWith(SQUAD_END))) return [];
    const id = what === 'squad' ? entry.name.slice(0, -SQUAD_END.length) : entry.name;
    const nameReason = isTeamId(id) ? '' : WRONG_ID;
    return [{ what, id, reason: isLink ? 'It is a link: a link is not followed.' : nameReason }];
  });
}

/** All that the team folder of a working copy has, or a refusal that says why it is not read. */
export function teamEntries(root: string): TeamEntry[] {
  entriesOf(root, TEAM_FOLDER);
  return [...kindIn(root, 'agent'), ...kindIn(root, 'squad')];
}

/** What a folder holds: `cost` is what it takes of what is left to read of the repository. */
interface Weight {
  cost: number;
  bytes: number;
  files: number;
}

/** Adds all that is in a folder to `weight`. It stops as soon as that is more than is read. */
function weigh(dir: string, most: number, weight: Weight = { cost: 0, bytes: 0, files: 0 }): Weight {
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const at = path.join(dir, entry.name);
    weight.cost += ENTRY_COST;
    if (entry.isDirectory()) weigh(at, most, weight);
    else {
      const { size } = fs.lstatSync(at);
      weight.cost += size;
      weight.bytes += size;
      weight.files += 1;
    }
    if (weight.cost > most) throw new Refusal(TOO_LARGE);
    if (weight.bytes > MOST_FOLDER_BYTES) throw new Refusal(`It is too large: it has ${MANY_BYTES}.`);
    if (weight.files > MOST_FOLDER_FILES) throw new Refusal(`It has ${MANY_FILES}: it is not read.`);
  }
  return weight;
}

function linesOf(text: string): number {
  let ends = 0;
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) ends += 1;
  return text.endsWith('\n') ? ends : ends + 1;
}

/** What of the files of an agent is more than is read of one from a repository, by file; `folder` for all of them. */
export function overLimits(folder: string, files: readonly AgentPackageFile[]): { file: string; what: string; count: number }[] {
  const over: { file: string; what: string; count: number }[] = [];
  const found = (file: string, what: string): void => {
    over.push({ file, what, count: 1 });
  };
  let lines = 0;
  let bytes = 0;
  for (const { path: file, text } of files) {
    const own = linesOf(text);
    if (own > MOST_FILE_LINES) found(file, `more than ${MOST_FILE_LINES} lines`);
    lines += own;
    bytes += Buffer.byteLength(text);
  }
  if (lines > MOST_FOLDER_LINES) found(folder, `more than ${MOST_FOLDER_LINES} lines in all its files`);
  if (bytes > MOST_FOLDER_BYTES) found(folder, MANY_BYTES);
  if (files.length > MOST_FOLDER_FILES) found(folder, MANY_FILES);
  return over;
}

/** Refuses what has too many lines to be read before a yes, with the file and why. */
function checkLength(folder: string, files: readonly AgentPackageFile[]): void {
  const [over] = overLimits(folder, files);
  if (over) throw new Refusal(`${over.file} has ${over.what}: it is too long to be read.`);
}

/** The marks that git leaves in a file when two changes meet. Both are asked for: one alone can be a text about git. */
export const hasConflict = (text: string): boolean => /^<{7}(?: |$)/m.test(text) && /^>{7}(?: |$)/m.test(text);

/** A text with its lines ended alike, or a refusal when a conflict was left in it. */
function plain(text: string, shown: string): string {
  const read = withLf(text);
  if (hasConflict(read)) throw new Refusal(`${shown} has the marks of a conflict of git: resolve it first.`);
  return read;
}

/** The folder of an agent that `teamEntries` gave. */
export function agentFolder(root: string, id: string, left: Budget = budget()): PackageFolder {
  const dir = inside(root, placeOf('agent', id));
  left.left -= weigh(dir, left.left).cost;
  const folder = readPackageFolder(dir);
  const read = {
    ...folder,
    manifest: plain(folder.manifest, 'agent.json'),
    instructions: plain(folder.instructions, 'INSTRUCTIONS.md'),
    skills: folder.skills.map(({ name, text, files }) => ({ name, text: plain(text, `skills/${name}/SKILL.md`), files: files.map((file) => ({ path: file.path, text: plain(file.text, `skills/${name}/${file.path}`) })) })),
  };
  checkLength(id, [{ path: 'agent.json', text: read.manifest }, { path: 'INSTRUCTIONS.md', text: read.instructions }, ...read.skills.flatMap(({ name, text, files }) => [{ path: `skills/${name}/SKILL.md`, text }, ...files.map((file) => ({ path: `skills/${name}/${file.path}`, text: file.text }))])]);
  return read;
}

/** The notice of a licence that is beside an agent; none when there is none. */
export function noticeText(root: string, id: string): string[] {
  const file = inside(root, `${placeOf('agent', id)}/${NOTICE}`);
  if (!fs.existsSync(file)) return [];
  const text = plain(readPlainFile(file, MOST_TEXT, NOTICE), NOTICE);
  checkLength(id, [{ path: NOTICE, text }]);
  return [text];
}

/** The text of a squad that `teamEntries` gave. */
export function squadText(root: string, id: string, left: Budget = budget()): string {
  const shown = `${id}${SQUAD_END}`;
  const text = readPlainFile(inside(root, placeOf('squad', id)), MOST_TEXT, shown);
  left.left -= text.length + ENTRY_COST;
  if (left.left < 0) throw new Refusal(TOO_LARGE);
  return plain(text, shown);
}

/** A change of the files of a repository, its paths from the root of the working copy. */
export interface TeamChange {
  files: readonly AgentPackageFile[];
  /** The files that go. */
  removed: readonly string[];
  /** The folders of the skills that go, once their files are gone. */
  emptied: readonly string[];
}

type Undo = (() => void)[];

/** The folders above a file, made where they are missing. One that is a link stops the change. */
function makeFolders(root: string, at: string, undo: Undo): void {
  const names = at.split('/').slice(0, -1);
  for (const [index] of names.entries()) {
    const shown = names.slice(0, index + 1).join('/');
    const dir = inside(root, shown);
    const stat = fs.lstatSync(dir, { throwIfNoEntry: false });
    if (stat?.isDirectory()) continue;
    if (stat) throw new Refusal(`${shown} is not a folder, or is a link: nothing was written.`);
    fs.mkdirSync(dir);
    undo.push(() => fs.rmdirSync(dir));
  }
}

function plainBytes(file: string, shown: string): Buffer {
  if (!fs.lstatSync(file).isFile()) throw new Refusal(`${shown} is not a file, or is a link: nothing was written.`);
  return fs.readFileSync(file);
}

/** The bytes of a plain file, or null when there is none. */
const bytesOf = (file: string, shown: string): Buffer | null => (fs.lstatSync(file, { throwIfNoEntry: false }) ? plainBytes(file, shown) : null);

function putOne(root: string, { path: at, text }: AgentPackageFile, undo: Undo): void {
  makeFolders(root, at, undo);
  const file = inside(root, at);
  const before = bytesOf(file, at);
  undo.push(() => (before === null ? fs.rmSync(file, { force: true }) : fs.writeFileSync(file, before)));
  // In its place, and not beside it: a script stays one that can be run.
  fs.writeFileSync(file, text, { flag: before === null ? 'wx' : 'w' });
}

function removeOne(root: string, at: string, undo: Undo): void {
  const file = inside(root, at);
  const before = bytesOf(file, at);
  if (before === null) return;
  const { mode } = fs.lstatSync(file);
  fs.unlinkSync(file);
  undo.push(() => fs.writeFileSync(file, before, { mode }));
}

/**
 * Takes away a folder whose files are gone, with the empty ones in it. Any other file in it is one that nobody was shown:
 * it stops the change.
 */
function removeFolder(root: string, at: string, undo: Undo): void {
  for (const entry of entriesOf(root, at)) {
    const under = `${at}/${entry.name}`;
    if (entry.isDirectory()) removeFolder(root, under, undo);
    else if (entry.name === IGNORED) removeOne(root, under, undo);
    else throw new Refusal(`${under} came after this was shown: nothing was written. Look at it again.`);
  }
  const dir = inside(root, at);
  const { mode } = fs.lstatSync(dir);
  fs.rmdirSync(dir);
  undo.push(() => fs.mkdirSync(dir, { mode }));
}

/** What the files of a change are on the disk now, byte by byte, for who must know that they are still those that were shown. */
export function printsOf(root: string, { files, removed }: TeamChange): string[] {
  return [...files.map(({ path: at }) => at), ...removed].map((at) => {
    const file = inside(root, at);
    // Not lstat: it fails where a file is in the place of a folder above this one.
    return fs.existsSync(file) ? createHash('sha256').update(plainBytes(file, at)).digest('hex') : '';
  });
}

/**
 * Writes all of a change; when a part of it fails, what was there is put back. What goes is taken away first: where the
 * case of a name does not count, a file that only changes it would be taken away after it was written, and a file can
 * give its name to a folder.
 */
export function putTeam(root: string, { files, removed, emptied }: TeamChange): void {
  const undo: Undo = [];
  try {
    for (const at of removed) removeOne(root, at, undo);
    for (const at of emptied) removeFolder(root, at, undo);
    for (const file of files) putOne(root, file, undo);
  } catch (err) {
    for (const back of undo.toReversed()) back();
    throw err;
  }
}
