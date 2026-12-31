// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git tab's Pull Requests and Actions views, through the GitHub CLI
// (pull-requests.js, actions.js): lists, details, logs, edits, and the
// downloads, whose destination comes only from the system's own dialog shown
// here. Every handler delegates into projects.js, which re-checks the
// attached-folder boundary. Moved from main.js unchanged; register() is called
// where main.js registered the handlers, and main.js's state is read through
// `get` when a page asks.

import type { BrowserWindow, SaveDialogOptions, Shell, WebContents } from 'electron';
import { pendingJobs } from '../actions-pending';
// What of the Issues view a paired phone may use: its module registers the phone's whitelist when it loads (main.ts is
// over its line cap, so it is loaded here, as the GitLab one is in gitlab.ts).
import '../remote-issues';
import { githubStar } from '../github-star';
import { resolveConflicts } from '../pull-conflict-resolve';
import { conflicts } from '../pull-request-conflicts';
import { overlapping } from '../pull-request-overlap';
import { register as registerGitlab } from './gitlab';
import { folderChecker } from './gitlab-common';
import * as issueDetail from '../issue-detail';
import * as issueEdits from '../issue-edits';
import * as issues from '../issues';
import { projectForges } from '../repo-forges';
import type { IpcMainLike, Method, Wrappers, Dialogs } from './handler-types';
import { fieldsIn, present, textOr } from '../../common/unknown-values';
import { maybe } from '../../common/maybe';

interface IpcEvent {
  sender: WebContents;
}

/** What projects.ts answers of a download: saved (`ok`, at `path`), or why not. */
interface Saved {
  ok?: boolean;
  path?: string;
  error?: unknown;
}

export interface GithubDeps {
  projects: Record<
    | 'editProjectActions'
    | 'editProjectPullRequest'
    | 'projectActionsCaches'
    | 'projectActionsDeployments'
    | 'projectActionsDispatchForm'
    | 'projectActionsJob'
    | 'projectActionsJobLog'
    | 'projectActionsRefs'
    | 'projectActionsRun'
    | 'projectActionsRunners'
    | 'projectActionsRuns'
    | 'projectActionsStepLog'
    | 'projectActionsWorkflowFile'
    | 'projectActionsWorkflows'
    | 'projectPullRequestBranches'
    | 'projectPullRequestCandidates'
    | 'projectPullRequestChecks'
    | 'projectPullRequestCommitFiles'
    | 'projectPullRequestCommits'
    | 'projectPullRequestConversation'
    | 'projectPullRequestFileDiff'
    | 'projectPullRequestFiles'
    | 'projectPullRequestJobLog'
    | 'projectPullRequestTexts'
    | 'projectPullRequestViewed'
    | 'projectPullRequests'
    | 'projectPullRequestsPage'
    | 'renderProjectPullRequestMarkdown'
    | 'runProjectPullRequestAction',
    Method
  > & {
    requireGitFolder(id: unknown, folderPath: string): { path: string };
    projectGitFolders(id: unknown): { path: string }[];
    downloadProjectActionsArtifact(id: unknown, folderPath: string, opts: object): Promise<Saved | null | undefined>;
    saveProjectActionsLog(id: unknown, folderPath: string, opts: object): Promise<Saved | null | undefined>;
  };
  dialog: Pick<Dialogs, 'showOpenDialog' | 'showSaveDialog'>;
  BrowserWindow: Pick<typeof BrowserWindow, 'fromWebContents'>;
  mainWindow: BrowserWindow | null;
  shell: Pick<Shell, 'showItemInFolder'>;
  /** The switch of the overlapping pull requests, and where its failures are written. */
  getSetting: (key: 'global') => { overlappingPulls?: boolean } | null | undefined;
  log: { warn: (...args: unknown[]) => void };
}

interface ArtifactOptions {
  name?: unknown;
  remote?: unknown;
  runId?: unknown;
}

interface LogOptions {
  jobId?: unknown;
  suggestedName?: unknown;
  remote?: unknown;
  runId?: unknown;
  attempt?: unknown;
}

