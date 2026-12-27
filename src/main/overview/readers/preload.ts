// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// local.sh, which the shell of a session loads before it starts: which folders of the project have one, and the sessions
// that run with what it was before. It can hold secrets: only its times are looked at, and whether git would commit it.
import path from 'node:path';
import { ENV_FILE_NAME } from '../../../../shared/src/env-files-model';
import type { EnvFolder, EnvSource, RestartSource } from '../../../../shared/src/overview/sources-files';
import { mapLimit } from '../../disk-usage';
import { isIgnored } from '../../local-ignore';
import { realpathAsync } from '../../real-path';
import { look } from '../folder-look';
import type { ProjectSessions } from '../project-sessions';
import { SourceError, type SourceReader } from '../reading';
import { changedAtOf, FOLDERS_AT_ONCE, readRestart, type ProjectFolder } from '../restart';

/** A folder, and where it really is. */
interface Placed {
  real: string;
  folder: EnvFolder;
}

/** Each folder once, wherever it is attached from: the project's own is the first. */
function eachOnce(all: readonly Placed[]): EnvFolder[] {
  const byPlace = new Map<string, EnvFolder>();
  for (const { real, folder } of all) if (!byPlace.has(real)) byPlace.set(real, folder);
  return [...byPlace.values()];
}

async function envFolder(folder: string, isOwn: boolean): Promise<Placed> {
  const looked = await look(folder, async () => {
    const real = await realpathAsync(folder);
    const hasFile = (await changedAtOf(path.join(folder, ENV_FILE_NAME))) !== null;
    // Git is asked only about a file that is there.
    return { real, about: { hasFile, isIgnored: hasFile ? await isIgnored(folder, ENV_FILE_NAME) : null } };
  });
  if ('found' in looked) return { real: looked.found.real, folder: { path: folder, isOwn, ...looked.found.about } };
  return { real: path.resolve(folder), folder: { path: folder, isOwn, hasFile: false, isIgnored: null, unread: looked.unread } };
}

export const envReader: SourceReader<EnvSource, 'now'> = {
  kind: 'now',
  events: [],
  async read({ root, folders }) {
    const found = eachOnce(await mapLimit([...new Set([root, ...folders])], FOLDERS_AT_ONCE, (folder, index) => envFolder(folder, index === 0)));
    const failures = found.flatMap(({ unread }) => unread ?? []);
    if (failures.length === found.length) throw new SourceError(failures.join('\n'));
    return { value: { folders: found } };
  },
};

export interface RestartDeps {
  sessions: Pick<ProjectSessions, 'openIn' | 'titleOf'>;
  foldersOf: (projectId: string) => readonly ProjectFolder[];
}

export function restartReader({ sessions, foldersOf }: RestartDeps): SourceReader<RestartSource, 'now'> {
  return {
    kind: 'now',
    // The states of the sessions say when one works; no event says that a local.sh changed.
    events: ['session-detected', 'session-forked', 'process-exited', 'cli-busy-state'],
    read: async ({ id, root }) => ({
      value: await readRestart({ root, folders: foldersOf(id), open: sessions.openIn(id), titleOf: sessions.titleOf }),
    }),
  };
}
