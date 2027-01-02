// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab and the Git Graph tab: a project folder's status, diffs, staging,
// commit message, discards and ignores, the file editor of a change, a folder's
// repository and web address, the repositories inside a folder, and the graph's
// commits, comparisons, settings, avatars and actions. Every handler delegates
// into projects.js, which re-checks the attached-folder boundary. Moved from
// main.js unchanged; register() is called where main.js registered the
// handlers, and main.js's state is read through `get` when a page asks.

import { isList, textOr } from '../../common/unknown-values';
import { savingChosen } from '../text-line-ends';
import type { BrowserWindow, Shell } from 'electron';
import type * as PathModule from 'path';
import type { IpcMainLike, Method, Wrappers, Dialogs } from './handler-types';

export interface GitDeps {
  projects: Record<
    | 'folderGitStatus'
    | 'projectGitInfo'
    | 'initProjectGit'
    | 'projectGitDiff'
    | 'stageProjectGitFiles'
    | 'projectGitCommitMessage'
    | 'stageProjectGitLines'
    | 'discardProjectGitFiles'
    | 'ignoreProjectGitPaths'
    | 'readProjectGitEditFile'
    | 'saveProjectGitEditFile'
    | 'folderGitInfo'
    | 'projectGitGraph'
    | 'projectGitGraphCommitDetail'
    | 'projectGitGraphCompareDetail'
    | 'projectGitGraphFileAtRevision'
    | 'projectGitGraphFileDiffBetween'
    | 'projectGitGraphRepoConfig'
    | 'setProjectGitGraphRepoConfig'
    | 'trustProjectGitGraphRepoConfig'
    | 'setProjectGitGraphAvatarsSelfHostedGitLabHost'
    | 'exportProjectGitGraphRepoConfig'
    | 'projectGitGraphUserDetails'
    | 'projectGitGraphRemotes'
    | 'projectGitGraphTagDetails'
    | 'projectGitGraphAvatarUrl'
    | 'runProjectGitGraphAction'
    | 'cancelProjectGitGraphAction',
    Method
  >;
  repoWebUrl: { folderWebUrl: Method };
  repoScan: { findRepositories: Method };
  gitGraphService: { getGitGraphGlobalPreferences: Method; setGitGraphGlobalPreferences: Method };
  gitGraphAvatars: { clearCache: Method };
  shell: Pick<Shell, 'trashItem'>;
  dialog: Pick<Dialogs, 'showMessageBox' | 'showSaveDialog'>;
  mainWindow: BrowserWindow | null;
  path: Pick<typeof PathModule, 'extname'>;
}

interface ArchiveOptions {
  /** A text from the dialog; the page is not trusted to send one. */
  suggestedName?: unknown;
  ref?: unknown;
  refType?: unknown;
  remote?: unknown;
}

/** The Git tab: status, diffs, staging, commit message, discards, ignores, the file editor, repositories. */
function registerGitTab(ipcMain: IpcMainLike, { guarded, guardedEvent }: Wrappers, get: () => GitDeps): void {
  ipcMain.handle(
    'get-project-git-status',
    guarded((id: unknown, opts: unknown) => get().projects.folderGitStatus(id, opts || {})),
  );
  ipcMain.handle(
    'get-project-git-info',
    guardedEvent((event: unknown, id: unknown) => get().projects.projectGitInfo(id, { patient: !!event })),
  ); // a phone (no event) drops what takes over 20 s
  // git init in the project folder, with its .gitignore block (the window only, not the phone).
  ipcMain.handle(
    'init-project-folder-git',
    guarded((id: unknown) => get().projects.initProjectGit(id)),
  );
  ipcMain.handle(
    'get-project-git-diff',
    guarded((id: unknown, folderPath: unknown, filePath: unknown, side: unknown) => get().projects.projectGitDiff(id, folderPath, filePath, side)),
  );
  ipcMain.handle(
    'stage-project-git-files',
    guarded((id: unknown, folderPath: unknown, paths: unknown, stage: unknown) => get().projects.stageProjectGitFiles(id, textOr(folderPath), paths ?? null, !!stage)),
  );
  ipcMain.handle(
    'get-project-git-commit-message',
    guarded((id: unknown, folderPath: unknown) => get().projects.projectGitCommitMessage(id, textOr(folderPath))),
  );
  ipcMain.handle(
    'stage-project-git-lines',
    guarded((id: unknown, folderPath: unknown, ...rest: unknown[]) => {
      const [filePath, side, diffId, lines] = rest;
      return get().projects.stageProjectGitLines(id, textOr(folderPath), { filePath, side, diffId: textOr(diffId), lines: isList(lines) ? lines : [] });
    }),
  );
  // Untracked files go to the Trash; the window and the phone ask before calling.
  ipcMain.handle(
    'discard-project-git-files',
    guarded((id: unknown, folderPath: unknown, paths: unknown) => {
      const { projects, shell } = get();
      return projects.discardProjectGitFiles(id, textOr(folderPath), paths ?? null, { trash: (filePath: string) => shell.trashItem(filePath) });
    }),
  );
  ipcMain.handle(
    'ignore-project-git-paths',
    guarded((id: unknown, folderPath: unknown, paths: unknown, ...how: unknown[]) => get().projects.ignoreProjectGitPaths(id, textOr(folderPath), Array.isArray(paths) ? paths : [], { untrack: !!how[0], folders: how[1] })),
  );
}

