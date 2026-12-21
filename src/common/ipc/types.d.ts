// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The typed window.api: every member the preload exposes, in step with API_TABLE (api-table.ts). Arguments and results are unknown
// until typed; what is checked is that a member exists and how it is called (an on* takes a callback and returns its unsubscribe).
import type { GenUiRecord } from '../genui-types';
import type { GithubStar } from '../repository';
import type { ActivityApi } from './activity-api';
import type { CommandsApi } from './commands-api';
import type { FactoryApi } from './factory-api';
import type { KnLensInfo, KnResult, KnStatus, KnTraceImport } from './knowledge-api';
import type { MaintenanceApi } from './maintenance-api';
import type { NotificationsApi } from './notifications-api';
import type { SentApi } from './sent-api';
import type { ShortcutsApi } from './shortcuts-api';
import type { UntitledApi } from './untitled-api';
import type { UpdaterApi } from './updater-api';

export type Unsubscribe = () => void; // what every on* returns: removes the listener it added

/** What a Git Graph action answers: `error` is git's own message; `cancelled` when the save dialog was closed. */
export interface GitGraphActionAnswer { ok?: boolean; error?: string; cancelled?: boolean; [key: string]: unknown }

/** A tag's own record, what its View Details shows beside what the graph already has. */
export interface GitGraphTagAnswer { ok?: boolean; tag?: { name?: string; hash?: string; annotated?: boolean; [key: string]: unknown } }

/** A file read for a viewer or the Files tab: `content` is its text, or what the viewer of its kind takes. */
export interface FileReadAnswer { ok?: boolean; error?: string; content?: unknown; filePath?: string; code?: string; missing?: boolean; version?: string }

/** What a save answers; `content` is what a project brief holds once written. */
export interface FileSaveAnswer { ok?: boolean; error?: string; code?: string; version?: string; content?: unknown }

/** What an action on a file or folder of a tree answers. */
export interface FileEntryAnswer {
  ok?: boolean; error?: string; cancelled?: boolean; action?: string; relativePath?: string; removed?: string[];
  failed?: { rel: string; error: string }[]; changes?: FileEntryAnswer[]; projectPath?: string; newProjectPath?: string; newRelativePath?: string;
  filePath?: string; newFilePath?: string;
}

/** One entry of a folder's listing. */
export interface DirEntryAnswer { name: string; relativePath: string; type: string; viewable?: boolean }
export type DirListingAnswer = { ok: true; entries: DirEntryAnswer[] } | { ok?: false; error?: string };

/** One commit of a file's Timeline (and the uncommitted changes, with no hash). */
export interface TimelineEntryAnswer {
  hash: string | null; shortHash?: string; subject: string; authorName?: string; authorEmail?: string; date?: number; path?: string; oldPath?: string;
}
export interface TimelineAnswer { ok?: boolean; error?: string; repoRoot?: string | null; uncommitted?: boolean; entries?: TimelineEntryAnswer[] }
export type FileDiffAnswer = { ok: true; oldContent: string; newContent: string; error?: undefined } | { ok?: false; error?: string };
export type FileAtCommitAnswer = { ok: true; content: string; error?: undefined } | { ok?: false; error?: string };

/** What opening a file in an application answers: the application picked, when one was. */
export type OpenWithAnswer = { ok?: boolean; error?: string; appPath?: undefined } | { ok?: boolean; error?: string; appPath: string; appName: string };

/** One match of a search across a folder's files. */
export interface SearchMatchAnswer { line: number; column: number; length: number; text: string; before: string; after: string }
export interface SearchFileAnswer { path: string; matches: SearchMatchAnswer[] }
export interface SearchFilesAnswer { ok?: boolean; files?: SearchFileAnswer[]; limitHit?: boolean; timedOut?: boolean; cancelled?: boolean; error?: string }
export interface ReplaceFilesAnswer { ok?: boolean; error?: string; replaced?: number; files?: number; skipped?: { path: string; reason: string }[]; timedOut?: boolean }

export interface LicenseDocumentsApi {
  list(): Promise<unknown>;
  read(id?: unknown): Promise<unknown>;
  open(id?: unknown): Promise<unknown>;
  onShow(callback: () => void): Unsubscribe;
}

