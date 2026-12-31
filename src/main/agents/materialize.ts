// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folder of an agent's approved skills, as Claude Code takes a plugin (--plugin-dir). It holds a manifest with the
// agent's slug and, for each skill, a SKILL.md with the files it brings, and nothing else. It is made from the database
// alone.
//
// Each content has a folder of its own, <root>/<profileId>/<hash>: a change makes another one, so that a session that
// is open goes on reading the one it was given. A folder whose content is not the one it is named after was changed by
// hand: it is written again, or removed.

import { createHash, randomBytes } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { SkillWords } from './agent-skills';
import { COMPILED } from './skill-files';

/** How many folders of one agent are kept, the current one too. */
const KEPT = 8;
/** What a file manager leaves in any folder it shows. */
const IGNORED = '.DS_Store';

/** The files of a folder by their paths in it, with '/'. */
type Files = ReadonlyMap<string, string>;

/** Only the name and the description, written by us as quoted YAML. */
const skillFile = ({ name, description, body }: SkillWords): string => `---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(description)}\n---\n\n${body}\n`;

function filesOf(slug: string, skills: readonly SkillWords[]): Files {
  const files = new Map([['.claude-plugin/plugin.json', `${JSON.stringify({ name: slug })}\n`]]);
  for (const skill of skills) {
    files.set(`skills/${skill.name}/SKILL.md`, skillFile(skill));
    for (const { path: name, text } of skill.files ?? []) files.set(`skills/${skill.name}/${name}`, text);
  }
  return files;
}

function hashOf(files: Files): string {
  const sorted = [...files].toSorted(([a], [b]) => (a < b ? -1 : 1));
  return createHash('sha256').update(JSON.stringify(sorted)).digest('hex').slice(0, 24);
}

/** Removes whatever is there; a link goes itself, and what it points to stays. */
const remove = (target: string): void => fs.rmSync(target, { recursive: true, force: true });

/** What one entry of a folder holds, by the paths in `dir`; null when it is neither a file nor a folder. */
function readEntry(dir: string, at: string, entry: fs.Dirent): Files | null {
  if (entry.isFile()) return new Map(entry.name === IGNORED ? [] : [[at, fs.readFileSync(path.join(dir, at), 'utf8')]]);
  if (!entry.isDirectory()) return null;
  if (entry.name === COMPILED) {
    // A script of the skill was run. It goes: what is in there would run in the place of the script that was approved.
    remove(path.join(dir, at));
    return new Map();
  }
  const inside = read(dir, at);
  // An empty folder is something that was not written.
  return inside?.size === 0 ? new Map([[`${at}/`, '']]) : inside;
}

/** The files under `dir`, without following a link; null when it holds anything that is neither a file nor a folder. */
function read(dir: string, under = ''): Files | null {
  const files = new Map<string, string>();
  for (const entry of fs.readdirSync(path.join(dir, under), { withFileTypes: true })) {
    const inside = readEntry(dir, under ? `${under}/${entry.name}` : entry.name, entry);
    if (!inside) return null;
    for (const [name, text] of inside) files.set(name, text);
  }
  return files;
}

const isFolder = (dir: string): boolean => fs.lstatSync(dir, { throwIfNoEntry: false })?.isDirectory() === true;

function isWhole(dir: string, hash: string): boolean {
  if (!isFolder(dir)) return false;
  const files = read(dir);
  return files !== null && hashOf(files) === hash;
}

/** Writes the files in a new folder, then puts it at `dir`. */
function write(dir: string, files: Files): void {
  const fresh = `${dir}.new-${randomBytes(6).toString('hex')}`;
  for (const [name, text] of files) {
    const file = path.join(fresh, name);
    fs.mkdirSync(path.dirname(file), { recursive: true, mode: 0o700 });
    // A script that names its program is one to run.
    fs.writeFileSync(file, text, { mode: text.startsWith('#!') ? 0o700 : 0o600, flag: 'wx' });
  }
  if (fs.lstatSync(dir, { throwIfNoEntry: false })) {
    const old = `${dir}.old-${randomBytes(6).toString('hex')}`;
    fs.renameSync(dir, old);
    remove(old);
  }
  fs.renameSync(fresh, dir);
}

/** Removes what is not a whole folder of skills, and the oldest beyond those kept. Says whether one was changed. */
function tidy(home: string, current: string): boolean {
  let isChanged = false;
  const kept: { dir: string; at: number }[] = [];
  for (const name of fs.readdirSync(home)) {
    const dir = path.join(home, name);
    if (name === current || name === IGNORED) continue;
    const isVersion = /^[0-9a-f]{24}$/.test(name);
    if (isVersion && isWhole(dir, name)) kept.push({ dir, at: fs.lstatSync(dir).mtimeMs });
    else {
      isChanged ||= isVersion;
      remove(dir);
    }
  }
  const newest = kept.toSorted((a, b) => b.at - a.at);
  for (const { dir } of newest.slice(KEPT - 1)) remove(dir);
  return isChanged;
}

export interface SkillFolder {
  dir: string;
  /** A file had been changed by hand since Axiboard wrote it. */
  isChanged: boolean;
}

export function materialize(root: string, profile: { id: string; slug: string }, skills: readonly SkillWords[]): SkillFolder {
  if (!/^[\w-]+$/.test(profile.id)) throw new Error('This is not the id of an agent.');
  const home = path.join(root, profile.id);
  if (fs.lstatSync(home, { throwIfNoEntry: false }) && !isFolder(home)) remove(home);
  fs.mkdirSync(home, { recursive: true, mode: 0o700 });
  fs.chmodSync(home, 0o700);
  const files = filesOf(profile.slug, skills);
  const hash = hashOf(files);
  const dir = path.join(home, hash);
  const wasThere = fs.lstatSync(dir, { throwIfNoEntry: false }) !== undefined;
  const isKept = wasThere && isWhole(dir, hash);
  if (!isKept) write(dir, files);
  // Both are done, whatever the first says.
  const isOtherChanged = tidy(home, hash);
  return { dir, isChanged: isOtherChanged || (wasThere && !isKept) };
}

/** The folders of agents that are deleted. */
export function sweepSkillFolders(root: string, profileIds: ReadonlySet<string>): void {
  if (!isFolder(root)) return;
  for (const name of fs.readdirSync(root)) if (!profileIds.has(name)) remove(path.join(root, name));
}