/** The file editor of a change, a folder's repository and web address, the repositories inside a folder. */
function registerGitFolders(ipcMain: IpcMainLike, { guarded }: Wrappers, get: () => GitDeps): void {
  ipcMain.handle(
    'read-project-git-edit-file',
    guarded((id: unknown, folderPath: unknown, filePath: unknown) => get().projects.readProjectGitEditFile(id, textOr(folderPath), textOr(filePath))),
  );
  ipcMain.handle(
    'save-project-git-edit-file',
    guarded((id: unknown, folderPath: unknown, ...rest: unknown[]) => {
      const [filePath, content, version, eolChosen] = rest;
      return savingChosen(eolChosen, () => get().projects.saveProjectGitEditFile(id, textOr(folderPath), { filePath: textOr(filePath), content, version }));
    }),
  );
  ipcMain.handle(
    'get-folder-git-status',
    guarded((folderPath: unknown) => get().projects.folderGitInfo(textOr(folderPath))),
  );
  ipcMain.handle(
    'get-folder-repo-url',
    guarded((folderPath: unknown) => get().repoWebUrl.folderWebUrl(textOr(folderPath))),
  );
  // The repositories inside the New project dialog's first folder.
  ipcMain.handle(
    'find-folder-repositories',
    guarded((folderPath: unknown) => get().repoScan.findRepositories(textOr(folderPath))),
  );
}

