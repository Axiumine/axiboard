// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The typed window.api: every member the preload exposes, in step with API_TABLE (api-table.ts). Arguments and results are unknown
// until typed; what is checked is that a member exists and how it is called (an on* takes a callback and returns its unsubscribe).
import type { Plan } from '../../../shared/src/plans-list-model';
import type { GenUiRecord } from '../genui-types';
import type { GithubStar } from '../repository';
import type { ClaudeAccountsAnswer, ContextUsage, SessionQuiet } from '../../../shared/src/remote/dto';
import type { SessionRead } from '../../../shared/src/remote/dto-files';
import type { Stats, Usage } from '../../renderer/views/stats/types';
import type { TaskListing, TaskRun } from '../../renderer/views/task-runner/model';
import type { ActivityApi } from './activity-api';
import type { AgentSetupApi } from './agent-setup-api';
import type { ConfirmationsApi } from './confirmations-api';
import type { SessionChangesApi } from './session-changes-api';
import type { CommandsApi } from './commands-api';
import type { ExternalAppsApi } from './external-apps-api';
import type { FactoryApi } from './factory-api';
import type { ForgeApi } from './forge-api';
import type { HandoffApi } from './handoff-answers';
import type { SessionLaterApi } from './session-later-api';
import type { SessionPullRequestsApi } from './session-pull-requests-api';
import type { KnLensInfo, KnResult, KnStatus, KnTraceImport } from './knowledge-api';
import type { InstallationApi } from './installation-api';
import type { ListeningApi } from './listening-api';
import type { LocalModelApi } from './local-model-api';
import type { MaintenanceApi } from './maintenance-api';
import type { MergeQueueApi } from './merge-queue-api';
import type { NotificationsApi } from './notifications-api';
import type { OverviewApi } from './overview-api';
import type {
  EnvFileAnswer, LanguageServerRow, RemoteDevice, RemotePairingAnswer, RemoteStatus, RemoteTunnelAnswer,
  ScheduleCheckAnswer, ScheduleContext, ScheduleLaunch, SquadResult, TranscriptReply,
} from './p3-answers';
import type { PlanData } from './plan-api';
import type { ScreenControlApi } from './screen-control-api';
import type { SentApi } from './sent-api';
import type { ShortcutsApi } from './shortcuts-api';
import type { UntitledApi } from './untitled-api';
import type { VoiceApi } from './voice-api';
import type { VoicePlanApi } from './voice-plan-api';
import type { UpdaterApi } from './updater-api';
import type { Harness, SidebarCounts } from '../../../shared/src/remote/dto-files';
import type { AgentFiles, OpenedFiles } from '../../../shared/src/files-sections';
import type { TerminalFileTarget } from './terminal-answers';
import type { AddedFilesAnswer, DraftAnswer, McpDiffData, OpenedFilesAnswer } from './files-answers';
import type { ImproverInfoAnswer, ImproverSavedAnswer, ImproverSettingsAnswer, KnowledgeBinaryAnswer, KnowledgeConfigAnswer, LicenseDocument, PatchSettingAnswer, TerminalEngineAnswer } from './settings-answers';

export type Unsubscribe = () => void; // what every on* returns: removes the listener it added
export type { FoundReposAnswer, GitGraphActionAnswer } from './forge-api';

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

/** What open-terminal answers: `reattached` when the session already ran and its screen is replayed. */
export interface OpenTerminalAnswer { ok?: boolean; error?: string; reattached?: boolean; mcpActive?: unknown; ideLost?: unknown }

/** A session row of the project lists, and the folders and projects that hold them. */
export interface SessionRowAnswer { sessionId: string; [key: string]: unknown }
export interface ProjectRowAnswer { projectPath: string; sessions: SessionRowAnswer[]; [key: string]: unknown }

/** What stopping a session, a task or one of their processes answers. */
export type StopAnswer = { ok?: boolean; error?: string } | null;

