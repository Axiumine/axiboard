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

import type { ClaudeAccountsAnswer, Folder, PlanChange, PlanChangesAnswer, Project, ProjectPlan } from './dto';
import type { CachesAnswer, DeploymentsAnswer, DispatchAnswer, EditAnswer as ActionsEditAnswer, FileAnswer, JobAnswer, LogAnswer as ActionsLogAnswer, OwnerActionResult, ProcessUsage, ProjectDiskUsage, ProjectTasksAnswer, RefsAnswer, RunAnswer, RunnersAnswer, RunsAnswer, TaskRunAnswer, WorkflowsAnswer } from './dto-actions';
import type { CreatedProject, DetachResult, FileChunk, FolderListing, Harness, LocatedFile, MemoriesAnswer, OkAnswer, OpenedFilesAnswer, ProjectDirectoryListing, ProjectFile, ProjectIcon, ReplaceResult, SavedAttachment, SearchResult, SessionAlert, SessionRead, SidebarCounts, UploadAnswer } from './dto-files';
import type { Branches, CommitDetail, CommitStagedResult, DiscardResult, EnvFilesState, FileDiff, FileDiffBetween, FileTimelineDiff, GitGraphActionResult, GitInfo, GitRemotes, GraphData, IgnoreResult, MergedList, ProjectGitStatus, PrunePreview, PruneResult, PullBranchResult, ReadEditFileResult, RemoveResult, SaveEditFileResult, SideDiff, SuggestedWorktreePath, Timeline, WorktreeChanges, WorktreeEnvFiles, WorktreeListing, WorktreeMoveResult, WorktreeSettingsResult } from './dto-git';
import type { ActionAnswer, BranchesAnswer, CandidatesAnswer, ChecksAnswer, CommitFilesAnswer, CommitsAnswer, ConversationAnswer, EditAnswer as ReviewEditAnswer, FilesAnswer, GlobalSettingsInfo, ImproveResult, KnowledgeBinary, KnowledgeConfig, KnowledgeStatus, LogAnswer as ReviewLogAnswer, MarkdownAnswer, OpenListing, PageListing, PromptImproverInfo, SavedGlobalSettings, ViewedAnswer } from './dto-review';
import type { CommandCatalog } from '../command-catalog-model';
import type { DiskFolderAnswer } from '../disk-tree';
import type { GraphState, GraphUsage, GraphsDeleted } from '../graph-groups';
import type { NotificationBox, NotificationChange, NotificationPage } from '../notifications-model';
import type { Plan } from '../plans-list-model';
import type { PromptImproverSettings } from '../prompt-improver-model';

