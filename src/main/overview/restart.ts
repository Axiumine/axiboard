// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The running sessions that started before a local.sh their shell loaded was changed: they keep the environment of before
// until they are restarted. Told from the times alone, of the file and of the process, so it holds whoever changed the
// file, and after the app was closed and opened again while herdr-core kept the sessions running. A local.sh can hold
// secrets: it is never opened, not even to count its lines.
//
// Which files a session loads is the rule of projects.ts (envFilesFor), with the files as they are now: one made after the
// session started counts too, as a restart would load it.
import fs from 'node:fs';
import path from 'node:path';
import { ENV_FILE_NAME } from '../../../shared/src/env-files-model';
import type { RestartSource, StaleSession, UnreadFolder } from '../../../shared/src/overview/sources-files';
import { codeOf } from '../../common/unknown-values';
import { mapLimit } from '../disk-usage';
import { checkoutOf } from '../other-checkouts';
import { isInside, realpathAsync } from '../real-path';
import { look, realPlaceOf } from './folder-look';
import type { OpenTerminal } from './project-sessions';
import { SourceError } from './reading';

/** Folders looked at together: one on a disk that does not answer does not hold the others back. */
export const FOLDERS_AT_ONCE = 8;

/** A folder of the project as the database has it. */
export interface ProjectFolder {
  path: string;
  mode: string;
  branch: string | null;
}

/** A folder of the project whose local.sh a session may load. */
interface Place {
  folder: string;
  /** Where it really is. */
  real: string;
  isWorktree: boolean;
  /** When its local.sh changed last; null when it has none. */
  changedAt: number | null;
  /** Why it could not be looked at. */
  unread: string | null;
}

/** A session that runs, with what is told of it; `cwd` is where it works, as the app has it. */
type Running = Omit<StaleSession, 'folder'> & { cwd: string; isOpenCode: boolean };

export interface RestartQuestion {
  root: string;
  folders: readonly ProjectFolder[];
  open: readonly OpenTerminal[];
  titleOf: (sessionId: string) => string;
}

/** When a file changed last, by its times alone; null for one that is not there. */
export async function changedAtOf(file: string): Promise<number | null> {
  try {
    const stat = await fs.promises.stat(file);
    return stat.isFile() ? stat.mtimeMs : null;
  } catch (error) {
    if (['ENOENT', 'ENOTDIR'].includes(codeOf(error) ?? '')) return null;
    throw new SourceError(`${path.basename(file)} of the folder ${path.basename(path.dirname(file))} cannot be looked at.`);
  }
}

async function placeAt({ path: folder, mode }: Pick<ProjectFolder, 'path' | 'mode'>): Promise<Place> {
  const looked = await look(folder, async () => ({ real: await realpathAsync(folder), changedAt: await changedAtOf(path.join(folder, ENV_FILE_NAME)) }));
  const known = { folder, isWorktree: mode === 'worktree' };
  return 'found' in looked ? { ...known, ...looked.found, unread: null } : { ...known, real: path.resolve(folder), changedAt: null, unread: looked.unread };
}

/** The attached folder that a worktree made outside all of them belongs to: a checkout of the same repository, the first that is not a worktree. */
function ownerOf(cwd: string, attached: readonly Place[]): Place[] {
  const common = checkoutOf(cwd)?.common;
  if (common === undefined) return [];
  const same = attached.filter(({ real, unread }) => unread === null && checkoutOf(real)?.common === common);
  return [...same.filter(({ isWorktree }) => !isWorktree), ...same].slice(0, 1);
}

/** Where a session works. `isAway`: its disk did not say where that really is, and is not asked for more. */
interface Cwd {
  real: string;
  isAway: boolean;
}

/** Finds where a session works, each folder once. What is inside a folder that cannot be looked at is taken as it is written. */
function cwdFinder(places: readonly Place[]): (cwd: string) => Promise<Cwd> {
  const closed = places.filter(({ unread }) => unread !== null);
  const known = new Map<string, Promise<Cwd>>();
  async function find(cwd: string): Promise<Cwd> {
    const written = path.resolve(cwd);
    const real = closed.some((place) => isInside(written, place.real)) ? null : await realPlaceOf(cwd);
    return { real: real ?? written, isAway: real === null };
  }
  return (cwd) => {
    const found = known.get(cwd) ?? find(cwd);
    known.set(cwd, found);
    return found;
  };
}

/** The attached folders whose local.sh is loaded in `cwd`, besides the project's own; the innermost is the last. */
function placesAround({ real: cwd, isAway }: Cwd, own: Place, attached: readonly Place[]): Place[] {
  const around = attached.filter(({ real }) => isInside(cwd, real)).sort((a, b) => a.real.length - b.real.length);
  return around.length || isAway || isInside(cwd, own.real) ? around : ownerOf(cwd, attached);
}

/** Agents only: a plain terminal would lose its shell. One that waits for others with a call still open would lose the call: it counts as busy. */
function runningIn({ open, root, titleOf }: RestartQuestion): Running[] {
  return open.flatMap(({ id, session: { exited, isPlainTerminal, projectPath, runtime, _openedAt: startedAt, _cliBusy, _subagentsBusy, _awaiting } }) => {
    if (exited || isPlainTerminal || !startedAt) return [];
    return [{ sessionId: id, title: titleOf(id), startedAt, busy: !!_cliBusy || !!_subagentsBusy || !!_awaiting, cwd: projectPath || root, isOpenCode: runtime === 'opencode' }];
  });
}

/** Where a session works, and the folders whose local.sh its shell loaded. */
function loadedBy(cwd: Cwd, own: Place, attached: readonly Place[]): { folder: string; loaded: Place[] } {
  const around = placesAround(cwd, own, attached);
  const outside = isInside(cwd.real, own.real) ? own.folder : cwd.real;
  return { folder: path.basename(around.at(-1)?.folder ?? outside), loaded: [own, ...around] };
}

const hasChangedSince = (loaded: readonly Place[], startedAt: number): boolean => loaded.some(({ changedAt }) => changedAt !== null && changedAt > startedAt);

export async function readRestart(question: RestartQuestion): Promise<RestartSource> {
  const running = runningIn(question).sort((a, b) => a.startedAt - b.startedAt);
  if (!running.length) return { sessions: [], openCode: 0, unread: [] };
  const [own, attached] = await Promise.all([placeAt({ path: question.root, mode: 'own' }), mapLimit(question.folders, FOLDERS_AT_ONCE, placeAt)]);
  const findCwd = cwdFinder([own, ...attached]);
  const placed = await mapLimit(running, FOLDERS_AT_ONCE, async ({ cwd, ...session }) => ({ ...session, at: await findCwd(cwd) }));
  const sessions: StaleSession[] = [];
  const unread = new Map<string, UnreadFolder>();
  let openCode = 0;
  for (const { at, isOpenCode, ...session } of placed) {
    const { folder, loaded } = loadedBy(at, own, attached);
    const isStale = hasChangedSince(loaded, session.startedAt);
    if (isOpenCode) openCode += Number(isStale);
    else if (isStale) sessions.push({ ...session, folder });
    // What a folder that cannot be looked at has only matters to those that load it.
    else for (const place of loaded) if (place.unread !== null) unread.set(place.folder, { folder: place.folder, message: place.unread });
  }
  return { sessions, openCode, unread: [...unread.values()] };
}
