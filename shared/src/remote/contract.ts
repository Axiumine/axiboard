// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a paired phone may call on the desktop: every method of the whitelist
// (allow() in remote-api.js and the remote-* modules), with its positional
// parameters as the desktop checks them and what it answers (JSON: undefined
// comes as null). `unknown` is an answer not described yet.
//
// The rule: additive only. A method is never renamed or removed, and a change
// an older phone could not follow gets a new method name; PROTOCOL_VERSION
// stays 1 (hello.ts). The desktop still checks parameters with its own
// combinators: a desktop test compares this list with them.

import type { ConflictsAnswer, ConflictsAsk, ResolveAnswer, ResolveAsk } from './dto-conflicts';
import type { OverlapAsk, OverlapsAnswer, PullRequestTextsAnswer } from './dto-pulls';
import type { SquadPresets, SquadRequest, SquadStarted } from './dto-squad';
import type { DeviceAgentSetupChanges } from './dto-agent-setup';
import type { ClaudeAccountsAnswer, Confirmation, Folder, PlanChange, PlanChangesAnswer, Project, ProjectPlan, ScheduleCalendarDay, ScheduleCheckAnswer, ScheduleCondition } from './dto';
import type {
  CachesAnswer,
  DeploymentsAnswer,
  DispatchAnswer,
  EditAnswer as ActionsEditAnswer,
  FileAnswer,
  JobAnswer,
  LogAnswer as ActionsLogAnswer,
  OwnerActionResult,
  PendingJobsAnswer,
  ProcessUsage,
  ProjectDiskUsage,
  ProjectTasksAnswer,
  RefsAnswer,
  RunAnswer,
  RunnersAnswer,
  RunsAnswer,
  TaskRunAnswer,
  WorkflowsAnswer,
} from './dto-actions';
import type { CreatedProject, DetachResult, FileChunk, FolderFilesListing, FolderListing, Harness, LocatedFile, OkAnswer, ProjectDirectoryListing, ProjectFile, ProjectIcon, ReplaceResult, SavedAttachment, SearchResult, SessionAlert, SessionRead, UploadAnswer } from './dto-files';
import type {
  Branches,
  CommitDetail,
  CommitStagedResult,
  DiscardResult,
  EnvFilesState,
  FileDiff,
  FileDiffBetween,
  FileTimelineDiff,
  GitGraphActionResult,
  GitInfo,
  GitRemotes,
  GraphData,
  IgnoreResult,
  MergedList,
  ProjectGitStatus,
  PrunePreview,
  PruneResult,
  PullBranchResult,
  ReadEditFileResult,
  RemoveResult,
  SaveEditFileResult,
  SideDiff,
  SuggestedWorktreePath,
  Timeline,
  FolderGitAnswer,
  FolderRepositories,
  WorktreeChanges,
  WorktreeEnvFiles,
  WorktreeListing,
  WorktreeMoveResult,
  WorktreeSettingsResult,
} from './dto-git';
import type * as Git from './dto-git';
import type { ForgesAnswer } from './dto-issues';
import type {
  ActionAnswer,
  BranchesAnswer,
  CandidatesAnswer,
  ChecksAnswer,
  CommitFilesAnswer,
  FileDiffAnswer,
  CommitsAnswer,
  ConversationAnswer,
  EditAnswer as ReviewEditAnswer,
  FilesAnswer,
  ImproveResult,
  KnowledgeStatus,
  LogAnswer as ReviewLogAnswer,
  MarkdownAnswer,
  OpenListing,
  PageListing,
  PromptImproverInfo,
  ViewedAnswer,
  KnowledgeProgram,
} from './dto-review';
import type { CommandCatalog } from '../command-catalog-model';
import type { DiskFolderAnswer } from '../disk-tree';
import type { GraphState, GraphUsage, GraphsDeleted } from '../graph-groups';
import type { NotificationBox, NotificationChange, NotificationPage } from '../notifications-model';
import type { Plan } from '../plans-list-model';
import type { PromptImproverSettings } from '../prompt-improver-model';
import type { ScheduleFields } from './dto-schedules';
import type { FoundSessions } from '../list-search';
import type { Maybe } from './maybe';
import type { ForgeMethods } from './contract-forges';
import type { ComputerMethods } from './contract-computer';
import type { FilesPageMethods } from './contract-files';
import type { AgentMethods } from './contract-agents';
import { REMOTE_METHODS } from './method-names';