/** Each method, by its wire name: its parameters and its answer. */
type RemoteMethods = {
  // remote-api.js
  'add-project-file-bytes': { params: [p1: string, p2: string, p3: string]; result: unknown };
  'append-plan-item': { params: [p1: string, p2: 'plan' | 'todos', p3: string]; result: unknown };
  'apply-plan-ops': { params: [p1: string, p2: PlanChange[]]; result: PlanChangesAnswer };
  'archive-session': { params: [p1: string, p2: number]; result: unknown };
  'attach-project-folder': { params: [p1: string, p2: { path: string; mode?: 'in-place' | 'worktree' | null | undefined; branch?: string | null | undefined; copyEnv?: string[] | null | undefined }]; result: unknown };
  'attach-terminal': { params: [p1: string, p2?: number | null | undefined]; result: unknown };
  'create-folder': { params: [p1: string, p2: string]; result: { path: string } };
  'create-project': { params: [p1: { name: string; folders?: ({ path: string; mode?: 'in-place' | 'worktree' | null | undefined; branch?: string | null | undefined; copyEnv?: string[] | null | undefined })[] | null | undefined; branchName?: string | null | undefined; sharedBranch?: boolean | null | undefined; template?: string | null | undefined }]; result: CreatedProject };
  'create-project-entry': { params: [p1: string, p2: string, p3: string, p4: 'file' | 'folder']; result: { relativePath: string } };
  'create-project-env-file': { params: [p1: string, p2: string]; result: unknown };
  'create-project-file': { params: [p1: string, p2: 'plan.md' | 'plan-tracker.md' | 'todos.md' | 'memory.md' | 'note.md', p3?: string | null | undefined]; result: OkAnswer };
  'create-schedule': { params: [p1: { name: string; prompt: string; trackId?: string | null | undefined; every?: '15m' | '30m' | 'hour' | 'day' | 'weekdays' | 'week'; atHour?: number | null | undefined; atMinute?: number | null | undefined; weekday?: number | null | undefined; cli?: string | null | undefined; enabled?: boolean; catchUp?: boolean; sessionConfig?: object; projectId?: string | null | undefined; cwd?: string | null | undefined }]; result: unknown };
  'create-track': { params: [p1: string, p2: { name: string; cwd?: string | null | undefined; cli?: string | null | undefined }]; result: unknown };
  'delete-project': { params: [p1: string]; result: unknown };
  'delete-schedule': { params: [p1: string]; result: unknown };
  'delete-track': { params: [p1: string, p2?: { archiveSessions?: boolean } | null | undefined]; result: unknown };
  'detach-project-folder': { params: [p1: string, p2: string, p3?: { removeWorktree?: boolean; force?: boolean } | null | undefined]; result: DetachResult };
  'detach-terminal': { params: [p1: string]; result: unknown };
  'discard-project-git-files': { params: [p1: string, p2: string, p3: string]; result: DiscardResult | null };
  'duplicate-project-entry': { params: [p1: string, p2: string]; result: unknown };
  'edit-plan-item': { params: [p1: string, p2: 'plan' | 'todos', p3: number, p4: string, p5: string]; result: unknown };
  'exclude-project-env-file': { params: [p1: string, p2: string]; result: unknown };
  'fit-terminal': { params: [p1: string, p2: number, p3: number]; result: { cols: number; rows: number } };
  'get-active-sessions': { params: []; result: unknown };
  'get-active-terminals': { params: []; result: unknown };
  'get-app-version': { params: []; result: unknown };
  'get-claude-accounts': { params: [p1?: string | null | undefined]; result: ClaudeAccountsAnswer };
  'get-codex-models': { params: []; result: unknown };
  'get-codex-usage': { params: []; result: unknown };
  'get-command-catalog': { params: [p1: string, p2?: { cli?: string; runtime?: string } | null | undefined]; result: CommandCatalog | null };
  'get-command-catalog-clis': { params: []; result: string[] };
  'get-effective-settings': { params: [p1?: string | null | undefined]; result: unknown };
  'get-file-timeline': { params: [p1: string, p2: string]; result: Timeline };
  'get-file-timeline-diff': { params: [p1: string, p2: string, p3: string, p4?: string | null | undefined, p5?: string | null | undefined]; result: FileTimelineDiff };
  'get-harnesses': { params: []; result: Harness[] };
  'get-memories': { params: []; result: MemoriesAnswer };
  'get-opened-files': { params: []; result: OpenedFilesAnswer };
  'get-plans': { params: []; result: Plan[] };
  'get-project-git-diff': { params: [p1: string, p2: string, p3: string, p4?: 'unstaged' | 'staged' | null | undefined]; result: SideDiff };
  'get-project-git-info': { params: [p1: string]; result: GitInfo };
  'get-project-git-status': { params: [p1: string, p2?: object | null | undefined]; result: ProjectGitStatus };
  'get-project-icon': { params: [p1: string]; result: ProjectIcon };
  'get-project-plan': { params: [p1: string]; result: ProjectPlan & { error?: string } };
  'get-project-tree': { params: [p1?: boolean | null | undefined]; result: { projects: Project[] } };
  'get-projects': { params: [p1?: boolean | null | undefined]; result: Folder[] };
  'get-projects-root': { params: []; result: unknown };
  'get-schedule-context': { params: [p1: { projectId?: string | null | undefined; trackId?: string | null | undefined; cwd?: string | null | undefined; cli?: string | null | undefined }]; result: unknown };
  'get-session-alerts': { params: []; result: SessionAlert[] };
  'get-session-last-message': { params: [p1: string]; result: unknown };
  'get-session-notices': { params: []; result: unknown };
  'get-session-previews': { params: [p1: string[]]; result: unknown };
  'get-session-states': { params: []; result: unknown };
  'get-sidebar-counts': { params: []; result: SidebarCounts };
  'get-stats': { params: [p1?: string | null | undefined]; result: unknown };
  'get-usage': { params: [p1?: string | null | undefined]; result: unknown };
  'ignore-project-git-paths': { params: [p1: string, p2: string, p3: string[], p4: boolean]; result: IgnoreResult | null };
  'import-project-icon': { params: [p1: string, p2: string, p3: string]; result: OkAnswer };
  'launch-session': { params: [p1: object]; result: unknown };
  'list-folders': { params: [p1?: string | null | undefined, p2?: boolean | null | undefined]; result: FolderListing };
  'list-pending-diffs': { params: []; result: unknown };
  'list-project-directory': { params: [p1: string, p2: string]; result: ProjectDirectoryListing };
  'list-recent-project-files': { params: [p1: string]; result: unknown };
  'list-schedules': { params: []; result: unknown };
  'list-templates': { params: []; result: unknown };
  'locate-file': { params: [p1: string, p2?: string | null | undefined]; result: LocatedFile };
  'manage-project-entry': { params: [p1: string, p2: string, p3: 'rename' | 'trash', p4?: string | null | undefined]; result: { newRelativePath?: string } };
  'mark-read': { params: [p1: string]; result: unknown };
  'mark-unread': { params: [p1: string]; result: unknown };
  'mcp-diff-response': { params: [p1: string, p2: string, p3: unknown]; result: { ok: boolean } };
  'paste-project-entry': { params: [p1: string, p2: string, p3: string, p4: string, p5: 'copy' | 'move']; result: unknown };
  'project-env-files': { params: [p1: string]; result: EnvFilesState & { error?: string } };
  'read-listed-file': { params: [p1: string]; result: ProjectFile };
  'read-project-file': { params: [p1: string, p2: string]; result: ProjectFile };
  'read-project-file-chunk': { params: [p1: string, p2: string, p3: number]; result: FileChunk };
  'read-project-git-edit-file': { params: [p1: string, p2: string, p3: string]; result: ReadEditFileResult | null };
  'read-session-before': { params: [p1: string, p2: number, p3: number]; result: SessionRead };
  'read-session-entries': { params: [p1: string, p2?: number | null | undefined]; result: SessionRead };
  'read-session-tail': { params: [p1: string, p2: number]; result: SessionRead };
  'remove-opened-file': { params: [p1: string]; result: OpenedFilesAnswer };
  'rename-session': { params: [p1: string, p2?: string | null | undefined]; result: unknown };
  'replace-in-project-files': { params: [p1: string, p2: { query: string; isRegex?: boolean | null | undefined; matchCase?: boolean | null | undefined; wholeWord?: boolean | null | undefined; include?: string | null | undefined; exclude?: string | null | undefined; replace: string; files: ({ path: string; matches?: ({ line: number; column: number; length?: number; text: string })[] | null | undefined })[] }]; result: ReplaceResult };
  'resolve-schedule-launch': { params: [p1: string]; result: unknown };
  'run-schedule': { params: [p1: string]; result: unknown };
  'save-listed-file': { params: [p1: string, p2: string, p3?: string | null | undefined]; result: unknown };
  'save-project-brief': { params: [p1: string, p2: string]; result: unknown };
  'save-project-file': { params: [p1: string, p2: string, p3: string, p4?: string | null | undefined]; result: unknown };
  'save-project-git-edit-file': { params: [p1: string, p2: string, p3: string, p4: string, p5?: string | null | undefined]; result: SaveEditFileResult | null };
  'save-session-attachment': { params: [p1: string, p2: string, p3: string]; result: SavedAttachment };
  'search': { params: [p1: string, p2: string, p3?: boolean | null | undefined]; result: unknown };
  'search-project-files': { params: [p1: string, p2: { query: string; isRegex?: boolean | null | undefined; matchCase?: boolean | null | undefined; wholeWord?: boolean | null | undefined; include?: string | null | undefined; exclude?: string | null | undefined; maxResults?: number | null | undefined }]; result: SearchResult };
  'search-session-ids': { params: [p1: string, p2?: string[] | null | undefined]; result: string[] };
  'search-sessions': { params: [p1: string, p2?: { which?: 'first' | 'last' | 'all'; n?: number } | null | undefined]; result: unknown };
  'set-file-pinned': { params: [p1: string, p2: boolean]; result: OpenedFilesAnswer };
  'set-pinned-order': { params: [p1: string[]]; result: unknown };
  'set-plan-item': { params: [p1: string, p2: 'plan' | 'todos', p3: number, p4: boolean, p5: string]; result: unknown };
  'set-session-assignment': { params: [p1: string, p2?: string | null | undefined, p3?: string | null | undefined]; result: unknown };
  'set-starred-order': { params: [p1: string[]]; result: unknown };
  'set-viewing': { params: [p1?: string | null | undefined]; result: unknown };
  'stage-project-git-files': { params: [p1: string, p2: string, p3: string, p4: boolean]; result: unknown };
  'stage-project-git-lines': { params: [p1: string, p2: string, p3: string, p4: 'unstaged' | 'staged', p5: string, p6: number[]]; result: unknown };
  'stop-session': { params: [p1: string]; result: unknown };
  'terminal-input': { params: [p1: string, p2: string]; result: unknown };
  'toggle-star': { params: [p1: string]; result: unknown };
  'trash-project-entries': { params: [p1: string, p2: string[]]; result: unknown };
  'unfit-terminal': { params: [p1: string]; result: { cols: number; rows: number } | null };
  'update-project': { params: [p1: string, p2: { name?: string; status?: 'active' | 'done'; sharedBranch?: boolean; branchName?: string | null | undefined; defaultCwd?: string | null | undefined; claudeConfigDir?: string | null | undefined; snoozedUntil?: string | null | undefined; starred?: boolean }]; result: unknown };
  'update-schedule': { params: [p1: string, p2: { name?: string; prompt?: string; trackId?: string | null | undefined; every?: '15m' | '30m' | 'hour' | 'day' | 'weekdays' | 'week'; atHour?: number | null | undefined; atMinute?: number | null | undefined; weekday?: number | null | undefined; cli?: string | null | undefined; enabled?: boolean; catchUp?: boolean; sessionConfig?: object }]; result: unknown };
  'update-track': { params: [p1: string, p2: { name?: string; cwd?: string | null | undefined; cli?: string | null | undefined; status?: 'active' | 'done'; sortOrder?: number }]; result: unknown };
  'upload-project-file-chunk': { params: [p1: string, p2: string, p3: string, p4: { upload: string; offset: number; base64?: string | null | undefined; last?: boolean | null | undefined; conflict?: 'replace' | 'keep-both' | null | undefined; abort?: boolean | null | undefined }]; result: UploadAnswer };
  // remote-git-graph.js
  'cancel-git-graph-action': { params: [p1: string, p2: string, p3?: string | null | undefined]; result: unknown };
  'clear-git-graph-avatar-cache': { params: []; result: unknown };
  'commit-project-git-staged': { params: [p1: string, p2: string, p3: string, p4: string]; result: CommitStagedResult };
  'create-git-graph-archive': { params: [p1: string, p2: string, p3: { ref: string; refType: 'hash' | 'branch' | 'tag' | 'remote-branch'; remote?: string | null | undefined; format: 'zip' | 'tar'; suggestedName?: string | null | undefined }]; result: unknown };
  'export-git-graph-repo-config': { params: [p1: string, p2: string]; result: unknown };
  'get-git-graph-avatar-url': { params: [p1: string, p2: string, p3: string]; result: unknown };
  'get-git-graph-commit-detail': { params: [p1: string, p2: string, p3: string]; result: CommitDetail };
  'get-git-graph-compare-detail': { params: [p1: string, p2: string, p3: string, p4?: string | null | undefined]; result: unknown };
  'get-git-graph-file-at-revision': { params: [p1: string, p2: string, p3: string, p4: string]; result: unknown };
  'get-git-graph-file-diff-between': { params: [p1: string, p2: string, p3: string, p4: string | null | undefined, p5: string]; result: FileDiffBetween };
  'get-git-graph-global-preferences': { params: []; result: unknown };
  'get-git-graph-remotes': { params: [p1: string, p2: string]; result: GitRemotes };
  'get-git-graph-repo-config': { params: [p1: string, p2: string]; result: unknown };
  'get-git-graph-tag-details': { params: [p1: string, p2: string, p3: string]; result: unknown };
  'get-git-graph-user-details': { params: [p1: string, p2: string]; result: unknown };
  'pull-project-git-branch': { params: [p1: string, p2: string, p3: string]; result: PullBranchResult };
  'get-project-git-graph': { params: [p1: string, p2: string, p3?: { limit?: number; skip?: number; order?: unknown; branches?: unknown[]; tags?: unknown[]; showRemote?: boolean; showTags?: boolean; includeReflogCommits?: boolean; firstParentOnly?: boolean; refsUnchanged?: boolean; showStashes?: boolean; showUncommittedChanges?: boolean } | null | undefined]; result: GraphData };
  'run-git-graph-action': { params: [p1: string, p2: string, p3: unknown, p4: object]; result: GitGraphActionResult };
  'set-git-graph-avatars-gitlab-host': { params: [p1: string, p2: string, p3: string]; result: unknown };
  'set-git-graph-global-preferences': { params: [p1: object]; result: unknown };
  'set-git-graph-repo-config': { params: [p1: string, p2: string, p3: object]; result: unknown };
  'trust-git-graph-repo-config': { params: [p1: string, p2: string, p3: boolean]; result: unknown };
  // remote-notifications.ts
  'delete-all-notifications': { params: [p1: NotificationBox, p2: number]; result: NotificationChange };
  'delete-notifications': { params: [p1: number[]]; result: NotificationChange };
  'get-notifications': { params: [p1: NotificationBox, p2?: { lastAt: number; id: number } | null | undefined]; result: NotificationPage };
  'move-all-notifications': { params: [p1: NotificationBox, p2: NotificationBox, p3: number]; result: NotificationChange };
  'move-notifications': { params: [p1: number[], p2: NotificationBox]; result: NotificationChange };
  // remote-prompt-improver.js
  'cancel-prompt-improvement': { params: [p1: string]; result: unknown };
  'get-prompt-improver-settings': { params: []; result: PromptImproverInfo };
  'improve-prompt': { params: [p1: string, p2: string, p3?: { mode?: unknown; runtime?: unknown } | null | undefined]; result: ImproveResult };
  'set-prompt-improver-settings': { params: [p1: { enabled?: boolean; confirm?: boolean; engine?: unknown; context?: unknown; recentTurns?: number; timeoutSec?: number; models?: { claude?: string; codex?: string; opencode?: string }; template?: unknown }]; result: { ok: true; settings: PromptImproverSettings } };
  // remote-actions.js
  'edit-actions': { params: [p1: string, p2: string, p3: object]; result: ActionsEditAnswer };
  'get-actions-caches': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined; ref?: string | null | undefined; key?: string | null | undefined; sort?: 'last_accessed_at' | 'created_at' | 'size_in_bytes' | null | undefined; direction?: 'asc' | 'desc' | null | undefined; page?: number | null | undefined } | null | undefined]; result: CachesAnswer };
  'get-actions-deployments': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined; environment?: string | null | undefined; after?: string | null | undefined } | null | undefined]; result: DeploymentsAnswer };
  'get-actions-dispatch-form': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; workflowId: string; ref?: string | null | undefined }]; result: DispatchAnswer };
  'get-actions-job': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; jobId: number }]; result: JobAnswer };
  'get-actions-job-log': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; jobId: number }]; result: unknown };
  'get-actions-refs': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined; query?: string | null | undefined } | null | undefined]; result: RefsAnswer };
  'get-actions-run': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; runId: number; attempt?: number | null | undefined }]; result: RunAnswer };
  'get-actions-runners': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined } | null | undefined]; result: RunnersAnswer };
  'get-actions-runs': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined; workflowId?: string | null | undefined; page?: number | null | undefined; perPage?: number | null | undefined; query?: string | null | undefined } | null | undefined]; result: RunsAnswer };
  'get-actions-step-log': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; jobId: number; step: number }]; result: ActionsLogAnswer };
  'get-actions-workflow-file': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; path: string; ref: string }]; result: FileAnswer };
  'get-actions-workflows': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined } | null | undefined]; result: WorkflowsAnswer };
  // remote-pull-requests.js
  'edit-pull-request': { params: [p1: string, p2: string, p3: object]; result: ReviewEditAnswer };
  'get-pull-request-branches': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined; query?: string | null | undefined } | null | undefined]; result: BranchesAnswer };
  'get-pull-request-candidates': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; kind: 'labels' | 'users'; query?: string | null | undefined }]; result: CandidatesAnswer };
  'get-pull-request-checks': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number }]; result: ChecksAnswer };
  'get-pull-request-commit-files': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; sha: string }]; result: CommitFilesAnswer };
  'get-pull-request-commits': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number }]; result: CommitsAnswer };
  'get-pull-request-conversation': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number; after?: string | null | undefined }]; result: ConversationAnswer };
  'get-pull-request-files': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number }]; result: FilesAnswer };
  'get-pull-request-job-log': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; jobId: number }]; result: ReviewLogAnswer };
  'get-pull-request-viewed': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number }]; result: ViewedAnswer };
  'get-pull-requests': { params: [p1: string, p2: string, p3?: { remote?: string | null | undefined } | null | undefined]; result: OpenListing };
  'get-pull-requests-page': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; states: ('CLOSED' | 'MERGED')[]; first?: number | null | undefined; after?: string | null | undefined }]; result: PageListing };
  'render-pull-request-markdown': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; text: string }]; result: MarkdownAnswer };
  'run-pull-request-action': { params: [p1: string, p2: string, p3: { remote?: string | null | undefined; number: number; action: 'merge' | 'draft' | 'ready' | 'close' | 'reopen'; method?: 'merge' | 'squash' | 'rebase' | null | undefined; deleteBranch?: boolean | null | undefined; headOid?: string | null | undefined }]; result: ActionAnswer };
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
  // remote-settings.js
  'get-global-settings': { params: []; result: GlobalSettingsInfo };
  'get-knowledge-binary': { params: []; result: { binary: KnowledgeBinary } };
  'get-knowledge-config': { params: []; result: KnowledgeConfig };
  'set-global-settings': { params: [p1: object]; result: SavedGlobalSettings | { ok: false; error?: string } };
  'set-knowledge-config': { params: [p1: unknown, p2: string]; result: Partial<KnowledgeConfig> & { error?: string } };
  // remote-knowledge.js
  'get-knowledge-settings': { params: [p1: string]; result: unknown };
  'get-knowledge-status': { params: [p1: string]; result: KnowledgeStatus };
  'knowledge-adr': { params: [p1: string, p2: string, p3?: { mode?: 'outline' | 'get' | 'update' | 'set_sections'; content?: string; section_updates?: object; section_limit?: number; section_offset?: number } | null | undefined]; result: { content?: string } };
  'knowledge-compare': { params: [p1: string, p2: string, p3: string, p4?: { limit?: number; scan_limit?: number } | null | undefined]; result: unknown };
  'knowledge-delete-index': { params: [p1: string, p2: string]; result: unknown };
  'knowledge-delete-inner-graph': { params: [p1: string, p2: string, p3: string]; result: unknown };
  'knowledge-index': { params: [p1: string, p2: string, p3?: { mode?: 'full' | 'moderate' | 'fast' } | null | undefined]; result: unknown };
  'knowledge-index-all': { params: [p1: string, p2?: { mode?: 'full' | 'moderate' | 'fast' } | null | undefined]; result: unknown };
  'knowledge-ingest-traces': { params: [p1: string, p2: string, p3: { traces: object[]; label?: string }]; result: unknown };
  'knowledge-link-cross-repo': { params: [p1: string]; result: unknown };
  'knowledge-modules': { params: [p1: string, p2: string]; result: unknown };
  'knowledge-prompt': { params: [p1: string, p2: string, p3: 'explore_codebase' | 'review_change_impact', p4?: { question?: string; change?: string; base_branch?: string } | null | undefined]; result: unknown };
  'knowledge-query': { params: [p1: string, p2: string, p3: 'search_graph' | 'search_code' | 'trace_path' | 'get_code_snippet' | 'get_file_outline' | 'get_graph_schema' | 'get_architecture' | 'query_graph' | 'detect_changes' | 'index_status' | 'check_index_coverage', p4?: object | null | undefined]; result: unknown };
  'set-knowledge-settings': { params: [p1: string, p2: { enabled?: boolean; mode?: 'full' | 'moderate' | 'fast'; toolProfile?: 'all' | 'analysis' | 'scout'; crossRepo?: boolean; autoRefresh?: boolean; share?: object; savedQueries?: ({ name?: string; query: string })[] }]; result: unknown };
  // remote-worktrees.js
  'get-project-worktrees': { params: [p1: string]; result: WorktreeListing };
  'get-worktree-settings': { params: [p1: string]; result: unknown };
  'list-env-files': { params: [p1: string, p2: string]; result: WorktreeEnvFiles };
  'list-worktree-branches': { params: [p1: string, p2: string]; result: Branches };
  'set-worktree-settings': { params: [p1: string, p2: { pathTemplate?: string; copyPatterns?: string[]; copyIgnores?: string[]; postCreateCmd?: string; preRemoveCmd?: string; startAfterCreate?: 'none' | 'claude' | 'codex' | 'opencode' | 'terminal'; sortOrder?: 'default' | 'modifiedDesc' | 'modifiedAsc' | 'createdDesc' | 'createdAsc' | 'nameAsc' | 'nameDesc' | 'changesFirst'; collapsedGroups?: string[] }]; result: WorktreeSettingsResult };
  'suggest-worktree-path': { params: [p1: string, p2: string, p3: string]; result: SuggestedWorktreePath };
  'worktree-attach': { params: [p1: string, p2: string]; result: unknown };
  'worktree-changes': { params: [p1: string, p2: string]; result: WorktreeChanges };
  'worktree-create': { params: [p1: string, p2: { repoPath: string; mode: 'new' | 'existing' | 'remote' | 'detached'; branch?: string | null | undefined; startPoint?: string | null | undefined; remoteBranch?: string | null | undefined; path?: string | null | undefined; attach?: boolean | null | undefined; copyEnv?: string[] | null | undefined }]; result: unknown };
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
  'restart-task': { params: [p1: string, p2: string]; result: unknown };
  'start-task': { params: [p1: string, p2: string]; result: unknown };
  'stop-all-tasks': { params: [p1: string]; result: unknown };
  'stop-task': { params: [p1: string, p2: string]; result: unknown };
  'task-input': { params: [p1: string, p2: string, p3: string]; result: unknown };
};