/** One entry of the codex model catalog getCodexModels() answers. */
export interface CodexModelAnswer { slug: string; label?: string; visible?: boolean; efforts?: string[] }

/** A CLI's input box as read from its terminal. */
export type PromptRead = { text: string; confident: boolean; reason?: string | null };

/** What the Improve prompt window holds, as the main window hands it to a window of its own. */
export type ImproverState = {
  sessionId: string; cli: string; title?: string; folder?: string; read: PromptRead; original: string;
  improved?: string | null; mode?: string; engine?: string; ms?: number;
};

/** What a window of its own asks the main window to put into the session. */
export type ApplyRequest = { sessionId: string; cli: string; how: string; readText: string; readConfident: boolean; text: string };
export interface ProjectTreeAnswer { projects: { id: string; name: string; root: string; sessions: SessionRowAnswer[]; [key: string]: unknown }[] }

/** What a save answers: `code` CHANGED when the file on disk is not the version read, `version` that of the file now. */
export type SaveAnswer = { ok?: boolean; error?: string; code?: string; version?: string } | null | undefined;

/** What lsp-open answers: a session to join, or why there is none (`unavailable`). */
export type LspOpenAnswer =
  | { unavailable?: undefined; sessionId: string; rootUri: string; languageId: string; timeout?: number; state?: string; message?: string; label?: string; projectId?: string; install?: string; error?: string }
  | ({ unavailable: string } & { [K in 'label' | 'message' | 'error' | 'install' | 'command' | 'projectId']?: string | undefined });

/** What the code graph answers to editor-find-definition. */
export interface DefinitionAnswer { error?: string; message?: string; locations: { file: string; line: number; column?: number; name?: string; label?: string }[] }

/** What the code graph answers to editor-find-usages and editor-find-relatives: 1-based lines and columns; `more` when there are others. */
export interface PlacesAnswer { error?: string; message?: string; more?: boolean; locations?: { file: string; line: number; column: number; name: string; label: string; text: string }[] }

/** What it answers to editor-usage-counts: how many symbols use, and implement, each symbol of the file. */
export interface UsageCountsAnswer { error?: string; message?: string; symbols?: { name: string; line: number; users: number; implementers: number }[] }

/** A session main runs, as get-session-states describes it. */
export interface SessionStateAnswer {
  sessionId: string; exited?: boolean; type?: string; projectPath?: string; projectId?: string | null; trackId?: string | null; runtime?: string; busy?: boolean; subagents?: unknown; context?: ContextUsage; quiet?: SessionQuiet;
}

/** What a session window asks the main window to run: the folder or the session it starts, then the options of the start. */
export type SessionWindowArgs = [
  subject?: { projectPath: string; sessionId?: string; [key: string]: unknown } | null,
  options?: Record<string, unknown> | null,
  how?: Record<string, unknown> | null,
];

export interface LicenseDocumentsApi {
  list(): Promise<LicenseDocument[]>;
  read(id?: unknown): Promise<{ text?: string; error?: string }>;
  open(id?: unknown): Promise<{ error?: string }>;
  onShow(callback: () => void): Unsubscribe;
}