export interface WindowApi extends ActivityApi, CommandsApi, FactoryApi, MaintenanceApi, NotificationsApi, SentApi, ShortcutsApi, UntitledApi, UpdaterApi {
  getPlans(): Promise<unknown>;
  getGithubStar(): Promise<GithubStar>;
  getGitlabMergeRequests(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabMergeRequest(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabMergeRequestCandidates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  editGitlabMergeRequest(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabStatus(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabIssues(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabIssue(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabIssueCandidates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabIssueTemplates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  editGitlabIssue(id?: unknown, folderPath?: unknown, params?: unknown): Promise<unknown>;
  getGitlabPipelines(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabPipeline(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabJob(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabJobLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabCiFile(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabRunForm(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitlabPipelinesManage(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  editGitlabPipelines(id?: unknown, folderPath?: unknown, params?: unknown): Promise<unknown>;
  saveGitlabJobLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  saveGitlabJobArtifacts(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getSidebarCounts(): Promise<unknown>;
  readPlan(filename?: unknown, dir?: unknown): Promise<unknown>;
  savePlan(filePath?: unknown, content?: unknown): Promise<unknown>;
  getStats(account?: unknown): Promise<unknown>;
  refreshStats(account?: unknown): Promise<unknown>;
  getUsage(account?: unknown, force?: unknown): Promise<unknown>;
  getClaudeAccounts(sessionId?: unknown, cwd?: unknown): Promise<unknown>;
  addClaudeFolder(folder?: unknown, confirmed?: unknown): Promise<unknown>;
  forgetClaudeFolder(account?: unknown): Promise<unknown>;
  chooseClaudeFolder(): Promise<unknown>;
  onClaudeAccountsChanged(callback: (sessionId: string | null) => void): Unsubscribe;
  getCodexUsage(): Promise<unknown>;
  getMemories(): Promise<unknown>;
  readMemory(filePath?: unknown): Promise<unknown>;
  saveMemory(filePath?: unknown, content?: unknown): Promise<unknown>;
  getOpenedFiles(): Promise<unknown>;
  addOpenedFiles(paths?: unknown): Promise<unknown>;
  removeOpenedFile(filePath?: unknown): Promise<unknown>;
  setFilePinned(filePath?: unknown, pinned?: unknown): Promise<unknown>;
  movePinnedFile(filePath?: unknown, toIndex?: unknown): Promise<unknown>;
  setFilesProjectPinned(key?: unknown, pinned?: unknown): Promise<unknown>;
  movePinnedFilesProject(key?: unknown, toIndex?: unknown): Promise<unknown>;
  openFileWindow(filePath?: unknown): Promise<unknown>;
  getProjects(showArchived?: unknown): Promise<unknown>;
  getHarnesses(): Promise<unknown>;
  getCodexModels(): Promise<unknown>;
  getActiveSessions(): Promise<unknown>;
  getActiveTerminals(): Promise<unknown>;
  stopSession(id?: unknown): Promise<unknown>;
  getProcessUsage(): Promise<unknown>;
  getDiskFolderChildren(dir?: unknown, force?: unknown, limit?: unknown): Promise<unknown>;
  getGraphUsage(force?: unknown): Promise<unknown>;
  deleteGraphs(state?: unknown, names?: unknown): Promise<unknown>; reindexGraph(name?: unknown): Promise<unknown>;
  stopOwner(owner?: unknown): Promise<unknown>;
  killOwnedProcess(owner?: unknown, pid?: unknown, force?: unknown): Promise<unknown>;
  forceStopOwner(owner?: unknown): Promise<unknown>;
  openToolWindow(kind?: unknown): Promise<unknown>;
  /** The window's zoom, as the View menu's: 1 in, -1 out, 0 back to the start. */
  zoomPage(step?: unknown): void;
  closeSidebarWindow(): Promise<unknown>;
  focusSidebarWindow(): Promise<unknown>;
  getSidebarWindowOnTop(): Promise<unknown>;
  openProjectWindow(projectId?: unknown, tab?: unknown): Promise<unknown>;
  focusProjectWindow(projectId?: unknown, tab?: unknown): Promise<unknown>;
  switchProjectWindowTab(tab?: unknown): Promise<unknown>;
  openGitCompareWindow(projectId?: unknown, repoPath?: unknown, hashes?: unknown, labels?: unknown, subjects?: unknown): Promise<unknown>;
  openGitFileWindow(projectId?: unknown, repoPath?: unknown, file?: unknown): Promise<unknown>;
  openGitChangesWindow(projectId?: unknown, repoPath?: unknown): Promise<unknown>;
  runInMainWindow(name?: unknown, args?: unknown): Promise<unknown>;
  onProjectWindowRun(callback: (name: unknown, args: unknown, windowId: unknown) => void): Unsubscribe;
  relayedStartFailed(windowId?: unknown, startId?: unknown, error?: unknown): Promise<unknown>;
  onRelayedStartFailed(callback: (startId: unknown, error: unknown) => void): Unsubscribe;
  openSessionWindow(sessionId?: unknown): Promise<unknown>;
  focusSessionWindow(sessionId?: unknown): Promise<unknown>;
  closeSessionWindow(sessionId?: unknown): Promise<unknown>;
  onSessionOwnerChanged(callback: (sessionId: unknown, ownerKind: unknown, mine: unknown) => void): Unsubscribe;
  sessionWindowRun(name?: unknown, args?: unknown): Promise<unknown>;
  onSessionWindowRun(callback: (name: unknown, args: unknown, windowId: unknown) => void): Unsubscribe;
  moveSessionToWindow(sessionId?: unknown, windowId?: unknown): Promise<unknown>;
  onMoveSessionToWindow(callback: (sessionId: unknown) => void): Unsubscribe;
  setSessionWindowViewing(sessionId?: unknown): void;
  onTerminalReplayed(callback: (sessionId: unknown) => void): Unsubscribe;
  getWindowOnTop(): Promise<unknown>;
  setWindowOnTop(onTop?: unknown): Promise<unknown>;
  openInMainWindow(owner?: unknown): Promise<unknown>;
  onTaskManagerOpenOwner(callback: (owner: unknown) => void): Unsubscribe;
  getTerminalEngine(): Promise<unknown>;
  toggleStar(id?: unknown): Promise<unknown>;
  setPinnedOrder(sessionIds?: unknown): Promise<{ error?: string } | undefined>;
  renameSession(id?: unknown, name?: unknown): Promise<unknown>;
  archiveSession(id?: unknown, archived?: unknown): Promise<unknown>;
  openTerminal(id?: unknown, projectPath?: unknown, isNew?: unknown, sessionOptions?: unknown): Promise<unknown>;
  getSessionLaunch(sessionId?: unknown): Promise<unknown>;
  forgetSessionLaunch(sessionId?: unknown): Promise<unknown>;
  search(type?: unknown, query?: unknown, titleOnly?: unknown): Promise<unknown>;
  searchSessionIds(query?: unknown, sessionIds?: unknown): Promise<unknown>;
  searchSessions(query?: unknown, options?: unknown): Promise<unknown>;
  getSessionPreviews(sessionIds?: unknown): Promise<unknown>;
  readSessionJsonl(sessionId?: unknown): Promise<unknown>;
  getSessionLastMessage(sessionId?: unknown): Promise<{ error?: unknown; text?: string; truncated?: boolean } | null | undefined>;
  readSessionEntries(sessionId?: unknown, cursor?: unknown): Promise<unknown>;
  readSessionTail(sessionId?: unknown, count?: unknown): Promise<unknown>;
  getGenUi(id?: unknown): Promise<GenUiRecord | null>;
  readSessionBefore(sessionId?: unknown, before?: unknown, count?: unknown): Promise<unknown>;
  getSquadStory(sessionId?: unknown): Promise<{ file?: string; error?: string }>;
  startSquad(request?: unknown): Promise<unknown>;
  getSessionStates(): Promise<unknown>;
  remoteAccessStatus(): Promise<unknown>;
  setRemoteAccessEnabled(enabled?: unknown): Promise<unknown>;
  setRemoteAccessPort(port?: unknown): Promise<unknown>;
  startRemotePairing(asLink?: unknown): Promise<unknown>;
  setupRemoteTunnel(provider?: unknown, params?: unknown): Promise<unknown>;
  removeRemoteTunnel(provider?: unknown, params?: unknown): Promise<unknown>;
  cancelRemotePairing(): Promise<unknown>;
  listRemoteDevices(): Promise<unknown>;
  revokeRemoteDevice(id?: unknown): Promise<unknown>;
  getSetting(key?: unknown): Promise<unknown>;
  setSetting(key?: unknown, value?: unknown): Promise<unknown>;
  patchSetting(key?: unknown, patch?: unknown): Promise<unknown>;
  onGlobalSettingsChanged(callback: (payload: unknown) => void): Unsubscribe;
  deleteSetting(key?: unknown): Promise<unknown>;
  getEffectiveSettings(projectPath?: unknown): Promise<unknown>;
  getShellProfiles(): Promise<unknown>;
  listProjectTasks(projectPath?: unknown): Promise<unknown>;
  listTasksForProjects(projectPaths?: unknown): Promise<unknown>;
  getTaskRun(projectPath?: unknown, label?: unknown): Promise<unknown>;
  startTask(projectPath?: unknown, label?: unknown): Promise<unknown>;
  stopTask(projectPath?: unknown, label?: unknown): Promise<unknown>;
  stopAllTasks(projectPath?: unknown): Promise<unknown>;
  restartTask(projectPath?: unknown, label?: unknown): Promise<unknown>;
  browseFolder(lastAdded?: unknown): Promise<unknown>;
  browseFolders(lastAdded?: unknown): Promise<string[] | null | undefined>;
  addProject(projectPath?: unknown): Promise<unknown>;
  removeProject(projectPath?: unknown): Promise<unknown>;
  getProjectTree(showArchived?: unknown): Promise<unknown>;
  createProject(spec?: unknown): Promise<unknown>;
  updateProject(id?: unknown, patch?: unknown): Promise<{ error?: string } | undefined>;
  setStarredOrder(ids?: unknown): Promise<{ error?: string } | undefined>;
  setProjectIcon(id?: unknown, png?: unknown): Promise<unknown>;
  deleteProject(id?: unknown): Promise<unknown>;
  attachProjectFolder(id?: unknown, spec?: unknown): Promise<unknown>;
  detachProjectFolder(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  setSessionAssignment(sessionId?: unknown, projectId?: unknown, trackId?: unknown): Promise<{ error?: string } | undefined>;
  getProjectsRoot(): Promise<unknown>;
  getSideAnswers(): Promise<unknown>;
  setSideAnswers(on?: unknown): Promise<unknown>;
  getProjectGitStatus(id?: unknown, opts?: unknown): Promise<unknown>;
  getProjectForges(id?: unknown, opts?: unknown): Promise<unknown>;
  getProjectGitInfo(id?: unknown): Promise<unknown>;
  /** git init in the project folder, with its .gitignore block: { ok, path } or { ok: false, error }. */
  initProjectFolderGit(id?: unknown): Promise<unknown>;
  getProjectGitDiff(id?: unknown, folderPath?: unknown, filePath?: unknown, side?: unknown): Promise<unknown>;
  stageProjectGitFiles(id?: unknown, folderPath?: unknown, paths?: unknown, stage?: unknown): Promise<unknown>;
  getProjectGitCommitMessage(id?: unknown, folderPath?: unknown): Promise<unknown>;
  stageProjectGitLines(id?: unknown, folderPath?: unknown, filePath?: unknown, side?: unknown, diffId?: unknown, lines?: unknown): Promise<unknown>;
  discardProjectGitFiles(id?: unknown, folderPath?: unknown, paths?: unknown): Promise<unknown>;
  ignoreProjectGitPaths(id?: unknown, folderPath?: unknown, paths?: unknown, untrack?: unknown, folders?: unknown): Promise<unknown>;
  readProjectGitEditFile(id?: unknown, folderPath?: unknown, filePath?: unknown): Promise<unknown>;
  saveProjectGitEditFile(id?: unknown, folderPath?: unknown, filePath?: unknown, content?: unknown, version?: unknown): Promise<unknown>;
  getFolderGitStatus(folderPath?: unknown): Promise<{ git?: boolean; branch?: string } | null | undefined>;
  getFolderRepoUrl(folderPath?: unknown): Promise<unknown>;
  findFolderRepositories(folderPath?: unknown): Promise<unknown>;
  getProjectGitGraph(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getGitGraphCommitDetail(id?: unknown, folderPath?: unknown, hash?: unknown): Promise<unknown>;
  getGitGraphCompareDetail(id?: unknown, folderPath?: unknown, fromHash?: unknown, toHash?: unknown): Promise<unknown>;
  getGitGraphFileAtRevision(id?: unknown, folderPath?: unknown, rev?: unknown, filePath?: unknown): Promise<unknown>;
  getGitGraphFileDiffBetween(id?: unknown, folderPath?: unknown, fromRev?: unknown, toRevOrNull?: unknown, filePath?: unknown): Promise<unknown>;
  getGitGraphRepoConfig(id?: unknown, folderPath?: unknown): Promise<unknown>;
  setGitGraphRepoConfig(id?: unknown, folderPath?: unknown, patch?: unknown): Promise<unknown>;
  trustGitGraphRepoConfig(id?: unknown, folderPath?: unknown, trusted?: unknown): Promise<unknown>;
  exportGitGraphRepoConfig(id?: unknown, folderPath?: unknown): Promise<unknown>;
  getGitGraphUserDetails(id?: unknown, folderPath?: unknown): Promise<unknown>;
  getGitGraphGlobalPreferences(): Promise<unknown>;
  setGitGraphGlobalPreferences(patch?: unknown): Promise<unknown>;
  getGitGraphRemotes(id?: unknown, folderPath?: unknown): Promise<unknown>;
  getGitGraphTagDetails(id?: unknown, folderPath?: unknown, tagName?: unknown): Promise<GitGraphTagAnswer | null>;
  getGitGraphAvatarUrl(id?: unknown, folderPath?: unknown, email?: unknown): Promise<unknown>;
  clearGitGraphAvatarCache(): Promise<unknown>;
  runGitGraphAction(id?: unknown, folderPath?: unknown, actionId?: unknown, params?: unknown): Promise<GitGraphActionAnswer | null | undefined>;
  cancelGitGraphAction(id?: unknown, folderPath?: unknown, actionId?: unknown): Promise<unknown>;
  saveGitGraphArchive(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<GitGraphActionAnswer | null>;
  confirmGitGraphAvatarsGitLabHost(id?: unknown, folderPath?: unknown, host?: unknown): Promise<unknown>;
  onGitGraphRepoChanged(callback: (folderPath: string, info?: { workingTree?: boolean } | null) => void): Unsubscribe;
  onGitGraphActionProgress(callback: (payload?: { folderPath?: string; actionId?: unknown; text?: string }) => void): Unsubscribe;
  getIssues(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getIssue(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getIssueCandidates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getIssueTemplates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  editIssue(id?: unknown, folderPath?: unknown, params?: unknown): Promise<unknown>;
  getPullRequests(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestsPage(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestFiles(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestFileDiff(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  runPullRequestAction(id?: unknown, folderPath?: unknown, params?: unknown): Promise<unknown>;
  getPullRequestConversation(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestCommits(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestCommitFiles(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestChecks(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestJobLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestViewed(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestBranches(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestCandidates(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  renderPullRequestMarkdown(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getPullRequestTexts(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  editPullRequest(id?: unknown, folderPath?: unknown, params?: unknown): Promise<unknown>;
  getActionsWorkflows(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsRuns(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsRun(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsJob(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsStepLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsJobLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsWorkflowFile(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsDispatchForm(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsRefs(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsCaches(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsRunners(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsPending(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  getActionsDeployments(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  editActions(id?: unknown, folderPath?: unknown, params?: unknown): Promise<unknown>;
  saveActionsArtifact(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  saveActionsLog(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<unknown>;
  listEnvFiles(folderPath?: unknown): Promise<unknown>;
  saveProjectBrief(id?: unknown, content?: unknown, read?: unknown): Promise<FileSaveAnswer | null | undefined>;
  createProjectFile(id?: unknown, name?: unknown, content?: unknown): Promise<{ ok?: boolean; error?: string; filePath?: string } | null | undefined>;
  projectEnvFiles(id?: unknown): Promise<unknown>;
  createProjectEnvFile(id?: unknown, folderPath?: unknown): Promise<unknown>;
  excludeProjectEnvFile(id?: unknown, folderPath?: unknown): Promise<unknown>;
  addProjectFiles(id?: unknown, sourcePaths?: unknown): Promise<unknown>;
  listRecentProjectFiles(id?: unknown): Promise<unknown>;
  getProjectPlan(id?: unknown, opts?: unknown): Promise<unknown>;
  setPlanItem(id?: unknown, kind?: unknown, line?: unknown, done?: unknown, expected?: unknown): Promise<unknown>;
  appendPlanItem(id?: unknown, kind?: unknown, text?: unknown): Promise<unknown>;
  editPlanItem(id?: unknown, kind?: unknown, line?: unknown, text?: unknown, expected?: unknown): Promise<unknown>;
  adoptPlan(id?: unknown, filename?: unknown, opts?: unknown): Promise<unknown>;
  applyPlanOps(id?: unknown, ops?: unknown): Promise<unknown>;
  exportPlanFiles(id?: unknown): Promise<unknown>;
  openPlanBackup(id?: unknown): Promise<unknown>;
  retryPlanMigration(id?: unknown): Promise<unknown>;
  listTemplates(): Promise<unknown>;
  getKnowledgeStatus(id?: unknown): Promise<KnStatus>;
  getKnowledgeSettings(id?: unknown): Promise<KnResult>;
  setKnowledgeSettings(id?: unknown, patch?: unknown): Promise<KnResult>;
  knowledgeQuery(id?: unknown, folder?: unknown, tool?: unknown, args?: unknown): Promise<KnResult>;
  knowledgeCompare(id?: unknown, base?: unknown, target?: unknown, opts?: unknown): Promise<KnResult>;
  knowledgePrompt(id?: unknown, folder?: unknown, name?: unknown, args?: unknown): Promise<KnResult & { text?: string }>;
  knowledgeIndex(id?: unknown, folder?: unknown, opts?: unknown): Promise<KnResult>;
  knowledgeIndexAll(id?: unknown, opts?: unknown): Promise<KnResult>;
  knowledgeLinkCrossRepo(id?: unknown): Promise<KnResult>;
  knowledgeDeleteIndex(id?: unknown, folder?: unknown): Promise<KnResult>;
  knowledgeModules(id?: unknown, folder?: unknown): Promise<KnResult>;
  knowledgeDeleteInnerGraph(id?: unknown, folder?: unknown, name?: unknown): Promise<KnResult>;
  knowledgeAdr(id?: unknown, folder?: unknown, opts?: unknown): Promise<KnResult & { content?: unknown }>;
  knowledgeIngestTraces(id?: unknown, folder?: unknown, opts?: unknown): Promise<unknown>;
  knowledgeImportTracesFile(id?: unknown, folder?: unknown, label?: unknown): Promise<KnTraceImport>;
  getKnowledgeConfig(): Promise<unknown>;
  setKnowledgeConfig(key?: unknown, value?: unknown): Promise<KnResult>;
  getKnowledgeGlobal(): Promise<unknown>;
  setKnowledgeGlobal(patch?: unknown): Promise<KnResult>;
  knowledgePickBinary(): Promise<KnResult>;
  knowledgeLens(id?: unknown, folder?: unknown, workspace?: unknown): Promise<KnLensInfo>;
  knowledgeDownloadBinary(): Promise<KnResult>;
  knowledgeRestart(): Promise<unknown>;
  getKnowledgeBinary(): Promise<unknown>;
  knowledgeInstallAgents(opts?: unknown): Promise<KnResult & { output?: string }>;
  getProjectWorktrees(id?: unknown): Promise<unknown>;
  getWorktreeSettings(id?: unknown): Promise<unknown>;
  setWorktreeSettings(id?: unknown, patch?: unknown): Promise<unknown>;
  listWorktreeBranches(id?: unknown, repoPath?: unknown): Promise<unknown>;
  suggestWorktreePath(id?: unknown, repoPath?: unknown, ref?: unknown): Promise<unknown>;
  createWorktree(id?: unknown, spec?: unknown): Promise<unknown>;
  runWorktreePostCreate(id?: unknown, worktreePath?: unknown): Promise<unknown>;
  removeWorktree(id?: unknown, worktreePath?: unknown, opts?: unknown): Promise<unknown>;
  deleteWorktreeBranch(id?: unknown, repoPath?: unknown, branch?: unknown, opts?: unknown): Promise<unknown>;
  getMergedWorktrees(id?: unknown, repoPath?: unknown, base?: unknown): Promise<unknown>;
  lockWorktree(id?: unknown, worktreePath?: unknown, reason?: unknown): Promise<unknown>;
  unlockWorktree(id?: unknown, worktreePath?: unknown): Promise<unknown>;
  moveWorktree(id?: unknown, worktreePath?: unknown, newPath?: unknown): Promise<unknown>;
  repairWorktrees(id?: unknown, repoPath?: unknown, paths?: unknown): Promise<unknown>;
  previewWorktreePrune(id?: unknown, repoPath?: unknown): Promise<unknown>;
  pruneWorktrees(id?: unknown, repoPath?: unknown, opts?: unknown): Promise<unknown>;
  attachWorktreeToProject(id?: unknown, worktreePath?: unknown): Promise<unknown>;
  detachWorktreeFromProject(id?: unknown, worktreePath?: unknown): Promise<unknown>;
  getWorktreeChanges(id?: unknown, worktreePath?: unknown): Promise<unknown>;
  getWorktreeFileDiff(id?: unknown, worktreePath?: unknown, filePath?: unknown): Promise<unknown>;
  onProjectPlanChanged(callback: (projectId: unknown) => void): Unsubscribe;
  onProjectPlanStraggler(callback: (projectId: unknown, info: unknown) => void): Unsubscribe;
  onProjectNoteChanged(callback: (projectId: unknown, hasNote: unknown) => void): Unsubscribe;
  listSchedules(): Promise<unknown>;
  createSchedule(spec?: unknown): Promise<unknown>;
  updateSchedule(id?: unknown, patch?: unknown): Promise<unknown>;
  deleteSchedule(id?: unknown): Promise<unknown>;
  resolveScheduleLaunch(id?: unknown): Promise<unknown>;
  getScheduleContext(spec?: unknown): Promise<unknown>;
  onScheduleDue(callback: (launch: unknown) => void): Unsubscribe;
  createTrack(projectId?: unknown, spec?: unknown): Promise<{ error?: string; track: { id: string } }>;
  updateTrack(id?: unknown, patch?: unknown): Promise<{ error?: string } | undefined>;
  deleteTrack(id?: unknown, options?: unknown): Promise<unknown>;
  openExternal(url?: unknown): Promise<unknown>;
  openPath(target?: unknown): Promise<{ error?: string } | null | undefined>;
  revealFile(filePath?: unknown): Promise<unknown>;
  reportPageError(entry?: unknown): void;
  writeClipboard(text?: unknown): Promise<unknown>;
  openWebWindow(url?: unknown, title?: unknown): Promise<unknown>;
  openCommandsWindow(info?: unknown): Promise<unknown>;
  sendInput(id?: unknown, data?: unknown): void;
  resizeTerminal(id?: unknown, cols?: unknown, rows?: unknown): void;
  closeTerminal(id?: unknown): void;
  sendTaskInput(projectPath?: unknown, label?: unknown, data?: unknown): void;
  resizeTask(projectPath?: unknown, label?: unknown, cols?: unknown, rows?: unknown): void;
  onTerminalData(callback: (sessionId: unknown, data: unknown) => void): Unsubscribe;
  onSessionDetected(callback: (tempId: unknown, realId: unknown) => void): Unsubscribe;
  onProcessExited(callback: (sessionId: unknown, exitCode: unknown, signal: unknown, userStopped: unknown) => void): Unsubscribe;
  onTerminalNotification(callback: (sessionId: unknown, message: unknown, kind: unknown) => void): Unsubscribe;
  onCliBusyState(callback: (sessionId: unknown, busy: unknown) => void): Unsubscribe;
  onCliSubagentState(callback: (sessionId: unknown, running: unknown) => void): Unsubscribe;
  onSessionForked(callback: (oldId: unknown, newId: unknown) => void): Unsubscribe;
  onRemoteAccessStatus(callback: (status: unknown) => void): Unsubscribe;
  onWindowVisibility(callback: (visible: unknown) => void): Unsubscribe;
  onRemoteViewing(callback: (sessionIds: unknown) => void): Unsubscribe;
  onRemoteMarkRead(callback: (sessionId: unknown, read: unknown) => void): Unsubscribe;
  publishSessionNotices(notices?: unknown): void;
  setFrontSession(sessionId?: unknown): void;
  onOpenSessionAlert(callback: (sessionId: unknown) => void): Unsubscribe;
  onStatusUpdate(callback: (text: unknown, type: unknown) => void): Unsubscribe;
  onTaskOutput(callback: (projectPath: unknown, label: unknown, data: unknown) => void): Unsubscribe;
  onTaskStateChanged(callback: (run: unknown) => void): Unsubscribe;
  onProjectTasksChanged(callback: (projectPath: unknown) => void): Unsubscribe;
  getAppVersion(): Promise<unknown>;
  onMcpOpenDiff(callback: (sessionId: unknown, diffId: unknown, data: unknown) => void): Unsubscribe;
  onMcpOpenFile(callback: (sessionId: unknown, data: unknown) => void): Unsubscribe;
  onMcpCloseAllDiffs(callback: (sessionId: unknown) => void): Unsubscribe;
  onMcpCloseTab(callback: (sessionId: unknown, diffId: unknown) => void): Unsubscribe;
  onMcpDiffResolved(callback: (sessionId: unknown, diffId: unknown, action: unknown) => void): Unsubscribe;
  mcpDiffResponse(sessionId?: unknown, diffId?: unknown, action?: unknown, editedContent?: unknown): Promise<unknown>;
  readFileForPanel(filePath?: unknown): Promise<FileReadAnswer | null | undefined>;
  getFileChangeBase(filePath?: unknown): Promise<unknown>;
  lspOpen(filePath?: unknown): Promise<unknown>;
  lspSend(sessionId?: unknown, message?: unknown): void;
  lspClose(sessionId?: unknown): Promise<unknown>;
  lspRestart(sessionId?: unknown): Promise<unknown>;
  onLspMessage(callback: (sessionId: unknown, message: unknown) => void): Unsubscribe;
  onLspState(callback: (sessionId: unknown, state: unknown) => void): Unsubscribe;
  lspProjectServers(projectId?: unknown): Promise<unknown>;
  setProjectLspServer(projectId?: unknown, serverId?: unknown, on?: unknown): Promise<unknown>;
  lspDetect(projectId?: unknown): Promise<unknown>;
  getLanguageServers(): Promise<unknown>;
  setLanguageServers(on?: unknown): Promise<unknown>;
  onLanguageServersChanged(callback: (on: unknown) => void): Unsubscribe;
  lspApplyEdits(fileEdits?: unknown, options?: unknown): Promise<unknown>;
  editorFindDefinition(filePath?: unknown, word?: unknown): Promise<unknown>;
  editorFormat(request?: unknown): Promise<unknown>;
  openFileExternally(filePath?: unknown, projectRoot?: unknown): Promise<{ ok?: boolean; error?: string } | null | undefined>;
  shareFile(filePath?: unknown): Promise<unknown>;
  resolveTerminalFiles(references?: unknown, context?: unknown): Promise<unknown>;
  resolveDocumentLink(reference?: unknown, fromFile?: unknown): Promise<unknown>;
  improvePrompt(sessionId?: unknown, prompt?: unknown, options?: unknown): Promise<unknown>;
  cancelPromptImprovement(sessionId?: unknown): Promise<unknown>;
  getPromptImproverSettings(): Promise<unknown>;
  setPromptImproverSettings(changes?: unknown): Promise<unknown>;
  onPromptImproverSettingsChanged(callback: (settings: unknown) => void): Unsubscribe;
  openPromptImproverWindow(state?: unknown): Promise<unknown>;
  getPromptImproverWindowState(token?: unknown): Promise<unknown>;
  applyPromptImprovement(request?: unknown): Promise<unknown>;
  onPromptImproverApplyRequest(callback: (request: unknown) => void): Unsubscribe;
  promptImproverApplied(id?: unknown, result?: unknown): void;
  listProjectDirectory(projectPath?: unknown, relativePath?: unknown): Promise<DirListingAnswer | null | undefined>;
  readProjectFile(projectPath?: unknown, relativePath?: unknown): Promise<FileReadAnswer | null | undefined>;
  listProjectFileNames(folders?: unknown): Promise<{ folder: string; files: string[] }[]>;
  searchProjectFiles(root?: unknown, options?: unknown): Promise<SearchFilesAnswer | null | undefined>;
  replaceInProjectFiles(root?: unknown, options?: unknown): Promise<ReplaceFilesAnswer | null | undefined>;
  manageProjectEntry(projectPath?: unknown, relativePath?: unknown, action?: unknown, newName?: unknown): Promise<FileEntryAnswer | null | undefined>;
  trashProjectEntries(projectPath?: unknown, relativePaths?: unknown): Promise<FileEntryAnswer | null | undefined>;
  createProjectEntry(projectPath?: unknown, folderRelative?: unknown, name?: unknown, kind?: unknown): Promise<FileEntryAnswer | null | undefined>;
  duplicateProjectEntry(projectPath?: unknown, relativePath?: unknown): Promise<FileEntryAnswer | null | undefined>;
  pasteProjectEntry(sourcePath?: unknown, sourceRelative?: unknown, targetPath?: unknown, targetRelative?: unknown, mode?: unknown): Promise<FileEntryAnswer | null | undefined>;
  getFileTimeline(projectPath?: unknown, relativePath?: unknown): Promise<TimelineAnswer | null | undefined>;
  getFileTimelineDiff(projectPath?: unknown, relativePath?: unknown, hash?: unknown, repoPath?: unknown, oldPath?: unknown): Promise<FileDiffAnswer | null | undefined>;
  getFileAtCommit(projectPath?: unknown, relativePath?: unknown, hash?: unknown, repoPath?: unknown): Promise<FileAtCommitAnswer | null | undefined>;
  openFileWithApp(filePath?: unknown, projectRoot?: unknown, appPath?: unknown): Promise<OpenWithAnswer | null | undefined>;
  saveFileForPanel(filePath?: unknown, content?: unknown, options?: unknown): Promise<FileSaveAnswer | null | undefined>;
  confirmUnsavedChanges(fileName?: unknown): Promise<unknown>;
  getDraft(filePath?: unknown): { base?: unknown } | null | undefined;
  setDraft(filePath?: unknown, draft?: unknown): unknown;
  removeDraft(filePath?: unknown, change?: unknown): unknown;
  listDrafts(): Promise<unknown>;
  onDraftChanged(callback: (change: unknown) => void): Unsubscribe;
  watchFile(filePath?: unknown): Promise<unknown>;
  unwatchFile(filePath?: unknown): Promise<unknown>;
  onFileChanged(callback: (filePath: unknown) => void): Unsubscribe;
  onOpenedFilesChanged(callback: () => void): Unsubscribe;
  // Written by hand in the preload.
  getProjectDiskUsage(force?: unknown): Promise<unknown>;
  revealMainFromSidebar(takeFocus?: unknown): Promise<unknown>;
  setSidebarWindowOnTop(onTop?: unknown): Promise<unknown>;
  onSidebarWindowCloseRequested(callback: () => void): Unsubscribe;
  onKnowledgeChanged(callback: (payload: unknown) => void): Unsubscribe;
  onHarnessesChanged(callback: () => void): Unsubscribe;
  onProjectsChanged(callback: (reason: unknown) => void): Unsubscribe;
  /** The path of a file dropped or picked in the page (webUtils.getPathForFile). */
  getPathForFile(file: unknown): string;
  readonly platform: string;
  readonly licenseDocuments: LicenseDocumentsApi;
}