type RemoteMethod = keyof RemoteMethods;
type Params<M extends RemoteMethod> = RemoteMethods[M]['params'];
type Result<M extends RemoteMethod> = RemoteMethods[M]['result'];

/** The methods, sorted: a desktop test checks them against the desktop's whitelist. */
const REMOTE_METHODS = [
  'add-project-file-bytes',
  'append-plan-item',
  'apply-plan-ops',
  'archive-session',
  'attach-project-folder',
  'attach-terminal',
  'cancel-git-graph-action',
  'cancel-prompt-improvement',
  'clear-git-graph-avatar-cache',
  'commit-project-git-staged',
  'create-folder',
  'create-git-graph-archive',
  'create-project',
  'create-project-entry',
  'create-project-env-file',
  'create-project-file',
  'create-schedule',
  'create-track',
  'delete-all-notifications',
  'delete-graphs',
  'delete-notifications',
  'delete-project',
  'delete-schedule',
  'delete-track',
  'detach-project-folder',
  'detach-terminal',
  'discard-project-git-files',
  'duplicate-project-entry',
  'edit-actions',
  'edit-plan-item',
  'edit-pull-request',
  'exclude-project-env-file',
  'export-git-graph-repo-config',
  'fit-terminal',
  'force-stop-owner',
  'get-actions-caches',
  'get-actions-deployments',
  'get-actions-dispatch-form',
  'get-actions-job',
  'get-actions-job-log',
  'get-actions-refs',
  'get-actions-run',
  'get-actions-runners',
  'get-actions-runs',
  'get-actions-step-log',
  'get-actions-workflow-file',
  'get-actions-workflows',
  'get-active-sessions',
  'get-active-terminals',
  'get-app-version',
  'get-claude-accounts',
  'get-codex-models',
  'get-codex-usage',
  'get-command-catalog',
  'get-command-catalog-clis',
  'get-disk-folder-children',
  'get-effective-settings',
  'get-file-timeline',
  'get-file-timeline-diff',
  'get-git-graph-avatar-url',
  'get-git-graph-commit-detail',
  'get-git-graph-compare-detail',
  'get-git-graph-file-at-revision',
  'get-git-graph-file-diff-between',
  'get-git-graph-global-preferences',
  'get-git-graph-remotes',
  'get-git-graph-repo-config',
  'get-git-graph-tag-details',
  'get-git-graph-user-details',
  'get-global-settings',
  'get-graph-usage',
  'get-harnesses',
  'get-knowledge-binary',
  'get-knowledge-config',
  'get-knowledge-settings',
  'get-knowledge-status',
  'get-memories',
  'get-notifications',
  'get-opened-files',
  'get-plans',
  'get-process-usage',
  'get-project-disk-usage',
  'get-project-git-diff',
  'get-project-git-graph',
  'get-project-git-info',
  'get-project-git-status',
  'get-project-icon',
  'get-project-plan',
  'get-project-tree',
  'get-project-worktrees',
  'get-projects',
  'get-projects-root',
  'get-prompt-improver-settings',
  'get-pull-request-branches',
  'get-pull-request-candidates',
  'get-pull-request-checks',
  'get-pull-request-commit-files',
  'get-pull-request-commits',
  'get-pull-request-conversation',
  'get-pull-request-files',
  'get-pull-request-job-log',
  'get-pull-request-viewed',
  'get-pull-requests',
  'get-pull-requests-page',
  'get-schedule-context',
  'get-session-alerts',
  'get-session-last-message',
  'get-session-notices',
  'get-session-previews',
  'get-session-states',
  'get-sidebar-counts',
  'get-stats',
  'get-task-run',
  'get-usage',
  'get-worktree-settings',
  'ignore-project-git-paths',
  'import-project-icon',
  'improve-prompt',
  'kill-owned-process',
  'knowledge-adr',
  'knowledge-compare',
  'knowledge-delete-index',
  'knowledge-delete-inner-graph',
  'knowledge-index',
  'knowledge-index-all',
  'knowledge-ingest-traces',
  'knowledge-link-cross-repo',
  'knowledge-modules',
  'knowledge-prompt',
  'knowledge-query',
  'launch-session',
  'list-env-files',
  'list-folders',
  'list-pending-diffs',
  'list-project-directory',
  'list-project-tasks',
  'list-recent-project-files',
  'list-schedules',
  'list-templates',
  'list-worktree-branches',
  'locate-file',
  'manage-project-entry',
  'mark-read',
  'mark-unread',
  'mcp-diff-response',
  'move-all-notifications',
  'move-notifications',
  'paste-project-entry',
  'project-env-files',
  'pull-project-git-branch',
  'read-listed-file',
  'read-project-file',
  'read-project-file-chunk',
  'read-project-git-edit-file',
  'read-session-before',
  'read-session-entries',
  'read-session-tail',
  'reindex-graph',
  'remove-opened-file',
  'rename-session',
  'render-pull-request-markdown',
  'replace-in-project-files',
  'resolve-schedule-launch',
  'restart-task',
  'run-git-graph-action',
  'run-pull-request-action',
  'run-schedule',
  'save-listed-file',
  'save-project-brief',
  'save-project-file',
  'save-project-git-edit-file',
  'save-session-attachment',
  'search',
  'search-project-files',
  'search-session-ids',
  'search-sessions',
  'set-file-pinned',
  'set-git-graph-avatars-gitlab-host',
  'set-git-graph-global-preferences',
  'set-git-graph-repo-config',
  'set-global-settings',
  'set-knowledge-config',
  'set-knowledge-settings',
  'set-pinned-order',
  'set-plan-item',
  'set-prompt-improver-settings',
  'set-session-assignment',
  'set-starred-order',
  'set-viewing',
  'set-worktree-settings',
  'stage-project-git-files',
  'stage-project-git-lines',
  'start-task',
  'stop-all-tasks',
  'stop-owner',
  'stop-session',
  'stop-task',
  'suggest-worktree-path',
  'task-input',
  'terminal-input',
  'toggle-star',
  'trash-project-entries',
  'trust-git-graph-repo-config',
  'unfit-terminal',
  'update-project',
  'update-schedule',
  'update-track',
  'upload-project-file-chunk',
  'worktree-attach',
  'worktree-changes',
  'worktree-create',
  'worktree-delete-branch',
  'worktree-detach',
  'worktree-file-diff',
  'worktree-lock',
  'worktree-merged',
  'worktree-move',
  'worktree-prune',
  'worktree-prune-preview',
  'worktree-remove',
  'worktree-repair',
  'worktree-run-post-create',
  'worktree-unlock',
] as const satisfies readonly RemoteMethod[];

// Every method is listed, and only methods: a type check that fails to compile while one is missing from the list.
type Listed = (typeof REMOTE_METHODS)[number];
const everyMethodListed: [RemoteMethod] extends [Listed] ? true : false = true;
void everyMethodListed; // eslint-disable-line sonarjs/void-use, @typescript-eslint/no-meaningless-void-operator -- read, so that noUnusedLocals stays quiet

export { REMOTE_METHODS };
export type { RemoteMethods, RemoteMethod, Params, Result };