export interface WindowApi extends ActivityApi, AgentSetupApi, CommandsApi, ConfirmationsApi, ExternalAppsApi, FactoryApi, ForgeApi, HandoffApi, InstallationApi, ListeningApi, LocalModelApi, MaintenanceApi, MergeQueueApi, NotificationsApi, OverviewApi, ScreenControlApi, SentApi, SessionChangesApi, SessionLaterApi, SessionPullRequestsApi, ShortcutsApi, UntitledApi, UpdaterApi, VoiceApi, VoicePlanApi {
  getPlans(): Promise<Plan[] | null | undefined>;
  getGithubStar(): Promise<GithubStar>;
  getSidebarCounts(): Promise<SidebarCounts | null | undefined>;
  readPlan(filename?: unknown, dir?: unknown): Promise<{ content: string; filePath: string }>;
  savePlan(filePath?: unknown, content?: unknown): Promise<SaveAnswer>;
  getStats(account?: unknown): Promise<Stats | null>;
  refreshStats(account?: unknown): Promise<RefreshStatsAnswer>;
  getUsage(account?: unknown, force?: unknown): Promise<UsageAnswer>;
  getClaudeAccounts(sessionId?: unknown, cwd?: unknown): Promise<ClaudeAccountsAnswer>;
  addClaudeFolder(folder?: unknown, confirmed?: unknown): Promise<{ ok?: boolean; id?: string; error?: string; confirm?: string } | null | undefined>;
  forgetClaudeFolder(account?: unknown): Promise<{ ok?: boolean; error?: string }>;
  chooseClaudeFolder(): Promise<string | null>;
  onClaudeAccountsChanged(callback: (sessionId: string | null) => void): Unsubscribe;
  getCodexUsage(): Promise<UsageAnswer>;
  getMemories(): Promise<AgentFiles | null>;
  readMemory(filePath?: unknown): Promise<unknown>;
  saveMemory(filePath?: unknown, content?: unknown): Promise<unknown>;
  getOpenedFiles(): Promise<OpenedFiles | null>;
  addOpenedFiles(paths?: unknown): Promise<AddedFilesAnswer>;
  removeOpenedFile(filePath?: unknown): Promise<OpenedFilesAnswer>;
  setFilePinned(filePath?: unknown, pinned?: unknown): Promise<OpenedFilesAnswer>;
  movePinnedFile(filePath?: unknown, toIndex?: unknown): Promise<OpenedFilesAnswer>;
  setFilesProjectPinned(key?: unknown, pinned?: unknown): Promise<OpenedFilesAnswer>;
  movePinnedFilesProject(key?: unknown, toIndex?: unknown): Promise<OpenedFilesAnswer>;
  openFileWindow(filePath?: unknown): Promise<unknown>;
  getProjects(showArchived?: unknown): Promise<ProjectRowAnswer[]>;
  getHarnesses(): Promise<Harness[]>;
  getCodexModels(): Promise<CodexModelAnswer[]>;
  getActiveSessions(): Promise<string[]>;
  getActiveTerminals(): Promise<{ sessionId: string; projectPath: string; projectId?: string | null; trackId?: string | null }[]>;
  stopSession(id?: unknown): Promise<{ ok?: boolean; unconfirmed?: boolean; error?: string } | null | undefined>;
  getProcessUsage(): Promise<unknown>;
  getDiskFolderChildren(dir?: unknown, force?: unknown, limit?: unknown): Promise<unknown>;
  getGraphUsage(force?: unknown): Promise<unknown>;
  deleteGraphs(state?: unknown, names?: unknown): Promise<unknown>; reindexGraph(name?: unknown): Promise<unknown>;
  stopOwner(owner?: unknown): Promise<StopAnswer>;
  killOwnedProcess(owner?: unknown, pid?: unknown, force?: unknown): Promise<StopAnswer>;
  forceStopOwner(owner?: unknown): Promise<StopAnswer>;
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
  onRelayedStartFailed(callback: (startId: string | null, error: string) => void): Unsubscribe;
  openSessionWindow(sessionId?: unknown): Promise<unknown>;
  focusSessionWindow(sessionId?: unknown): Promise<unknown>;
  closeSessionWindow(sessionId?: unknown): Promise<unknown>;
  onSessionOwnerChanged(callback: (sessionId: string, ownerKind: string, mine: boolean) => void): Unsubscribe;
  sessionWindowRun(name?: unknown, args?: unknown): Promise<unknown>;
  onSessionWindowRun(callback: (name: string, args: SessionWindowArgs | null | undefined, windowId: unknown) => void): Unsubscribe;
  moveSessionToWindow(sessionId?: unknown, windowId?: unknown, relayId?: unknown): Promise<unknown>;
  onMoveSessionToWindow(callback: (sessionId: string, relayId?: string) => void): Unsubscribe;
  setSessionWindowViewing(sessionId?: unknown): void;
  onTerminalReplayed(callback: (sessionId: string) => void): Unsubscribe;
  getWindowOnTop(): Promise<boolean>;
  setWindowOnTop(onTop?: unknown): Promise<boolean>;
  openInMainWindow(owner?: unknown): Promise<unknown>;
  onTaskManagerOpenOwner(callback: (owner: unknown) => void): Unsubscribe;
  getTerminalEngine(): Promise<TerminalEngineAnswer | null>;
  toggleStar(id?: unknown): Promise<boolean | { starred?: boolean; starTint?: number | null } | null>;
  setPinnedOrder(sessionIds?: unknown): Promise<{ error?: string } | undefined>;
  renameSession(id?: unknown, name?: unknown): Promise<unknown>;
  archiveSession(id?: unknown, archived?: unknown): Promise<{ error?: string } | null | undefined>;
  openTerminal(id?: unknown, projectPath?: unknown, isNew?: unknown, sessionOptions?: unknown): Promise<OpenTerminalAnswer>;
  getSessionLaunch(sessionId?: unknown): Promise<{ options: Record<string, unknown> | null } | null | undefined>;
  forgetSessionLaunch(sessionId?: unknown): Promise<unknown>;
  search(type?: unknown, query?: unknown, titleOnly?: unknown): Promise<{ id: string }[]>;
  searchSessionIds(query?: unknown, sessionIds?: unknown): Promise<unknown>;
  searchSessions(query?: unknown, options?: unknown): Promise<string[] | null | undefined>;
  getSessionPreviews(sessionIds?: unknown): Promise<Record<string, string> | null | undefined>;
  readSessionJsonl(sessionId?: unknown): Promise<TranscriptReply>;
  getSessionLastMessage(sessionId?: unknown): Promise<{ error?: unknown; text?: string; truncated?: boolean } | null | undefined>;
  readSessionEntries(sessionId?: unknown, cursor?: unknown): Promise<SessionReadAnswer | null | undefined>;
  readSessionTail(sessionId?: unknown, count?: unknown): Promise<SessionReadAnswer | null | undefined>;
  getGenUi(id?: unknown): Promise<GenUiRecord | null>;
  readSessionBefore(sessionId?: unknown, before?: unknown, count?: unknown): Promise<SessionReadAnswer | null | undefined>;
  getSquadStory(sessionId?: unknown): Promise<{ file?: string; error?: string }>;
  startSquad(request?: unknown): Promise<SquadResult | null | undefined>;
  getSessionOwners(): Promise<string[]>;
  getSessionStates(): Promise<SessionStateAnswer[] | null | undefined>;
  remoteAccessStatus(): Promise<RemoteStatus>;
  setRemoteAccessEnabled(enabled?: unknown): Promise<RemoteStatus>;
  setRemoteAccessPort(port?: unknown): Promise<RemoteStatus & { error?: string }>;
  startRemotePairing(asLink?: unknown): Promise<RemotePairingAnswer>;
  setupRemoteTunnel(provider?: unknown, params?: unknown): Promise<RemoteTunnelAnswer>;
  removeRemoteTunnel(provider?: unknown, params?: unknown): Promise<RemoteTunnelAnswer>;
  cancelRemotePairing(): Promise<unknown>;
  listRemoteDevices(): Promise<RemoteDevice[]>;
  revokeRemoteDevice(id?: unknown): Promise<RemoteDevice[]>;
  getSetting(key?: unknown): Promise<unknown>;
  setSetting(key?: unknown, value?: unknown): Promise<unknown>;
  patchSetting(key?: unknown, patch?: unknown): Promise<PatchSettingAnswer | null>;
  onGlobalSettingsChanged(callback: (payload: { settings?: Record<string, unknown> | null; changed?: string[] | null }) => void): Unsubscribe;
  deleteSetting(key?: unknown): Promise<unknown>;
  getEffectiveSettings(projectPath?: unknown): Promise<{ shellProfile?: string; [key: string]: unknown }>;
  getShellProfiles(): Promise<{ id: string; name: string }[]>;
  listProjectTasks(projectPath?: unknown): Promise<TaskListing>;
  listTasksForProjects(projectPaths?: unknown): Promise<Record<string, TaskListing | undefined>>;
  getTaskRun(projectPath?: unknown, label?: unknown): Promise<TaskRun | null>;
  startTask(projectPath?: unknown, label?: unknown): Promise<TaskRun>;
  /** `startedAt`: only the run that started then; `code` is 'other-run' when it is no longer the one that runs. */
  stopTask(projectPath?: unknown, label?: unknown, startedAt?: number): Promise<{ ok?: boolean; error?: string; code?: string }>;
  stopAllTasks(projectPath?: unknown): Promise<unknown>;
  restartTask(projectPath?: unknown, label?: unknown, startedAt?: number): Promise<TaskRun & { code?: string } | null>;
  browseFolder(lastAdded?: unknown): Promise<string | null | undefined>;
  browseFolders(lastAdded?: unknown): Promise<string[] | null | undefined>;
  addProject(projectPath?: unknown): Promise<{ error?: string; projectPath?: string }>;
  removeProject(projectPath?: unknown): Promise<unknown>;
  getProjectTree(showArchived?: unknown): Promise<ProjectTreeAnswer | null>;
  createProject(spec?: unknown): Promise<CreateProjectAnswer | null | undefined>;
  updateProject(id?: unknown, patch?: unknown): Promise<{ error?: string } | undefined>;
  setStarredOrder(ids?: unknown): Promise<{ error?: string } | undefined>;
  setProjectIcon(id?: unknown, png?: unknown): Promise<{ error?: string; project: { icon?: unknown; iconUrl?: unknown } } | undefined>;
  deleteProject(id?: unknown): Promise<{ error?: string } | undefined>;
  attachProjectFolder(id?: unknown, spec?: unknown): Promise<{ error?: string } | undefined>;
  detachProjectFolder(id?: unknown, folderPath?: unknown, opts?: unknown): Promise<{ error?: string; dirty?: boolean } | undefined>;
  setSessionAssignment(sessionId?: unknown, projectId?: unknown, trackId?: unknown): Promise<{ error?: string } | undefined>;
  getProjectsRoot(): Promise<string | null | undefined>;
  listEnvFiles(folderPath?: unknown): Promise<EnvFilesAnswer | null | undefined>;
  saveProjectBrief(id?: unknown, content?: unknown, read?: unknown): Promise<FileSaveAnswer | null | undefined>;
  createProjectFile(id?: unknown, name?: unknown, content?: unknown): Promise<{ ok?: boolean; error?: string; filePath?: string } | null | undefined>;
  projectEnvFiles(id?: unknown): Promise<{ ok?: boolean; entries?: EnvFileAnswer[]; error?: string } | null>;
  createProjectEnvFile(id?: unknown, folderPath?: unknown): Promise<{ ok?: boolean; error?: string } | null>;
  excludeProjectEnvFile(id?: unknown, folderPath?: unknown): Promise<{ ok?: boolean; error?: string } | null>;
  addProjectFiles(id?: unknown, sourcePaths?: unknown): Promise<{ ok?: boolean; error?: string; files?: { name: string; relativePath: string }[]; dirPath?: string; errors?: string[] } | undefined>;
  getProjectPlan(id?: unknown, opts?: unknown): Promise<PlanData | { ok?: false; error?: string; links?: undefined } | null | undefined>;
  setPlanItem(id?: unknown, kind?: unknown, line?: unknown, done?: unknown, expected?: unknown): Promise<{ error?: string } | undefined>;
  appendPlanItem(id?: unknown, kind?: unknown, text?: unknown): Promise<unknown>;
  editPlanItem(id?: unknown, kind?: unknown, line?: unknown, text?: unknown, expected?: unknown): Promise<{ error?: string } | undefined>;
  adoptPlan(id?: unknown, filename?: unknown, opts?: unknown): Promise<{ ok?: boolean; phases?: number; error?: string } | null | undefined>;
  applyPlanOps(id?: unknown, ops?: unknown): Promise<{ ok?: boolean; error?: string } | null | undefined>;
  exportPlanFiles(id?: unknown): Promise<{ ok?: boolean; dir?: string; error?: string } | null | undefined>;
  openPlanBackup(id?: unknown): Promise<{ ok?: boolean; error?: string } | null | undefined>;
  retryPlanMigration(id?: unknown): Promise<{ ok?: boolean; error?: string } | null | undefined>;
  listTemplates(): Promise<{ dir?: string } | null>;
  getKnowledgeStatus(id?: unknown): Promise<KnStatus>;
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
  getKnowledgeConfig(): Promise<KnowledgeConfigAnswer | null>;
  setKnowledgeConfig(key?: unknown, value?: unknown): Promise<KnResult>;
  getKnowledgeGlobal(): Promise<unknown>;
  setKnowledgeGlobal(patch?: unknown): Promise<KnResult>;
  knowledgePickBinary(): Promise<KnResult>;
  knowledgeLens(id?: unknown, folder?: unknown, workspace?: unknown): Promise<KnLensInfo>;
  knowledgeDownloadBinary(): Promise<KnResult>;
  knowledgeRestart(): Promise<unknown>;
  getKnowledgeBinary(): Promise<KnowledgeBinaryAnswer | null>;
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
  createSchedule(spec?: unknown): Promise<{ error?: string } | null | undefined>;
  updateSchedule(id?: unknown, patch?: unknown): Promise<{ error?: string } | null | undefined>;
  deleteSchedule(id?: unknown): Promise<{ error?: string } | null | undefined>;
  resolveScheduleLaunch(id?: unknown): Promise<ScheduleLaunch | null | undefined>;
  getScheduleContext(spec?: unknown): Promise<ScheduleContext>;
  testScheduleCheck(spec?: unknown): Promise<ScheduleCheckAnswer>;
  onScheduleDue(callback: (launch: ScheduleLaunch) => void): Unsubscribe;
  createTrack(projectId?: unknown, spec?: unknown): Promise<{ error?: string; track: { id: string } }>;
  updateTrack(id?: unknown, patch?: unknown): Promise<{ error?: string } | undefined>;
  deleteTrack(id?: unknown, options?: unknown): Promise<{ error?: string; sessionIds?: string[]; formerTrackName?: string | null } | undefined>;
  openExternal(url?: unknown): Promise<unknown>;
  openPath(target?: unknown): Promise<{ error?: string } | null | undefined>;
  revealFile(filePath?: unknown): Promise<{ ok?: boolean; error?: string } | null | undefined>;
  reportPageError(entry?: unknown): void;
  writeClipboard(text?: unknown): Promise<unknown>;
  openWebWindow(url?: unknown, title?: unknown): Promise<unknown>;
  openCommandsWindow(info?: unknown): Promise<unknown>;
  insertInChat(sessionId?: unknown, text?: unknown, kind?: unknown): Promise<boolean>;
  answerChatInsert(id?: unknown, taken?: unknown): Promise<unknown>;
  onChatInsertRequest(callback: (request: { id: number; sessionId: string; text: string; kind: 'command' | 'text' | 'said' }) => void): Unsubscribe;
  sendInput(id?: unknown, data?: unknown): void;
  resizeTerminal(id?: unknown, cols?: unknown, rows?: unknown): void;
  closeTerminal(id?: unknown): void;
  sendTaskInput(projectPath?: unknown, label?: unknown, data?: unknown): void;
  resizeTask(projectPath?: unknown, label?: unknown, cols?: unknown, rows?: unknown): void;
  onTerminalData(callback: (sessionId: string, data: string) => void): Unsubscribe;
  onSessionDetected(callback: (tempId: string, realId: string) => void): Unsubscribe;
  onProcessExited(callback: (sessionId: string, exitCode: number | null, signal: string | null | undefined, userStopped: boolean) => void): Unsubscribe;
  onTerminalNotification(callback: (sessionId: string, message: string, kind: unknown) => void): Unsubscribe;
  onCliBusyState(callback: (sessionId: string, busy: boolean) => void): Unsubscribe;
  onCliSubagentState(callback: (sessionId: string, running: boolean) => void): Unsubscribe;
  onSessionContext(callback: (sessionId: string, context: ContextUsage | null) => void): Unsubscribe;
  onSessionQuiet(callback: (sessionId: string, quiet: SessionQuiet | null) => void): Unsubscribe;
  onSessionForked(callback: (oldId: string, newId: string) => void): Unsubscribe;
  onRemoteAccessStatus(callback: (status: RemoteStatus) => void): Unsubscribe;
  onWindowVisibility(callback: (visible: boolean) => void): Unsubscribe;
  onRemoteViewing(callback: (sessionIds: string[]) => void): Unsubscribe;
  onRemoteMarkRead(callback: (sessionId: string, read: unknown) => void): Unsubscribe;
  publishSessionNotices(notices?: unknown): void;
  setFrontSession(sessionId?: unknown): void;
  onOpenSessionAlert(callback: (sessionId: string) => void): Unsubscribe;
  onStatusUpdate(callback: (text: string, type: unknown) => void): Unsubscribe;
  onTaskOutput(callback: (projectPath: string, label: string, data: string) => void): Unsubscribe;
  onTaskStateChanged(callback: (run: TaskRun) => void): Unsubscribe;
  onProjectTasksChanged(callback: (projectPath: string) => void): Unsubscribe;
  getAppVersion(): Promise<string>;
  onMcpOpenDiff(callback: (sessionId: string, diffId: string, data: McpDiffData) => void): Unsubscribe;
  onMcpOpenFile(callback: (sessionId: string, data: FileReadAnswer & { filePath: string; line?: number; column?: number }) => void): Unsubscribe;
  onMcpCloseAllDiffs(callback: (sessionId: string) => void): Unsubscribe;
  onMcpCloseTab(callback: (sessionId: string, diffId: string) => void): Unsubscribe;
  onMcpDiffResolved(callback: (sessionId: string, diffId: string, action: unknown) => void): Unsubscribe;
  mcpDiffResponse(sessionId?: unknown, diffId?: unknown, action?: unknown, editedContent?: unknown): Promise<boolean | undefined>;
  readFileForPanel(filePath?: unknown): Promise<FileReadAnswer | null | undefined>;
  getFileChangeBase(filePath?: unknown): Promise<unknown>;
  lspOpen(filePath?: unknown): Promise<LspOpenAnswer | null>;
  lspSend(sessionId?: unknown, message?: unknown): void;
  lspClose(sessionId?: unknown): Promise<unknown>;
  lspRestart(sessionId?: unknown): Promise<unknown>;
  onLspMessage(callback: (sessionId: unknown, message: unknown) => void): Unsubscribe;
  onLspState(callback: (sessionId: string, state: { state: string; message?: string; label?: string | null }) => void): Unsubscribe;
  lspProjectServers(projectId?: unknown): Promise<LanguageServerRow[] | { error?: string }>;
  setProjectLspServer(projectId?: unknown, serverId?: unknown, on?: unknown): Promise<{ error?: string } | null>;
  lspDetect(projectId?: unknown): Promise<LanguageServerRow[] | { error?: string }>;
  getLanguageServers(): Promise<boolean>;
  setLanguageServers(on?: unknown): Promise<unknown>;
  onLanguageServersChanged(callback: (on: unknown) => void): Unsubscribe;
  lspApplyEdits(fileEdits?: unknown, options?: unknown): Promise<{ error?: string } | null | undefined>;
  editorFindDefinition(filePath?: unknown, word?: unknown): Promise<DefinitionAnswer | null>;
  editorFindUsages(filePath?: unknown, at?: unknown): Promise<PlacesAnswer | null>;
  editorFindRelatives(filePath?: unknown, at?: unknown, relation?: unknown): Promise<PlacesAnswer | null>;
  editorUsageCounts(filePath?: unknown): Promise<UsageCountsAnswer | null>;
  editorFormat(request?: unknown): Promise<{ formatted?: string; unsupported?: boolean; ignored?: boolean; error?: string; message?: string } | null>;
  openFileExternally(filePath?: unknown, projectRoot?: unknown): Promise<{ ok?: boolean; error?: string } | null | undefined>;
  shareFile(filePath?: unknown): Promise<unknown>;
  resolveTerminalFiles(references?: unknown, context?: unknown): Promise<(TerminalFileTarget | null | undefined)[] | null | undefined>;
  resolveDocumentLink(reference?: unknown, fromFile?: unknown): Promise<unknown>;
  improvePrompt(sessionId?: unknown, prompt?: unknown, options?: unknown): Promise<{ ok?: boolean; text?: string; engine?: string; ms?: number; cancelled?: boolean; error?: string } | null>;
  cancelPromptImprovement(sessionId?: unknown): Promise<unknown>;
  getPromptImproverSettings(): Promise<ImproverInfoAnswer>;
  setPromptImproverSettings(changes?: unknown): Promise<ImproverSavedAnswer | null>;
  onPromptImproverSettingsChanged(callback: (settings: ImproverSettingsAnswer) => void): Unsubscribe;
  openPromptImproverWindow(state?: unknown): Promise<{ ok?: boolean; error?: string } | null>;
  getPromptImproverWindowState(token?: unknown): Promise<ImproverState | null>;
  applyPromptImprovement(request?: unknown): Promise<{ ok: boolean; error?: string } | null>;
  onPromptImproverApplyRequest(callback: (request: (ApplyRequest & { id?: string }) | null) => void): Unsubscribe;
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
  listDrafts(): Promise<DraftAnswer[] | null>;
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
  onKnowledgeChanged(callback: (payload?: { reason?: string }) => void): Unsubscribe;
  onHarnessesChanged(callback: () => void): Unsubscribe;
  onProjectsChanged(callback: (reason: unknown) => void): Unsubscribe;
  /** The path of a file dropped or picked in the page (webUtils.getPathForFile). */
  getPathForFile(file: unknown): string;
  /** Saves a file that has no path of its own (a pasted image) for a session; answers where it is. */
  savePastedAttachment(sessionId: string, name: string, bytes: Uint8Array): Promise<{ ok: true; path: string } | { ok: false; error: string }>;
  readonly platform: string;
  readonly licenseDocuments: LicenseDocumentsApi;
}

/** A CLI's usage: the rows the usage API describes, or the flat 5-hour keys; `_error` when it could not be read. */
export interface UsageAnswer {
  limits?: { kind?: string; label?: string; percent: number; reset?: string; runtime?: string; short?: string; model?: string }[];
  session?: number;
  sessionReset?: string;
  /** Codex says its account has no quota left. */
  limitReached?: boolean;
  _error?: boolean;
  _rateLimited?: boolean;
  message?: string;
}

/** What refresh-stats answers: the statistics read again, or why not, and Claude's usage. */
export type RefreshStatsAnswer = { stats?: Stats | null; statsError?: string; usage?: Usage } | null | undefined;

/** What read-session-tail, -entries and -before answer: SessionRead, its entries unread here. */
export type SessionReadAnswer = Omit<SessionRead, 'entries'> & { entries?: unknown[] };

/** The environment files of a folder, and those a new worktree copies unless told otherwise. */
export interface EnvFilesAnswer { files?: string[]; defaults?: string[] }

export interface CreateProjectAnswer { error?: string; project?: { id?: string }; errors?: string[] }
