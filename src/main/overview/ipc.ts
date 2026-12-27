// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a project's Overview asks of the main process (src/common/ipc/overview-api.d.ts). Every argument comes from a
// page or a phone and is checked here; a wrong one is answered with `{ error }`, or for a source with its
// error state (hub.ts).
import type { SourceAnswer } from '../../../shared/src/overview/sources';
import type { ChooseRemoteAnswer, ChosenRemote, ResetOverviewLayoutAnswer, SaveOverviewLayoutAnswer, SeeProjectAnswer } from '../../../shared/src/remote/dto-overview';
import { fieldsOf, isWhole } from '../../common/unknown-values';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import { withoutWords } from './agent-words';
import type { SourceHub } from './hub';
import type { OverviewLayouts } from './layouts';
import type { ChosenRemotes } from './remotes';
import type { Visits } from './visits';

export interface OverviewIpcDeps {
  layouts: Pick<OverviewLayouts, 'get' | 'save' | 'reset'>;
  isProject: (projectId: string) => boolean;
  /** Tells every window and phone that a project's layout changed, or with null the common one. */
  layoutChanged: (projectId: string | null) => void;
  hub: Pick<SourceHub, 'read'>;
  visits: Pick<Visits, 'see'>;
  remotes: Pick<ChosenRemotes, 'choose' | 'list'>;
  /** Whether a folder is one of those the project has in its Git tab, by the path the tab has it with. */
  isGitFolder: (projectId: string, path: string) => boolean;
  /** Tells every window, every phone and the hub of the sources. */
  remoteChosen: (choice: ChosenRemote) => void;
  /** Whether the agents' words may be shown on this computer. */
  mayQuote: () => boolean;
}

/** A source's name is checked by its length alone: the hub answers one it does not know. */
export const MAX_SOURCE_NAME = 40;

const NO_PROJECT = { error: 'There is no such project.' };
const NO_SOURCE: SourceAnswer<unknown> = { state: 'error', message: 'There is no such source.' };
const NO_REVISION = { error: 'A layout is saved from the revision it was read with.' };
const NO_VIEW = { error: 'Say whether the project is in view.' };
const NO_REMOTE = { error: 'Not a remote of a repository of the project.' };

const isText = (value: unknown, max: number): value is string => typeof value === 'string' && value !== '' && value.length <= max;

/** A choice as it was sent; null when it is none. A name that starts with a dash would read as an option of git. */
function choiceIn(value: unknown): ChosenRemote | null {
  const { projectId, service, path, remote } = fieldsOf(value);
  if (!isText(projectId, 200) || !isText(path, 4096) || !isText(remote, 200) || remote.startsWith('-')) return null;
  return service === 'github' || service === 'gitlab' ? { projectId, service, path, remote } : null;
}

export function registerOverview(ipcMain: Pick<IpcMainLike, 'handle'>, { guarded, guardedEvent }: Wrappers, { layouts, isProject, layoutChanged, hub, visits, remotes, isGitFolder, remoteChosen, mayQuote }: OverviewIpcDeps): void {
  const isKnown = (projectId: unknown): projectId is string => typeof projectId === 'string' && isProject(projectId);

  ipcMain.handle(
    'get-overview-layout',
    guarded((projectId: unknown) => (isKnown(projectId) ? layouts.get(projectId) : NO_PROJECT)),
  );
  ipcMain.handle(
    'save-overview-layout',
    guarded((projectId: unknown, layout: unknown, revision: unknown): SaveOverviewLayoutAnswer => {
      if (projectId !== null && !isKnown(projectId)) return NO_PROJECT;
      if (!isWhole(revision)) return NO_REVISION;
      const answer = layouts.save(projectId, layout, revision);
      if ('ok' in answer) layoutChanged(projectId);
      return answer;
    }),
  );
  ipcMain.handle(
    'reset-overview-layout',
    guarded((projectId: unknown): ResetOverviewLayoutAnswer => {
      if (!isKnown(projectId)) return NO_PROJECT;
      layouts.reset(projectId);
      layoutChanged(projectId);
      return { ok: true };
    }),
  );
  ipcMain.handle(
    'read-overview-source',
    guardedEvent(async (event: unknown, projectId: unknown, source: unknown, opts: unknown): Promise<unknown> => {
      if (typeof projectId !== 'string' || typeof source !== 'string' || source.length > MAX_SOURCE_NAME) return NO_SOURCE;
      const answer = await hub.read(projectId, source, { force: fieldsOf(opts)['force'] === true });
      // The phones (no event) have a switch of their own, which remote-overview.ts follows.
      return event && !mayQuote() ? withoutWords('computer', source, answer) : answer;
    }),
  );
  ipcMain.handle(
    'see-project',
    guarded((projectId: unknown, inView: unknown): SeeProjectAnswer => {
      if (!isKnown(projectId)) return NO_PROJECT;
      return typeof inView === 'boolean' ? visits.see(projectId, inView) : NO_VIEW;
    }),
  );
  registerRemotes(ipcMain, guarded, { remotes, isProject, isGitFolder, remoteChosen });
}

/** The remote the user chose for a repository of a project: read, and set. */
function registerRemotes(ipcMain: Pick<IpcMainLike, 'handle'>, guarded: Wrappers['guarded'], { remotes, isProject, isGitFolder, remoteChosen }: Pick<OverviewIpcDeps, 'remotes' | 'isProject' | 'isGitFolder' | 'remoteChosen'>): void {
  ipcMain.handle(
    'get-chosen-remotes',
    guarded(() => remotes.list()),
  );
  ipcMain.handle(
    'set-chosen-remote',
    guarded((value: unknown, isOld: unknown): ChooseRemoteAnswer => {
      const choice = choiceIn(value);
      if (!choice) return NO_REMOTE;
      if (!isProject(choice.projectId)) return NO_PROJECT;
      // An old choice may be of a folder that is no longer attached: there is nothing to keep, and its window must not hand it over for ever.
      if (!isGitFolder(choice.projectId, choice.path)) return isOld === true ? { ok: true } : NO_REMOTE;
      if (remotes.choose(choice, { isOld: isOld === true })) remoteChosen(choice);
      return { ok: true };
    }),
  );
}
