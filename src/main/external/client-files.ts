// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files an app outside Axiboard may send to the user's devices: those in
// the projects it sees, by where they really are. A link that leads out of
// them, and a file of another project kept inside one, are not theirs. The app
// hears the same of a file it may not send and of one that is not there.

import fs from 'node:fs';
import path from 'node:path';
import { isInside } from '../real-path';
import { refuse } from '../session-control-messages';
import type { Project, ProjectFolder } from '../session-control-types';

interface Projects {
  listProjects(): Project[];
  listProjectFolders(projectId: string): ProjectFolder[];
}

interface Holder {
  folder: string;
  isSeen: boolean;
}

/** As the disk writes it, the case of its letters too, for a file and for the folders it is compared with; null when it is not there. */
const realOf = (place: string): Promise<string | null> => fs.promises.realpath(place).catch(() => null);

/** The folders of every project that are there, and whether the app sees the project. */
async function holdersOf(all: Projects, seen: Set<string>): Promise<Holder[]> {
  const folders = all.listProjects().flatMap(({ id, root }) => [root, ...all.listProjectFolders(id).map((own) => own.path)].map((own) => ({ own, isSeen: seen.has(id) })));
  const real = await Promise.all(folders.map(async ({ own, isSeen }) => ({ folder: await realOf(own), isSeen })));
  return real.flatMap(({ folder, isSeen }) => (folder === null ? [] : [{ folder, isSeen }]));
}

/** Of the projects that hold a file, also one inside another, the nearest says whose it is. */
function isSeenIn(holders: Holder[], file: string): boolean {
  const holding = holders.filter(({ folder }) => isInside(file, folder));
  const nearest = Math.max(...holding.map(({ folder }) => folder.length));
  return holding.some(({ folder, isSeen }) => isSeen && folder.length === nearest);
}

/** Where the files are; the call ends at the first that is not in the projects of `own`, those of `all` that the app sees. */
export async function filesToSend(all: Projects, own: Pick<Projects, 'listProjects'>, files: string[]): Promise<string[]> {
  if (!files.length) return [];
  const holders = await holdersOf(all, new Set(own.listProjects().map(({ id }) => id)));
  return Promise.all(
    files.map(async (file) => {
      const real = path.isAbsolute(file) ? await realOf(file) : null;
      return real !== null && isSeenIn(holders, real) ? real : refuse(`There is no file ${JSON.stringify(file)} in the projects you may see. Give its absolute path: list_projects has the folders.`);
    }),
  );
}