export function register(ipcMain: IpcMainLike, { guarded, guardedEvent }: Wrappers, get: () => GithubDeps): void {
  // Whether the account in use has starred Axiboard's own repository (github-star.ts).
  ipcMain.handle('get-github-star', () => githubStar());
  // Which services each repository of the project is on: the Git tab shows the views it has (repo-forges.ts).
  ipcMain.handle(
    'get-project-forges',
    guarded((id: unknown, opts: unknown) => {
      const fresh = fieldsIn(opts).fresh === true;
      return projectForges(
        get()
          .projects.projectGitFolders(id)
          .map((folder) => folder.path),
        { fresh },
      );
    }),
  );
  registerPullRequestList(ipcMain, guarded, get);
  registerPullRequestDetails(ipcMain, guarded, get);
  registerOverlap(ipcMain, guarded, get);
  // Every other change to a pull request (pull-request-edits.js).
  ipcMain.handle(
    'edit-pull-request',
    guarded((id: unknown, folderPath: unknown, params: unknown) => get().projects.editProjectPullRequest(id, textOr(folderPath), params || {})),
  );
  registerIssues(ipcMain, guarded, get);
  registerActionsViews(ipcMain, guarded, get);
  registerActionsManagement(ipcMain, guarded, get);
  registerDownloads(ipcMain, guardedEvent, get);
  // GitLab's channels (gitlab.ts) go with these: the same folder check, the same wrappers.
  registerGitlab(ipcMain, { guarded, guardedEvent }, get);
}