/** The Git Graph tab's commits and comparisons. */
function registerGitGraph(ipcMain: IpcMainLike, { guarded }: Wrappers, get: () => GitDeps): void {
  // --- IPC: Git Graph tab ---
  // Every handler delegates one line into projects.js, same shape as the four
  // git handlers above; projects.js re-checks the attached-folder boundary.
  ipcMain.handle(
    'get-project-git-graph',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectGitGraph(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-git-graph-commit-detail',
    guarded((id: unknown, folderPath: unknown, hash: unknown) => get().projects.projectGitGraphCommitDetail(id, textOr(folderPath), hash)),
  );
  ipcMain.handle(
    'get-git-graph-compare-detail',
    guarded((id: unknown, folderPath: unknown, fromHash: unknown, toHash: unknown) => get().projects.projectGitGraphCompareDetail(id, textOr(folderPath), fromHash, toHash)),
  );
  ipcMain.handle(
    'get-git-graph-file-at-revision',
    guarded((id: unknown, folderPath: unknown, rev: unknown, filePath: unknown) => get().projects.projectGitGraphFileAtRevision(id, textOr(folderPath), rev, filePath)),
  );
  ipcMain.handle(
    'get-git-graph-file-diff-between',
    guarded((id: unknown, folderPath: unknown, ...rest: unknown[]) => {
      const [fromRev, toRevOrNull, filePath] = rest;
      return get().projects.projectGitGraphFileDiffBetween(id, textOr(folderPath), { fromRev, toRevOrNull, filePath });
    }),
  );
}

/** The Git Graph tab's settings, the details it looks up and the avatars. */
function registerGitGraphSettings(ipcMain: IpcMainLike, { guarded }: Wrappers, get: () => GitDeps): void {
  ipcMain.handle(
    'get-git-graph-repo-config',
    guarded((id: unknown, folderPath: unknown) => get().projects.projectGitGraphRepoConfig(id, textOr(folderPath))),
  );
  ipcMain.handle(
    'set-git-graph-repo-config',
    guarded((id: unknown, folderPath: unknown, patch: unknown) => get().projects.setProjectGitGraphRepoConfig(id, textOr(folderPath), patch || {})),
  );
  ipcMain.handle(
    'trust-git-graph-repo-config',
    guarded((id: unknown, folderPath: unknown, trusted: unknown) => get().projects.trustProjectGitGraphRepoConfig(id, textOr(folderPath), !!trusted)),
  );
  ipcMain.handle(
    'export-git-graph-repo-config',
    guarded((id: unknown, folderPath: unknown) => get().projects.exportProjectGitGraphRepoConfig(id, textOr(folderPath))),
  );
  ipcMain.handle(
    'get-git-graph-user-details',
    guarded((id: unknown, folderPath: unknown) => get().projects.projectGitGraphUserDetails(id, textOr(folderPath))),
  );
  ipcMain.handle(
    'get-git-graph-global-preferences',
    guarded(() => get().gitGraphService.getGitGraphGlobalPreferences()),
  );
  ipcMain.handle(
    'set-git-graph-global-preferences',
    guarded((patch: unknown) => get().gitGraphService.setGitGraphGlobalPreferences(patch || {})),
  );
  ipcMain.handle(
    'get-git-graph-remotes',
    guarded((id: unknown, folderPath: unknown) => get().projects.projectGitGraphRemotes(id, textOr(folderPath))),
  );
  ipcMain.handle(
    'get-git-graph-tag-details',
    guarded((id: unknown, folderPath: unknown, tagName: unknown) => get().projects.projectGitGraphTagDetails(id, textOr(folderPath), tagName)),
  );
  ipcMain.handle(
    'get-git-graph-avatar-url',
    guarded((id: unknown, folderPath: unknown, email: unknown) => get().projects.projectGitGraphAvatarUrl(id, textOr(folderPath), email)),
  );
  ipcMain.handle(
    'clear-git-graph-avatar-cache',
    guarded(() => get().gitGraphAvatars.clearCache()),
  );
}

/** What the Git Graph tab changes: the confirmed GitLab host and the actions. */
function registerGitGraphActions(ipcMain: IpcMainLike, { guarded }: Wrappers, get: () => GitDeps): void {
  // avatarsSelfHostedGitLabHost sends this repo's commit-author email
  // addresses to whatever host it names, so — unlike every other repo setting,
  // which round-trips through the generic set-git-graph-repo-config channel —
  // it is only ever written after a real dialog, shown by this process and
  // naming the exact host, that the renderer cannot fake or skip.
  ipcMain.handle(
    'confirm-git-graph-avatars-gitlab-host',
    guarded(async (id: unknown, folderPath: unknown, host: unknown) => {
      const { dialog, mainWindow, projects } = get();
      if (host !== null && typeof host === 'string' && host.trim()) {
        const choice = await dialog.showMessageBox(mainWindow, {
          type: 'question',
          buttons: ['Cancel', 'Confirm'],
          defaultId: 0,
          cancelId: 0,
          title: 'Confirm Self-Hosted GitLab Host',
          message: `Send this repository's commit author email addresses to "${host}" for avatar lookup?`,
          detail: 'Only confirm this for a self-hosted GitLab instance you trust — every avatar lookup for this repository will contact this host from now on.',
        });
        if (choice.response !== 1) return { cancelled: true };
      }
      return projects.setProjectGitGraphAvatarsSelfHostedGitLabHost(id, textOr(folderPath), host || null);
    }),
  );
  // The single generic whitelisted-action dispatcher — actionId is
  // looked up in git-actions.js's ACTIONS table, never a dynamic property/
  // function-name lookup off the renderer's string.
  ipcMain.handle(
    'run-git-graph-action',
    guarded((id: unknown, folderPath: unknown, actionId: unknown, params: unknown) => get().projects.runProjectGitGraphAction(id, textOr(folderPath), textOr(actionId), params || {})),
  );
  ipcMain.handle(
    'cancel-git-graph-action',
    guarded((id: unknown, folderPath: unknown, actionId: unknown) => get().projects.cancelProjectGitGraphAction(id, textOr(folderPath), textOr(actionId))),
  );
}

/** Create Archive, into the file the system's own Save dialog gives. */
function registerGitGraphArchive(ipcMain: IpcMainLike, { guarded }: Wrappers, get: () => GitDeps): void {
  // Create Archive's destination is never taken from the renderer: this shows
  // the real native Save dialog itself and only ever hands createArchive the
  // path *it* returned, the same way any other "Save As" in the app works —
  // the renderer only supplies the ref being archived and a suggested filename.
  ipcMain.handle(
    'save-git-graph-archive',
    guarded(async (id: unknown, folderPath: unknown, opts: ArchiveOptions = {}) => {
      const { dialog, mainWindow, path, projects } = get();
      const suggestedName = textOr(opts.suggestedName, 'archive').replace(/[\\/]/g, '-');
      const result = await dialog.showSaveDialog(mainWindow, {
        title: 'Create Archive',
        defaultPath: `${suggestedName}.zip`,
        filters: [
          { name: 'Zip Archive', extensions: ['zip'] },
          { name: 'Tar Archive', extensions: ['tar'] },
        ],
      });
      if (result.canceled || !result.filePath) return { cancelled: true };
      const format = path.extname(result.filePath).toLowerCase() === '.tar' ? 'tar' : 'zip';
      return projects.runProjectGitGraphAction(id, textOr(folderPath), 'createArchive', {
        ref: opts.ref,
        refType: opts.refType,
        remote: opts.remote,
        format,
        absPath: result.filePath,
      });
    }),
  );
}

export function register(ipcMain: IpcMainLike, wrappers: Wrappers, get: () => GitDeps): void {
  registerGitTab(ipcMain, wrappers, get);
  registerGitFolders(ipcMain, wrappers, get);
  registerGitGraph(ipcMain, wrappers, get);
  registerGitGraphSettings(ipcMain, wrappers, get);
  registerGitGraphActions(ipcMain, wrappers, get);
  registerGitGraphArchive(ipcMain, wrappers, get);
}
