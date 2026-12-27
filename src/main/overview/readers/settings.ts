// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Settings of the project show: its language servers, its attached folders, what changed in the agents' setup
// since it was reviewed, and the room it takes in the database. What is known of each is asked to the handlers that the
// Settings ask.
import path from 'node:path';
import type { AttachedFolder, FoldersSource, LspSource, SetupSource, SpaceSource } from '../../../../shared/src/overview/sources-files';
import { mapLimit } from '../../disk-usage';
import { SETUP_REVIEWED } from '../../ipc/agent-setup';
import type { ServerSummary } from '../../lsp/project-servers';
import type { MeasuredProject } from '../../maintenance/project-bytes';
import { look, whyClosed } from '../folder-look';
import { listFrom, type SourceReader } from '../reading';
import { FOLDERS_AT_ONCE, type ProjectFolder } from '../restart';

const SETTINGS_CHANGED = 'global-settings-changed';

const stateOf = ({ installed, enabled }: ServerSummary): 'on' | 'off' | 'missing' => {
  if (!enabled) return 'off';
  return installed ? 'on' : 'missing';
};

export const lspReader: SourceReader<LspSource, 'now'> = {
  kind: 'now',
  events: [SETTINGS_CHANGED, 'projects-changed'],
  async read({ id }, { ask }) {
    if (!(await ask<boolean>('get-language-servers'))) return { off: 'The language servers are turned off in Settings › Editor.' };
    const servers = await listFrom<ServerSummary>(ask, ['lsp-project-servers', id], 'the language servers');
    // The others are of languages the project does not have.
    const own = servers.filter(({ found, enabled }) => found || enabled);
    return { value: { servers: own.map((server) => ({ id: server.id, label: server.label, state: stateOf(server) })) } };
  },
};

async function attachedFolder({ path: folder, mode, branch }: ProjectFolder): Promise<AttachedFolder> {
  const looked = await look(folder, () => Promise.resolve(null));
  const attached = { path: folder, name: path.basename(folder), isWorktree: mode === 'worktree', branch };
  if ('found' in looked) return attached;
  return { ...attached, trouble: { isGone: (await whyClosed(folder)) === null, message: looked.unread } };
}

export function foldersReader(foldersOf: (projectId: string) => readonly ProjectFolder[]): SourceReader<FoldersSource, 'now'> {
  return {
    kind: 'now',
    events: ['projects-changed'],
    read: async ({ id }) => ({ value: { folders: await mapLimit(foldersOf(id), FOLDERS_AT_ONCE, attachedFolder) } }),
  };
}

export function setupReader(isOn: () => boolean): SourceReader<SetupSource, 'now'> {
  return {
    kind: 'now',
    // The first ones are what the check itself follows (agent-setup/service.ts).
    events: ['cli-busy-state', 'process-exited', 'session-detected', SETTINGS_CHANGED, SETUP_REVIEWED],
    async read({ id, name, root }, { ask }) {
      if (!isOn()) return { off: 'The check of the agent setup is turned off in Settings › Features.' };
      const folders = await listFrom<{ folder: string; files: number }>(ask, ['count-agent-setup-changes', id], 'the agent setup');
      return { value: { folders: folders.map(({ folder, files }) => ({ path: folder, name: folder === root ? name : path.basename(folder), files })) } };
    },
  };
}

/** How old is what the project could do without. */
const OLD_DAYS = 90;
/** It takes the database a while to measure, and it grows slowly. */
const SPACE_MS = 10 * 60_000;

/** The first moment, where the computer is, of the day `days` before now. */
function startOfDay(now: number, days: number): string {
  const day = new Date(now);
  day.setHours(0, 0, 0, 0);
  day.setDate(day.getDate() - days);
  return day.toISOString();
}

export const spaceReader: SourceReader<SpaceSource, 'heavy'> = {
  kind: 'heavy',
  // The indexing worker measures, after what it has to do first: a turn taken meanwhile would be kept from the others.
  isElsewhere: true,
  maxAge: SPACE_MS,
  events: ['database-changed'],
  async read({ id }, { ask, now }) {
    const { bytes, actions, sessions } = await ask<MeasuredProject>('measure-project-data', id, startOfDay(now(), OLD_DAYS));
    return { value: { bytes, actions, sessions, days: OLD_DAYS } };
  },
};