/** The pull requests of a repository: the list, a pull request's files and what is run on it. */
function registerPullRequestList(ipcMain: IpcMainLike, guarded: Wrappers['guarded'], get: () => GithubDeps): void {
  ipcMain.handle(
    'get-pull-requests',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequests(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-pull-requests-page',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestsPage(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-pull-request-files',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestFiles(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-pull-request-file-diff',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestFileDiff(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'run-pull-request-action',
    guarded((id: unknown, folderPath: unknown, params: unknown) => get().projects.runProjectPullRequestAction(id, textOr(folderPath), params || {})),
  );
}

/** What an open pull request shows, and what its editors and the list's search need. */
function registerPullRequestDetails(ipcMain: IpcMainLike, guarded: Wrappers['guarded'], get: () => GithubDeps): void {
  // What an open pull request shows: its conversation, commits, checks and viewed files, and what its editors need.
  ipcMain.handle(
    'get-pull-request-conversation',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestConversation(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-pull-request-commits',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestCommits(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-pull-request-commit-files',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestCommitFiles(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-pull-request-checks',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestChecks(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-pull-request-job-log',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestJobLog(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-pull-request-viewed',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestViewed(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-pull-request-branches',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestBranches(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-pull-request-candidates',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestCandidates(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'render-pull-request-markdown',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.renderProjectPullRequestMarkdown(id, textOr(folderPath), opts || {})),
  );
  // What the list's search looks through (pull-request-search.js).
  ipcMain.handle(
    'get-pull-request-texts',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectPullRequestTexts(id, textOr(folderPath), opts || {})),
  );
}

/** The Actions view: workflows, runs, jobs, logs, and what a workflow is run with. */
function registerActionsViews(ipcMain: IpcMainLike, guarded: Wrappers['guarded'], get: () => GithubDeps): void {
  // --- IPC: Actions tab (actions.js, through the GitHub CLI) ---
  ipcMain.handle(
    'get-actions-pending',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => pendingJobs(folderChecker(get)(id, folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-actions-workflows',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsWorkflows(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-actions-runs',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsRuns(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-actions-run',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsRun(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-actions-job',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsJob(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-actions-step-log',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsStepLog(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-actions-job-log',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsJobLog(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-actions-workflow-file',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsWorkflowFile(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-actions-dispatch-form',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsDispatchForm(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-actions-refs',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsRefs(id, textOr(folderPath), opts || {})),
  );
}

/** The Actions view's caches, runners and deployments, and its changes. */
function registerActionsManagement(ipcMain: IpcMainLike, guarded: Wrappers['guarded'], get: () => GithubDeps): void {
  // Management: caches, the repository's self-hosted runners, deployments.
  ipcMain.handle(
    'get-actions-caches',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsCaches(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-actions-runners',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsRunners(id, textOr(folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-actions-deployments',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => get().projects.projectActionsDeployments(id, textOr(folderPath), opts || {})),
  );
  // Every change to GitHub Actions (actions-edits.js).
  ipcMain.handle(
    'edit-actions',
    guarded((id: unknown, folderPath: unknown, params: unknown) => get().projects.editProjectActions(id, textOr(folderPath), params || {})),
  );
}

/**
 * The other open pull requests (or merge requests) that change the same files (pull-request-overlap.ts), and the
 * conflicts of one with its target branch (pull-request-conflicts.ts) and their resolution (pull-conflict-resolve.ts).
 */
function registerOverlap(ipcMain: IpcMainLike, guarded: Wrappers['guarded'], get: () => GithubDeps): void {
  const folderOf = folderChecker(get);
  ipcMain.handle(
    'get-overlapping-pulls',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => overlapping(folderOf(id, folderPath), opts, get())),
  );
  ipcMain.handle(
    'get-pull-conflicts',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => conflicts(folderOf(id, folderPath), opts)),
  );
  ipcMain.handle(
    'resolve-pull-conflicts',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => resolveConflicts(folderOf(id, folderPath), opts)),
  );
}

/** The Issues view (issues.ts, issue-detail.ts, issue-edits.ts), after the same attached-folder check. */
function registerIssues(ipcMain: IpcMainLike, guarded: Wrappers['guarded'], get: () => GithubDeps): void {
  const folderOf = folderChecker(get);
  ipcMain.handle(
    'get-issues',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => issues.list(folderOf(id, folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-issue',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => issueDetail.detail(folderOf(id, folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-issue-candidates',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => issueDetail.candidates(folderOf(id, folderPath), opts || {})),
  );
  ipcMain.handle(
    'get-issue-templates',
    guarded((id: unknown, folderPath: unknown, opts: unknown) => issueDetail.templates(folderOf(id, folderPath), opts || {})),
  );
  ipcMain.handle(
    'edit-issue',
    guarded((id: unknown, folderPath: unknown, params: unknown) => issueEdits.edit(folderOf(id, folderPath), params || {})),
  );
}

/** What the Save dialog asks for a log: a job's is a text, the whole run's an archive of them. */
function logDialog(opts: LogOptions, job: boolean): SaveDialogOptions {
  const suggested = textOr(opts.suggestedName, job ? 'job-log' : 'logs').replace(/[\\/:*?"<>|]/g, '-');
  if (job) return { title: 'Download log', defaultPath: `${suggested}.txt`, filters: [{ name: 'Text', extensions: ['txt', 'log'] }] };
  return { title: 'Download log archive', defaultPath: `${suggested}.zip`, filters: [{ name: 'Zip Archive', extensions: ['zip'] }] };
}

/** Which log projects.ts is to save: a job's, or the whole run's. */
const logWanted = (opts: LogOptions, job: boolean) => ({
  remote: opts.remote,
  jobId: job ? opts.jobId : null,
  runId: job ? null : opts.runId,
  attempt: opts.attempt ?? null,
});

/**
 * The downloads: like Create Archive, the destination comes only from the
 * system's own dialog shown here, never from the renderer.
 */
function registerDownloads(ipcMain: IpcMainLike, guardedEvent: Wrappers['guardedEvent'], get: () => GithubDeps): void {
  ipcMain.handle(
    'save-actions-artifact',
    guardedEvent(async (event: IpcEvent, id: unknown, folderPath: unknown, opts: ArtifactOptions = {}) => {
      const { dialog, BrowserWindow, mainWindow, projects, shell } = get();
      const picked = await dialog.showOpenDialog(BrowserWindow.fromWebContents(event.sender) || mainWindow, {
        title: `Download ${textOr(opts.name, 'artifact')}`,
        buttonLabel: 'Download here',
        properties: ['openDirectory', 'createDirectory'],
      });
      if (picked.canceled || !maybe(picked.filePaths)?.[0]) return { cancelled: true };
      const result = await projects.downloadProjectActionsArtifact(id, textOr(folderPath), {
        remote: opts.remote,
        runId: opts.runId,
        name: opts.name,
        destDir: picked.filePaths[0],
      });
      if (result && result.ok) shell.showItemInFolder(present(result.path, 'saved file'));
      return result;
    }),
  );
  ipcMain.handle(
    'save-actions-log',
    guardedEvent(async (event: IpcEvent, id: unknown, folderPath: unknown, opts: LogOptions = {}) => {
      const { dialog, BrowserWindow, mainWindow, projects, shell } = get();
      const job = opts.jobId != null;
      const asked = logDialog(opts, job);
      const picked = await dialog.showSaveDialog(BrowserWindow.fromWebContents(event.sender) || mainWindow, asked);
      if (picked.canceled || !picked.filePath) return { cancelled: true };
      const result = await projects.saveProjectActionsLog(id, textOr(folderPath), { ...logWanted(opts, job), filePath: picked.filePath });
      if (result && result.ok) shell.showItemInFolder(present(result.path, 'saved file'));
      return result;
    }),
  );
}