/** Each method, by its wire name: its parameters and its answer. */
type CoreMethods = {
  // remote-api.js
  'add-project-file-bytes': { params: [p1: string, p2: string, p3: string]; result: unknown };
  'append-plan-item': { params: [p1: string, p2: 'plan' | 'todos', p3: string]; result: unknown };
  'apply-plan-ops': { params: [p1: string, p2: PlanChange[]]; result: PlanChangesAnswer };
  'archive-session': { params: [p1: string, p2: number]; result: unknown };
  'attach-project-folder': { params: [p1: string, p2: { path: string; mode?: 'in-place' | 'worktree' | null | undefined; branch?: string | null | undefined; copyEnv?: string[] | null | undefined }]; result: unknown };
  'attach-terminal': { params: [p1: string, p2?: number | null | undefined]; result: unknown };
  'create-folder': { params: [p1: string, p2: string]; result: { path: string } };
  'create-project': {
    params: [
      p1: {
        name: string;
        folders?: { path: string; mode?: 'in-place' | 'worktree' | null | undefined; branch?: string | null | undefined; copyEnv?: string[] | null | undefined }[] | null | undefined;
        branchName?: string | null | undefined;
        sharedBranch?: boolean | null | undefined;
        template?: string | null | undefined;
      },
    ];
    result: CreatedProject;
  };
  'create-project-entry': { params: [p1: string, p2: string, p3: string, p4: 'file' | 'folder']; result: { relativePath: string } };
  'create-project-env-file': { params: [p1: string, p2: string]; result: unknown };
  'create-project-file': { params: [p1: string, p2: 'plan.md' | 'plan-tracker.md' | 'todos.md' | 'memory.md' | 'note.md', p3?: string | null | undefined]; result: OkAnswer };
  'create-schedule': { params: [p1: ScheduleFields & { name: string; prompt: string; projectId?: string | null | undefined; cwd?: string | null | undefined }]; result: unknown };
  'create-track': { params: [p1: string, p2: { name: string; cwd?: string | null | undefined; cli?: string | null | undefined }]; result: unknown };
  'delete-project': { params: [p1: string]; result: unknown };
  // A folder of the lists of sessions: added (a hidden one comes back), or hidden, its files left as they are.
  'add-project': { params: [p1: string]; result: OkAnswer };
  'remove-project': { params: [p1: string]; result: OkAnswer };
  // A plan that could not be moved into the database (get-project-plan's `store` is 'files').
  'retry-plan-migration': { params: [p1: string]; result: OkAnswer };
  'delete-schedule': { params: [p1: string]; result: unknown };
  'delete-track': { params: [p1: string, p2?: { archiveSessions?: boolean } | null | undefined]; result: unknown };
  'detach-project-folder': { params: [p1: string, p2: string, p3?: { removeWorktree?: boolean; force?: boolean } | null | undefined]; result: DetachResult };
  'detach-terminal': { params: [p1: string]; result: unknown };
  'discard-project-git-files': { params: [p1: string, p2: string, p3: string[] | null]; result: DiscardResult | null };
  'duplicate-project-entry': { params: [p1: string, p2: string]; result: unknown };
  'edit-plan-item': { params: [p1: string, p2: 'plan' | 'todos', p3: number, p4: string, p5: string]; result: unknown };
  'exclude-project-env-file': { params: [p1: string, p2: string]; result: unknown };
  'fit-terminal': { params: [p1: string, p2: number, p3: number, p4?: boolean]; result: { cols: number; rows: number } };
  'get-active-sessions': { params: []; result: unknown };
  'get-active-terminals': { params: []; result: unknown };
  'get-app-version': { params: []; result: unknown };
  'get-claude-accounts': { params: [p1?: string | null | undefined]; result: ClaudeAccountsAnswer };
  // `confirm`: a folder with other files asks first, and takes `true` then.
  'add-claude-folder': { params: [p1: string, p2?: boolean]; result: { ok: boolean; id?: string; added?: boolean; error?: string; confirm?: string } };
  'forget-claude-folder': { params: [p1: string]; result: { ok: boolean; error?: string } };
  'get-codex-models': { params: []; result: unknown };
  'get-codex-usage': { params: []; result: unknown };
  'get-command-catalog': { params: [p1: string, p2?: { cli?: string; runtime?: string } | null | undefined]; result: CommandCatalog | null };
  'get-command-catalog-clis': { params: []; result: string[] };
  'get-effective-settings': { params: [p1?: string | null | undefined]; result: unknown };
  'get-file-timeline': { params: [p1: string, p2: string]; result: Timeline };
  'get-file-timeline-diff': { params: [p1: string, p2: string, p3: string | null, p4?: string | null | undefined, p5?: string | null | undefined]; result: FileTimelineDiff };
  // Of a folder of a project; `url` null without a remote that has a page.
  'get-folder-repo-url': { params: [p1: string]; result: { ok?: boolean; url?: string | null; error?: string } };
  'get-harnesses': { params: []; result: Harness[] };
  // A file of the computer picked from the device (remote-folder-files.ts): what a folder holds, and the file added to the Files tab.
  'list-folder-files': { params: [p1?: string | null, p2?: boolean | null]; result: FolderFilesListing | { error: string } };
  'adopt-plan': { params: [p1: string, p2: string, p3?: { dir?: string }]; result: { ok?: boolean; error?: string; phases?: number } };
  'get-plans': { params: []; result: Plan[] };
  'get-project-forges': { params: [p1: string, p2?: Maybe<{ fresh?: Maybe<boolean> }>]; result: ForgesAnswer };
  'get-project-git-diff': { params: [p1: string, p2: string, p3: string, p4?: 'unstaged' | 'staged' | null | undefined]; result: SideDiff };
  'get-project-git-info': { params: [p1: string]; result: GitInfo };
  'get-project-git-status': { params: [p1: string, p2?: object | null | undefined]; result: ProjectGitStatus };
  'get-project-icon': { params: [p1: string]; result: ProjectIcon };
  'get-project-plan': { params: [p1: string]; result: ProjectPlan & { error?: string } };
  'get-project-tree': { params: [p1?: boolean | null | undefined]; result: { projects: Project[] } };
  'get-projects': { params: [p1?: boolean | null | undefined]; result: Folder[] };
  'get-projects-root': { params: []; result: unknown };
  'get-schedule-context': { params: [p1: { projectId?: string | null | undefined; trackId?: string | null | undefined; cwd?: string | null | undefined; cli?: string | null | undefined; agentProfileId?: string | undefined }]; result: unknown };
  'get-session-alerts': { params: []; result: SessionAlert[] };
  'get-session-last-message': { params: [p1: string]; result: unknown };
  'get-session-notices': { params: []; result: unknown };
  'get-session-previews': { params: [p1: string[]]; result: unknown };
  'get-session-states': { params: []; result: unknown };
  'get-stats': { params: [p1?: string | null | undefined]; result: unknown };
  'get-usage': { params: [p1?: string | null | undefined]; result: unknown };
  'ignore-project-git-paths': { params: [p1: string, p2: string, p3: string[], p4: boolean, p5?: string[]]; result: IgnoreResult | null };
  'remove-project-icon': { params: [p1: string]; result: OkAnswer };
  'import-project-icon': { params: [p1: string, p2: string, p3: string]; result: OkAnswer };
  'launch-session': { params: [p1: object]; result: unknown };
  'find-folder-repositories': { params: [p1: string]; result: FolderRepositories };
  'find-sessions': { params: [p1: string, p2?: { matchCase?: Maybe<boolean>; wholeWord?: Maybe<boolean>; isRegex?: Maybe<boolean> } | null | undefined]; result: FoundSessions };
  'get-folder-git-status': { params: [p1: string]; result: FolderGitAnswer };
  'list-folder-env-files': { params: [p1: string]; result: WorktreeEnvFiles };
  'list-folders': { params: [p1?: string | null | undefined, p2?: boolean | null | undefined]; result: FolderListing };
  'list-pending-diffs': { params: []; result: unknown };
  'list-project-directory': { params: [p1: string, p2: string]; result: ProjectDirectoryListing };
  'list-recent-project-files': { params: [p1: string]; result: unknown };
  'get-schedule-calendar': { params: [p1: { year: number; month: number; firstDay: number; projectId?: string | null }]; result: { days: ScheduleCalendarDay[]; skipped: number } };
  'test-schedule-check': { params: [p1: { projectId?: string | null; trackId?: string | null; cwd?: string | null; cli?: string | null; scheduleId?: string | null; condition: ScheduleCondition }]; result: ScheduleCheckAnswer };
  'list-schedules': { params: []; result: unknown };
  'list-templates': { params: []; result: unknown };
  'locate-file': { params: [p1: string, p2?: string | null | undefined]; result: LocatedFile };
  'manage-project-entry': { params: [p1: string, p2: string, p3: 'rename' | 'trash', p4?: string | null | undefined]; result: { newRelativePath?: string } };
  'answer-confirmation': { params: [p1: string, p2: boolean]; result: { ok: boolean } };
  'get-confirmations': { params: []; result: Confirmation[] };
  'accept-agent-setup': { params: [p1: string, p2: string]; result: { ok: boolean; error?: string } };
  'get-agent-setup-changes': { params: [p1: string]; result: DeviceAgentSetupChanges };
  'open-merge-queue-dashboard': { params: [p1: string, p2: { cols: number; rows: number }]; result: { id?: string; error?: string } };
  'merge-queue-dashboard-input': { params: [p1: string, p2: string]; result: unknown };
  'resize-merge-queue-dashboard': { params: [p1: string, p2: { cols: number; rows: number }]; result: unknown };
  'close-merge-queue-dashboard': { params: [p1: string]; result: unknown };
  'get-gen-ui': { params: [p1: string]; result: { title: string; source: string; sessionId: string } | null };
  'look-at-prompt': { params: [p1: string]; result: { isHidden: boolean } };
  'get-gen-ui-page': { params: []; result: { html?: string; error?: string } };
  'get-squad-presets': { params: []; result: SquadPresets };
  'read-squad-messages': { params: [p1: string]; result: { text: string } | { error: string } };
  'start-squad': { params: [p1: SquadRequest]; result: SquadStarted };
  'mark-read': { params: [p1: string]; result: unknown };
  'mark-unread': { params: [p1: string]; result: unknown };
  'mcp-diff-accept-edited': { params: [p1: string, p2: string, p3: string]; result: { ok: boolean } };
  'mcp-diff-response': { params: [p1: string, p2: string, p3: unknown]; result: { ok: boolean } };
  'paste-project-entry': { params: [p1: string, p2: string, p3: string, p4: string, p5: 'copy' | 'move']; result: unknown };
  'project-env-files': { params: [p1: string]; result: EnvFilesState & { error?: string } };
  'read-project-file': { params: [p1: string, p2: string]; result: ProjectFile };
  'read-project-file-chunk': { params: [p1: string, p2: string, p3: number]; result: FileChunk };
  'read-project-git-edit-file': { params: [p1: string, p2: string, p3: string]; result: ReadEditFileResult | null };
  'read-session-before': { params: [p1: string, p2: number, p3: number]; result: SessionRead };
  'read-session-entries': { params: [p1: string, p2?: number | null | undefined]; result: SessionRead };
  'read-session-tail': { params: [p1: string, p2: number]; result: SessionRead };
  /** The statistics worked out again, or why not, with the account's usage. */
  'refresh-stats': { params: [p1?: string | null | undefined]; result: { stats?: unknown; statsError?: string | null; usage?: unknown } | null };
  'rename-session': { params: [p1: string, p2?: string | null | undefined]; result: unknown };
  'replace-in-project-files': {
    params: [
      p1: string,
      p2: {
        query: string;
        isRegex?: boolean | null | undefined;
        matchCase?: boolean | null | undefined;
        wholeWord?: boolean | null | undefined;
        include?: string | null | undefined;
        exclude?: string | null | undefined;
        includeIgnored?: boolean | null | undefined;
        replace: string;
        files: { path: string; matches?: { line: number; column: number; length?: number; text: string }[] | null | undefined }[];
      },
    ];
    result: ReplaceResult;
  };
  'resolve-schedule-launch': { params: [p1: string]; result: unknown };
  'run-schedule': { params: [p1: string]; result: unknown };
  'save-project-brief': { params: [p1: string, p2: string]; result: unknown };
  'save-project-file': { params: [p1: string, p2: string, p3: string, p4?: string | null | undefined]; result: unknown };
  'save-project-git-edit-file': { params: [p1: string, p2: string, p3: string, p4: string, p5?: string | null | undefined]; result: SaveEditFileResult | null };
  'save-session-attachment': { params: [p1: string, p2: string, p3: string]; result: SavedAttachment };
  search: { params: [p1: string, p2: string, p3?: boolean | null | undefined]; result: unknown };
  'search-project-files': {
    params: [
      p1: string,
      p2: { query: string; isRegex?: boolean | null | undefined; matchCase?: boolean | null | undefined; wholeWord?: boolean | null | undefined; include?: string | null | undefined; exclude?: string | null | undefined; includeIgnored?: boolean | null | undefined; maxResults?: number | null | undefined },
    ];
    result: SearchResult;
  };
  'search-session-ids': { params: [p1: string, p2?: string[] | null | undefined]; result: string[] };
  'search-sessions': { params: [p1: string, p2?: { which?: 'first' | 'last' | 'all'; n?: number } | null | undefined]; result: unknown };
  'set-pinned-order': { params: [p1: string[]]; result: unknown };
  'set-plan-item': { params: [p1: string, p2: 'plan' | 'todos', p3: number, p4: boolean, p5: string]; result: unknown };
  'set-session-assignment': { params: [p1: string, p2?: string | null | undefined, p3?: string | null | undefined]; result: unknown };
  'set-starred-order': { params: [p1: string[]]; result: unknown };
  'set-viewing': { params: [p1?: string | null | undefined]; result: unknown };
  'stage-project-git-files': { params: [p1: string, p2: string, p3: string[] | null, p4: boolean]; result: unknown };
  'stage-project-git-lines': { params: [p1: string, p2: string, p3: string, p4: 'unstaged' | 'staged', p5: string, p6: number[]]; result: unknown };
  'stop-session': { params: [p1: string]; result: unknown };
  'terminal-input': { params: [p1: string, p2: string]; result: unknown };
  'toggle-star': { params: [p1: string]; result: unknown };
  'trash-project-entries': { params: [p1: string, p2: string[]]; result: unknown };
  'unfit-terminal': { params: [p1: string]; result: { cols: number; rows: number } | null };
  'update-project': {
    params: [p1: string, p2: { name?: string; status?: 'active' | 'done'; sharedBranch?: boolean; branchName?: string | null | undefined; defaultCwd?: string | null | undefined; claudeConfigDir?: string | null | undefined; snoozedUntil?: string | null | undefined; starred?: boolean }];
    result: unknown;
  };
  'update-schedule': { params: [p1: string, p2: ScheduleFields]; result: unknown };
  'update-track': { params: [p1: string, p2: { name?: string; cwd?: string | null | undefined; cli?: string | null | undefined; status?: 'active' | 'done'; sortOrder?: number }]; result: unknown };
  'upload-project-file-chunk': { params: [p1: string, p2: string, p3: string, p4: { upload: string; offset: number; base64?: string | null | undefined; last?: boolean | null | undefined; conflict?: 'replace' | 'keep-both' | null | undefined; abort?: boolean | null | undefined }]; result: UploadAnswer };
  // remote-git-graph.js
  'cancel-git-graph-action': { params: [p1: string, p2: string, p3?: string | null | undefined]; result: unknown };
  'clear-git-graph-avatar-cache': { params: []; result: unknown };
  'commit-project-git-staged': { params: [p1: string, p2: string, p3: string, p4: string]; result: CommitStagedResult };
  'create-git-graph-archive': { params: [p1: string, p2: string, p3: { ref: string; refType: 'hash' | 'branch' | 'tag' | 'remote-branch'; remote?: string | null | undefined; format: 'zip' | 'tar'; suggestedName?: string | null | undefined }]; result: Git.ArchiveAnswer };
  'export-git-graph-repo-config': { params: [p1: string, p2: string]; result: Git.ExportConfigAnswer };
  'get-git-graph-avatar-url': { params: [p1: string, p2: string, p3: string]; result: unknown };
  'get-git-graph-commit-detail': { params: [p1: string, p2: string, p3: string]; result: CommitDetail };
  'get-git-graph-compare-detail': { params: [p1: string, p2: string, p3: string, p4?: string | null | undefined]; result: Git.CompareDetail };
  'get-git-graph-file-at-revision': { params: [p1: string, p2: string, p3: string, p4: string]; result: Git.FileAtRevision };
  'get-git-graph-file-diff-between': { params: [p1: string, p2: string, p3: string, p4: string | null | undefined, p5: string]; result: FileDiffBetween };
  'get-git-graph-global-preferences': { params: []; result: Git.GraphPreferencesAnswer };
  'get-git-graph-remotes': { params: [p1: string, p2: string]; result: GitRemotes };
  'get-git-graph-repo-config': { params: [p1: string, p2: string]; result: Git.RepoConfigAnswer };
  'get-git-graph-tag-details': { params: [p1: string, p2: string, p3: string]; result: Git.TagDetailsAnswer };
  'get-git-graph-user-details': { params: [p1: string, p2: string]; result: Git.UserDetailsAnswer };
  'init-project-folder-git': { params: [p1: string]; result: { ok?: boolean; error?: string; path?: string } };
  'get-project-git-commit-message': { params: [p1: string, p2: string]; result: { ok?: boolean; error?: string; empty?: boolean; message?: string } };
  'pull-project-git-branch': { params: [p1: string, p2: string, p3: string]; result: PullBranchResult };
  'get-project-git-graph': {
    params: [
      p1: string,
      p2: string,
      p3?: { limit?: number; skip?: number; order?: unknown; branches?: 'all' | unknown[]; tags?: unknown[]; showRemote?: boolean; showTags?: boolean; includeReflogCommits?: boolean; firstParentOnly?: boolean; refsUnchanged?: boolean; showStashes?: boolean; showUncommittedChanges?: boolean } | null | undefined,
    ];
    result: GraphData;
  };
  'run-git-graph-action': { params: [p1: string, p2: string, p3: unknown, p4: object]; result: GitGraphActionResult };
  'read-git-graph-avatar': { params: [p1: string, p2: string, p3: string]; result: Git.AvatarPicture };
  'set-git-graph-avatars-gitlab-host': { params: [p1: string, p2: string, p3: string]; result: unknown };
  'set-git-graph-global-preferences': { params: [p1: object]; result: unknown };
  'set-git-graph-repo-config': { params: [p1: string, p2: string, p3: object]; result: unknown };
  'trust-git-graph-repo-config': { params: [p1: string, p2: string, p3: boolean]; result: unknown };
  // remote-notifications.ts
  'delete-all-notifications': { params: [p1: NotificationBox, p2: number, p3?: boolean | null]; result: NotificationChange };
  'delete-notifications': { params: [p1: number[]]; result: NotificationChange };
  'get-notifications': { params: [p1: NotificationBox, p2?: { lastAt: number; id: number } | null | undefined, p3?: boolean | null]; result: NotificationPage };
  'move-all-notifications': { params: [p1: NotificationBox, p2: NotificationBox, p3: number, p4?: boolean | null]; result: NotificationChange };
  'move-notifications': { params: [p1: number[], p2: NotificationBox]; result: NotificationChange };
  // remote-prompt-improver.js
  'cancel-prompt-improvement': { params: [p1: string]; result: unknown };
  'get-prompt-improver-settings': { params: []; result: PromptImproverInfo };
  'improve-prompt': { params: [p1: string, p2: string, p3?: { mode?: unknown; runtime?: unknown } | null | undefined]; result: ImproveResult };
  'set-prompt-improver-settings': { params: [p1: { enabled?: boolean; confirm?: boolean; engine?: unknown; context?: unknown; recentTurns?: number; timeoutSec?: number; models?: { claude?: string; codex?: string; opencode?: string }; template?: unknown }]; result: { ok: true; settings: PromptImproverSettings } };
  // remote-actions.js
  'edit-actions': { params: [p1: string, p2: string, p3: object]; result: ActionsEditAnswer };
  'get-actions-caches': {
    params: [
      p1: string,
      p2: string,
      p3?: { remote?: string | null | undefined; ref?: string | null | undefined; key?: string | null | undefined; sort?: 'last_accessed_at' | 'created_at' | 'size_in_bytes' | null | undefined; direction?: 'asc' | 'desc' | null | undefined; page?: number | null | undefined } | null | undefined,
    ];
    result: CachesAnswer;
  };
  'get-actions-deployments': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined; environment?: string | null | undefined; after?: string | null | undefined; maxAge?: Maybe<number> } | null | undefined]; result: DeploymentsAnswer };
  'get-actions-dispatch-form': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; workflowId: number | string; ref?: string | null | undefined }]; result: DispatchAnswer };
  'get-actions-job': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; jobId: number }]; result: JobAnswer };
  'get-actions-job-log': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; jobId: number }]; result: unknown };
  'get-actions-pending': { params: [p1: string, p2: string, p3?: { remote?: string | null } | null]; result: PendingJobsAnswer };
  'get-actions-refs': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined; query?: string | null | undefined } | null | undefined]; result: RefsAnswer };
  'get-actions-run': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; runId: number; attempt?: number | null | undefined }]; result: RunAnswer };
  'get-actions-runners': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined } | null | undefined]; result: RunnersAnswer };
  'get-actions-runs': {
    params: [p1: string, p2: string, p3?: { remote?: string | null | undefined; workflowId?: number | string | null | undefined; page?: number | null | undefined; perPage?: number | null | undefined; query?: string | null | undefined; maxAge?: Maybe<number> } | null | undefined];
    result: RunsAnswer;
  };
  'get-actions-step-log': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; jobId: number; step: number }]; result: ActionsLogAnswer };
  'get-actions-workflow-file': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; path: string; ref: string }]; result: FileAnswer };
  'get-actions-workflows': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined } | null | undefined]; result: WorkflowsAnswer };
  // remote-pull-requests.js
  'edit-pull-request': { params: [p1: string, p2: string, p3: object]; result: ReviewEditAnswer };
  'get-overlapping-pulls': { params: [p1: string, p2: string, p3: OverlapAsk]; result: OverlapsAnswer };
  'get-pull-conflicts': { params: [p1: string, p2: string, p3: ConflictsAsk]; result: ConflictsAnswer };
  'get-pull-request-branches': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined; query?: string | null | undefined } | null | undefined]; result: BranchesAnswer };
  'get-pull-request-candidates': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; kind: 'labels' | 'users'; query?: string | null | undefined }]; result: CandidatesAnswer };
  'get-pull-request-checks': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number }]; result: ChecksAnswer };
  'get-pull-request-commit-files': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; sha: string }]; result: CommitFilesAnswer };
  'get-pull-request-commits': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number }]; result: CommitsAnswer };
  'get-pull-request-conversation': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number; after?: string | null | undefined }]; result: ConversationAnswer };
  'get-pull-request-file-diff': { params: [p1: string, p2: string, p3: { remote?: string | null; number?: number; sha?: string; path: string; oldPath?: string | null; status?: 'added' | 'deleted' | 'modified' | 'renamed' }]; result: FileDiffAnswer };
  'get-pull-request-files': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number }]; result: FilesAnswer };
  'get-pull-request-job-log': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; jobId: number }]; result: ReviewLogAnswer };
  'get-pull-request-texts': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; numbers: number[] }]; result: PullRequestTextsAnswer };
  'get-pull-request-viewed': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number }]; result: ViewedAnswer };
  'get-pull-requests': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined; maxAge?: Maybe<number> } | null | undefined]; result: OpenListing };
  'get-pull-requests-page': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; states: ('CLOSED' | 'MERGED')[]; first?: number | null | undefined; after?: string | null | undefined }]; result: PageListing };
  'render-pull-request-markdown': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; text: string }]; result: MarkdownAnswer };
  'resolve-pull-conflicts': { params: [p1: string, p2: string, p3: ResolveAsk]; result: ResolveAnswer };
  'run-pull-request-action': {
    params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number; action: 'merge' | 'draft' | 'ready' | 'close' | 'reopen'; method?: 'merge' | 'squash' | 'rebase' | null | undefined; deleteBranch?: boolean | null | undefined; headOid?: string | null | undefined }];
    result: ActionAnswer;
  };
  // remote-process-usage.js
  'delete-graphs': { params: [p1: GraphState, p2: string[]]; result: GraphsDeleted };
  'force-stop-owner': { params: [p1: unknown]; result: OwnerActionResult };
  'get-disk-folder-children': { params: [p1: string, p2?: boolean | null | undefined, p3?: number | null | undefined]; result: DiskFolderAnswer };
  'get-graph-usage': { params: [p1?: boolean | null | undefined]; result: GraphUsage };
  'get-process-usage': { params: []; result: ProcessUsage };
  'get-project-disk-usage': { params: [p1: boolean]; result: ProjectDiskUsage };
  'kill-owned-process': { params: [p1: unknown, p2: number, p3: boolean]; result: OwnerActionResult };
  'reindex-graph': { params: [p1: string]; result: { ok: boolean; error?: string } };
  'stop-owner': { params: [p1: unknown]; result: OwnerActionResult };
  // remote-knowledge.js
  'get-knowledge-settings': { params: [p1: string]; result: unknown };
  'get-knowledge-status': { params: [p1: string]; result: KnowledgeStatus };
  'knowledge-adr': { params: [p1: string, p2: string, p3?: { mode?: 'outline' | 'get' | 'update' | 'set_sections'; content?: string; section_updates?: object; section_limit?: number; section_offset?: number } | null | undefined]; result: { content?: string } };
  'knowledge-compare': { params: [p1: string, p2: string, p3: string, p4?: { limit?: number; scan_limit?: number } | null | undefined]; result: unknown };
  'knowledge-delete-index': { params: [p1: string, p2: string]; result: unknown };
  'knowledge-delete-inner-graph': { params: [p1: string, p2: string, p3: string]; result: unknown };
  'knowledge-download-binary': { params: []; result: { error?: string; already?: boolean } };
  /** CBM's installer for the agents: `dryRun` answers what it would change, without changing it. */
  'knowledge-install-agents': { params: [p1: { dryRun: boolean }]; result: { ok?: boolean; output?: string; error?: string | null } };
  'knowledge-restart': { params: []; result: { error?: string } };
  'list-knowledge-programs': { params: []; result: { programs: KnowledgeProgram[] } };
  /** One of the programs listed; '' is the default again. */
  'use-knowledge-program': { params: [p1: string]; result: { error?: string } };
  /** Any program of the computer, by its path: refused when it does not say a version as codebase-memory-mcp does. */
  'use-knowledge-program-file': { params: [p1: string]; result: { error?: string } };
  'knowledge-index': { params: [p1: string, p2: string, p3?: { mode?: 'full' | 'moderate' | 'fast' } | null | undefined]; result: unknown };
  'knowledge-index-all': { params: [p1: string, p2?: { mode?: 'full' | 'moderate' | 'fast' } | null | undefined]; result: unknown };
  'knowledge-ingest-traces': { params: [p1: string, p2: string, p3: { traces: object[]; label?: string }]; result: unknown };
  'knowledge-link-cross-repo': { params: [p1: string]; result: unknown };
  'knowledge-modules': { params: [p1: string, p2: string]; result: unknown };
  'knowledge-prompt': { params: [p1: string, p2: string, p3: 'explore_codebase' | 'review_change_impact', p4?: { question?: string; change?: string; base_branch?: string } | null | undefined]; result: unknown };
  'knowledge-query': { params: [p1: string, p2: string, p3: 'search_graph' | 'search_code' | 'trace_path' | 'get_code_snippet' | 'get_file_outline' | 'get_graph_schema' | 'get_architecture' | 'query_graph' | 'detect_changes' | 'index_status' | 'check_index_coverage', p4?: object | null | undefined]; result: unknown };
  'set-knowledge-settings': { params: [p1: string, p2: { enabled?: boolean; mode?: 'full' | 'moderate' | 'fast'; toolProfile?: 'all' | 'analysis' | 'scout'; crossRepo?: boolean; autoRefresh?: boolean; share?: object; savedQueries?: { name?: string; query: string }[] }]; result: unknown };
  // remote-worktrees.js
  'get-project-worktrees': { params: [p1: string]; result: WorktreeListing };
  'get-worktree-settings': { params: [p1: string]; result: unknown };
  'list-env-files': { params: [p1: string, p2: string]; result: WorktreeEnvFiles };
  'list-worktree-branches': { params: [p1: string, p2: string]; result: Branches };
  // "Also run it in worktrees that agents create", beside the post-create command.
  'set-worktree-agent-hook': { params: [p1: string, p2: { postCreateForAgents: boolean }]; result: WorktreeSettingsResult };
  'set-worktree-settings': {
    params: [
      p1: string,
      p2: {
        pathTemplate?: string;
        copyPatterns?: string[];
        copyIgnores?: string[];
        postCreateCmd?: string;
        preRemoveCmd?: string;
        startAfterCreate?: 'none' | 'claude' | 'codex' | 'opencode' | 'terminal';
        sortOrder?: 'default' | 'modifiedDesc' | 'modifiedAsc' | 'createdDesc' | 'createdAsc' | 'nameAsc' | 'nameDesc' | 'changesFirst';
        collapsedGroups?: string[];
      },
    ];
    result: WorktreeSettingsResult;
  };
  'suggest-worktree-path': { params: [p1: string, p2: string, p3: string]; result: SuggestedWorktreePath };
  'worktree-attach': { params: [p1: string, p2: string]; result: unknown };
  'worktree-changes': { params: [p1: string, p2: string]; result: WorktreeChanges };
  'worktree-create': {
    params: [
      p1: string,
      p2: { repoPath: string; mode: 'new' | 'existing' | 'remote' | 'detached'; branch?: string | null | undefined; startPoint?: string | null | undefined; remoteBranch?: string | null | undefined; path?: string | null | undefined; attach?: boolean | null | undefined; copyEnv?: string[] | null | undefined },
    ];
    result: Git.CreatedWorktree;
  };
  'worktree-delete-branch': { params: [p1: string, p2: string, p3: string, p4?: { force?: boolean } | null | undefined]; result: unknown };
  'worktree-detach': { params: [p1: string, p2: string]; result: unknown };
  'worktree-file-diff': { params: [p1: string, p2: string, p3: string]; result: FileDiff };
  'worktree-lock': { params: [p1: string, p2: string, p3?: string | null | undefined]; result: unknown };
  'worktree-merged': { params: [p1: string, p2: string, p3: string]; result: MergedList };
  'worktree-move': { params: [p1: string, p2: string, p3: string]; result: WorktreeMoveResult };
  'worktree-prune': { params: [p1: string, p2: string, p3?: { detachStale?: boolean } | null | undefined]; result: PruneResult };
  'worktree-prune-preview': { params: [p1: string, p2: string]; result: PrunePreview & { error?: string } };
  'worktree-remove': { params: [p1: string, p2: string, p3?: { force?: boolean; unlock?: boolean; deleteBranch?: boolean; forceDeleteBranch?: boolean; skipPreRemove?: boolean } | null | undefined]; result: RemoveResult };
  'worktree-repair': { params: [p1: string, p2: string, p3?: string[] | null | undefined]; result: unknown };
  'worktree-run-post-create': { params: [p1: string, p2: string]; result: unknown };
  'worktree-unlock': { params: [p1: string, p2: string]; result: unknown };
  // remote-tasks.js
  'get-task-run': { params: [p1: string, p2: string]; result: TaskRunAnswer };
  'list-project-tasks': { params: [p1: string]; result: ProjectTasksAnswer };
  // The same for a folder that sessions ran in and that is in no project; the other methods of the tasks take it too.
  'list-folder-tasks': { params: [p1: string]; result: ProjectTasksAnswer };
  'restart-task': { params: [p1: string, p2: string, p3?: number | null | undefined]; result: unknown };
  'start-task': { params: [p1: string, p2: string]; result: unknown };
  'stop-all-tasks': { params: [p1: string]; result: unknown };
  'stop-task': { params: [p1: string, p2: string, p3?: number | null | undefined]; result: unknown };
  'task-input': { params: [p1: string, p2: string, p3: string]; result: unknown };
};

type RemoteMethods = CoreMethods & FilesPageMethods & ForgeMethods & ComputerMethods & AgentMethods;
type RemoteMethod = keyof RemoteMethods;
type Params<M extends RemoteMethod> = RemoteMethods[M]['params'];
type Result<M extends RemoteMethod> = RemoteMethods[M]['result'];

// Every method is listed, and only methods: a type check that fails to compile while the list (method-names.ts) and the types differ.
type Listed = (typeof REMOTE_METHODS)[number];
const everyMethodListed: [RemoteMethod, Listed] extends [Listed, RemoteMethod] ? true : false = true;
void everyMethodListed; // eslint-disable-line sonarjs/void-use, @typescript-eslint/no-meaningless-void-operator -- read, so that noUnusedLocals stays quiet

export { REMOTE_METHODS };
export type { RemoteMethods, RemoteMethod, Params, Result };
