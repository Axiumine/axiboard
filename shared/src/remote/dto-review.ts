// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The answers of the pull request, Node Knowledge, prompt improver and global
// settings methods (remote-api.js and the remote-* modules): JSON, as call()
// sends it, so undefined comes as null. Moved from the phone app's models.

import type { ImproverCli, ImproverMode, PromptImproverSettings } from '../prompt-improver-model';
import type { EditorPrefs } from '../settings-model';
import type { IndexJob } from '../knowledge-model';

// --- Pull requests (pull-requests.js, pull-request-detail.js, pull-request-edits.js) ---

export type PullRequestState = 'OPEN' | 'CLOSED' | 'MERGED';
export type MergeMethod = 'merge' | 'squash' | 'rebase';
export type PullRequestAction = 'merge' | 'draft' | 'ready' | 'close' | 'reopen';
/** Closed and merged pull requests come in pages; open ones all at once. */
export type PageState = 'CLOSED' | 'MERGED';

export type PullRequest = {
  /** GitHub's id of the pull request, what every change names (edit-pull-request). */
  id?: string;
  number: number;
  title: string;
  url: string;
  state: PullRequestState;
  isDraft: boolean;
  createdAt: string | null;
  /** When GitHub last changed it. From a newer desktop only. */
  updatedAt?: string | null;
  closedAt: string | null;
  mergedAt: string | null;
  author: string;
  /** The author's avatar. From a newer desktop only. */
  authorAvatar?: string | null;
  head: string;
  headOid: string;
  base: string;
  /** From a fork: its branch cannot be deleted from here. */
  crossRepository: boolean;
  additions: number;
  deletions: number;
  changedFiles: number;
  mergeable: 'MERGEABLE' | 'CONFLICTING' | 'UNKNOWN';
  reviewDecision: 'APPROVED' | 'CHANGES_REQUESTED' | 'REVIEW_REQUIRED' | null;
  /** The last commit's checks: SUCCESS, FAILURE, ERROR, PENDING, EXPECTED, or none. */
  checks: string | null;
  viewerDidAuthor: boolean;
  /** GitHub lets this account change the title (and the description). From a newer desktop only. */
  viewerCanUpdate?: boolean;
  viewerCanReopen?: boolean;
};

export type PullRequestRepo = {
  nameWithOwner: string;
  url: string;
  permission: string | null;
  canWrite: boolean;
  mergeMethods: MergeMethod[];
  defaultMethod: MergeMethod | null;
  deleteBranchOnMerge: boolean;
};

export type GitHubRemote = { name: string; host: string; slug: string };

export type PullRequestErrorCode = 'gh-missing' | 'gh-auth' | 'no-github-remote' | 'not-found' | 'gh-failed' | 'bad-request' | 'busy' | 'git-failed';

export type PullRequestAnswer = { ok?: boolean; error?: string; code?: PullRequestErrorCode };

/** get-pull-requests: every open pull request, drafts too, newest first. */
export type OpenListing = PullRequestAnswer & {
  remote?: string;
  remotes?: GitHubRemote[];
  repo?: PullRequestRepo;
  items?: PullRequest[];
  totalCount?: number;
  /** More than 1000 open: only the newest 1000 are listed. */
  truncated?: boolean;
};

/** get-pull-requests-page: one page of closed and/or merged pull requests. */
export type PageListing = PullRequestAnswer & {
  remote?: string;
  remotes?: GitHubRemote[];
  states?: PageState[];
  items?: PullRequest[];
  totalCount?: number;
  hasNextPage?: boolean;
  endCursor?: string | null;
};

export type PullRequestFile = {
  path: string;
  oldPath: string | null;
  status: 'added' | 'modified' | 'deleted' | 'renamed';
  insertions: number;
  deletions: number;
  /** The file's hunks; null for a binary file or a diff GitHub does not show. */
  patch: string | null;
  tooLarge?: boolean;
};

export type FilesAnswer = PullRequestAnswer & { number?: number; files?: PullRequestFile[]; truncated?: boolean };
export type ActionAnswer = PullRequestAnswer & { message?: string };

export type PullRequestReaction = { content: PullRequestReactionContent; count: number; mine: boolean };
export type PullRequestReactionContent = 'THUMBS_UP' | 'THUMBS_DOWN' | 'LAUGH' | 'HOORAY' | 'CONFUSED' | 'HEART' | 'ROCKET' | 'EYES';

export type PullRequestHideReason = 'OUTDATED' | 'RESOLVED' | 'DUPLICATE' | 'OFF_TOPIC' | 'SPAM' | 'ABUSE';

export type PullRequestMessageKind = 'description' | 'comment' | 'review' | 'review-comment';

/** The description, a comment, a review or a review comment, with what this account may do with it. */
export type PullRequestMessage = {
  kind: PullRequestMessageKind;
  id: string;
  url: string;
  author: string;
  avatar: string | null;
  association: string;
  body: string;
  bodyHtml: string;
  createdAt: string | null;
  editedAt: string | null;
  mine: boolean;
  can: { update: boolean; delete: boolean; minimize: boolean; react: boolean };
  /** Why it was hidden (lowercase), or null. */
  minimized: string | null;
  reactions: PullRequestReaction[];
  /** A review's decision. */
  state?: 'APPROVED' | 'CHANGES_REQUESTED' | 'COMMENTED' | 'DISMISSED' | 'PENDING';
  submittedAt?: string | null;
  replyTo?: string | null;
};

export type TimelineCommit = { kind: 'commit'; oid: string; short: string; headline: string; author: string; createdAt: string | null; checks: string | null; url: string };
export type TimelineEvent = {
  kind: 'event';
  type: 'force-pushed' | 'base-changed' | 'renamed' | 'closed' | 'reopened' | 'merged' | 'ready' | 'draft' | 'review-requested' | 'review-request-removed' | 'review-dismissed' | 'labeled' | 'unlabeled' | 'assigned' | 'unassigned' | 'branch-deleted' | 'branch-restored';
  actor: string;
  createdAt: string | null;
  from?: string;
  to?: string;
  commit?: string;
  subject?: string;
  message?: string;
  label?: { name: string; color: string };
};
export type TimelineItem = PullRequestMessage | TimelineCommit | TimelineEvent;

export type ReviewThread = {
  id: string;
  path: string;
  line: number | null;
  resolved: boolean;
  outdated: boolean;
  resolvedBy: string | null;
  can: { resolve: boolean; unresolve: boolean; reply: boolean };
  reviewId: string | null;
  diffHunk: string;
  comments: PullRequestMessage[];
};

export type PullRequestReviewer = { kind: 'user' | 'team' | 'bot'; login: string; name: string; avatar?: string | null; state: string };
export type PullRequestLabel = { id: string; name: string; color: string; description: string };
export type PullRequestPerson = { id: string; login: string; avatar: string | null; name?: string };

/** The pull request as its conversation reads it: the description, the sidebar, what this account may do. */
export type PullRequestHead = {
  id: string;
  number: number;
  title: string;
  url: string;
  state: PullRequestState;
  isDraft: boolean;
  body: string;
  bodyHtml: string;
  author: string;
  avatar: string | null;
  association: string;
  createdAt: string | null;
  editedAt: string | null;
  mine: boolean;
  can: { update: boolean; react: boolean; close: boolean; reopen: boolean; updateBranch: boolean; label: boolean; assign: boolean };
  mergeStateStatus: string;
  mergeable: PullRequest['mergeable'];
  reviewDecision: PullRequest['reviewDecision'];
  head: string;
  headOid: string;
  base: string;
  crossRepository: boolean;
  checks: string | null;
  comments?: number;
  commitCount?: number;
  reactions: PullRequestReaction[];
  reviewers: PullRequestReviewer[];
  assignees: PullRequestPerson[];
  labels: PullRequestLabel[];
  pendingReviewId: string | null;
};

export type ConversationAnswer = PullRequestAnswer & {
  number?: number;
  /** The first page only. */
  pr?: PullRequestHead;
  threads?: ReviewThread[];
  timeline?: { items: TimelineItem[]; totalCount: number; hasNextPage: boolean; endCursor: string | null };
};

export type PullRequestCommit = { oid: string; short: string; headline: string; body: string; date: string | null; author: string; avatar: string | null; url: string; checks: string | null };
export type CommitsAnswer = PullRequestAnswer & { commits?: PullRequestCommit[]; totalCount?: number; truncated?: boolean };
export type CommitFilesAnswer = PullRequestAnswer & { sha?: string; files?: PullRequestFile[]; truncated?: boolean };

/**
 * get-pull-request-file-diff: the diff of a file GitHub gave no patch for, when
 * its text can be compared (`patch` empty: the text did not change). From a
 * newer desktop only.
 */
export type FileDiffAnswer = PullRequestAnswer & { patch?: string; binary?: boolean; tooLarge?: boolean };

export type CheckBucket = 'pass' | 'fail' | 'pending' | 'skipped' | 'cancelled';
export type PullRequestCheck = {
  kind: 'run' | 'status';
  id: number | null;
  name: string;
  title: string;
  group: string;
  app: string;
  runId: number | null;
  event: string;
  status: string;
  conclusion: string | null;
  bucket: CheckBucket;
  startedAt: string | null;
  completedAt: string | null;
  url: string;
  required: boolean;
  /** A GitHub Actions job: it has a log and can run again. */
  actions: boolean;
};
export type ChecksAnswer = PullRequestAnswer & { headOid?: string; rollup?: string | null; checks?: PullRequestCheck[]; summary?: Record<CheckBucket, number>; truncated?: boolean };
export type LogAnswer = PullRequestAnswer & { jobId?: number; text?: string; truncated?: boolean };
export type ViewedAnswer = PullRequestAnswer & { viewed?: Record<string, 'VIEWED' | 'DISMISSED'> };
export type BranchesAnswer = PullRequestAnswer & { defaultBranch?: string | null; branches?: string[]; totalCount?: number };
export type CandidatesAnswer = PullRequestAnswer & { kind?: 'labels' | 'users'; items?: (PullRequestLabel | PullRequestPerson)[]; totalCount?: number };
export type MarkdownAnswer = PullRequestAnswer & { html?: string };
export type EditAnswer = PullRequestAnswer & { kind?: string; message?: string };

/** One change to a pull request: the kinds pull-request-edits.js on the desktop takes. */
export type EditParams =
  | { kind: 'create'; base: string; head: string; title: string; body: string; draft: boolean }
  | { kind: 'title'; pullRequestId: string; title: string }
  | { kind: 'body'; pullRequestId: string; body: string }
  | { kind: 'base'; pullRequestId: string; base: string }
  | { kind: 'comment'; pullRequestId: string; body: string }
  | { kind: 'comment-edit'; type: 'issue' | 'review-comment' | 'review'; id: string; body: string }
  | { kind: 'comment-delete'; type: 'issue' | 'review-comment'; id: string }
  | { kind: 'comment-hide'; id: string; reason: PullRequestHideReason }
  | { kind: 'comment-unhide'; id: string }
  | { kind: 'thread-reply'; threadId: string; body: string }
  | { kind: 'thread-resolve' | 'thread-unresolve'; threadId: string }
  | { kind: 'react' | 'unreact'; subjectId: string; content: PullRequestReactionContent }
  | { kind: 'review'; pullRequestId: string; event: PullRequestReviewEvent; body?: string; pendingReviewId?: string }
  | { kind: 'update-branch'; pullRequestId: string; headOid: string; method: 'MERGE' | 'REBASE' }
  | { kind: 'viewed' | 'unviewed'; pullRequestId: string; path: string }
  | { kind: 'reviewers'; pullRequestId: string; users: string[]; teams: string[] }
  | { kind: 'labels' | 'assignees'; pullRequestId: string; add: string[]; remove: string[] }
  | { kind: 'rerun'; runId: number; failedOnly?: boolean }
  | { kind: 'rerun-job'; jobId: number };

export type PullRequestReviewEvent = 'COMMENT' | 'APPROVE' | 'REQUEST_CHANGES';

// --- Node Knowledge (remote-knowledge.js, remote-settings.js) ---

/** Another CBM graph of a folder inside a folder of the tab (made by a session that started there). */
export type InnerGraph = { name: string; path: string; rel: string };

export type KnowledgeFolder = {
  path: string;
  /** 'project' (the project folder, listed first), 'in-place' or 'worktree'. */
  mode: string;
  /** A worktree's main checkout and branch (null for other folders; missing from older desktops). */
  sourcePath?: string | null;
  branch?: string | null;
  name: string | null;
  shared: boolean;
  indexed: boolean;
  index: Record<string, unknown> | null;
  job: IndexJob | null;
  error: string | null;
  /** Missing from older desktops. */
  inner?: InnerGraph[];
};

export type KnowledgeSettings = {
  enabled: boolean;
  mode: 'full' | 'moderate' | 'fast';
  toolProfile: 'all' | 'analysis' | 'scout';
  crossRepo: boolean;
  autoRefresh: boolean;
  names: Record<string, string>;
  share: Record<string, boolean>;
  /** The folders that were worktrees when named. */
  worktrees?: Record<string, boolean>;
  savedQueries: { name: string; query: string }[];
};

/** get-knowledge-status. */
export type KnowledgeStatus = {
  ok: boolean;
  binary: {
    found: { path: string; version: string; source: string; ok: boolean } | null;
    minimum: string;
    pinned: string;
    latest: string | null;
    updateAvailable: boolean;
    canDownload: boolean;
    download: { step: string; error: string | null } | null;
    installDir: string;
    releasePage?: string;
  };
  client: { running: boolean; error: string | null; halted: boolean };
  // How each agent gets the graph: 'global', 'session' or null. A desktop without OpenCode's graph sends no `opencode`.
  agents: { claude: string | null; codex: string | null; opencode?: string | null } | null;
  settings: KnowledgeSettings;
  folders: KnowledgeFolder[];
  error: string | null;
};

/** The program the computer found (knowledge.js, binaryStatus). */
export interface KnowledgeBinary {
  found: { version: string; source: string; path: string; ok: boolean } | null;
  minimum: string;
  latest: string | null;
  updateAvailable: boolean;
  pinned: string;
  installDir: string;
  canDownload: boolean;
  releasePage?: string;
  /** The download under way, or why the last one failed. */
  download?: { step: string; error: string | null } | null;
}

/** A codebase-memory-mcp the computer found (list-knowledge-programs). */
export interface KnowledgeProgram {
  path: string;
  version: string;
  source: string;
  ok: boolean;
  inUse: boolean;
}

/** How a config key is edited, as the computer lists it (knowledge.js, CONFIG_KEYS). */
export type KnowledgeKeyKind = 'bool' | 'limit' | 'count' | 'port' | 'number' | readonly string[];

export interface KnowledgeConfig {
  values: Record<string, string>;
  keys: Record<string, KnowledgeKeyKind>;
}

// --- Prompt improver (remote-prompt-improver.js) ---

/** What the computer gives back for improve-prompt. */
export interface ImproveResult {
  ok: boolean;
  text?: string;
  engine?: ImproverCli;
  mode?: ImproverMode;
  ms?: number;
  error?: string;
  cancelled?: boolean;
}

/** What get-prompt-improver-settings gives back. */
export interface PromptImproverInfo {
  settings: PromptImproverSettings;
  defaultTemplate: string;
  placeholders: { name: string; description: string }[];
  clis: string[];
}

// --- Global settings (remote-settings.js) ---

/** The value in force of each setting (settings-model.js, effectiveGlobalValues). */
export interface GlobalSettingsValues {
  disabledHarnesses: string[];
  permissionMode: string | null;
  worktree: boolean;
  worktreeName: string;
  chrome: boolean;
  addDirs: string;
  codexSandbox: string;
  codexApproval: string;
  codexModel: string;
  preLaunchCmd: string;
  /** 'axiboard' (the app's own look) or a theme's id (app-themes.js). */
  appTheme: string;
  /** Always '#rrggbb': the default accent when none was chosen. */
  accentColor: string;
  /** The desktop app's fonts, its terminals apart: 'default' or a choice of the catalog. */
  uiFont: string;
  codeFont: string;
  shellProfile: string;
  visibleSessionCount: number;
  sessionMaxAgeDays: number;
  /** Absent from a computer without it. */
  sidebarMessageCount?: boolean;
  navBackDepth: number;
  terminalEngine: 'hc' | 'inside';
  projectsRoot: string;
  mcpEmulation: boolean;
  agentSessions: boolean;
  agentSessionsMaxChildren: number;
  agentSessionsMaxDepth: number;
  agentSessionsMaxRunning: number;
  /** Absent from a computer without it. */
  agentSessionsQuotaPercent?: number;
  /** Absent from a computer without it. */
  agentSessionsRead?: 'squad' | 'project' | 'all';
  agentSessionsGuard: boolean;
  /** The guard's rules, one regular expression per line; '' for the built-in list. */
  agentSessionsForbid: string;
  editorPrefs: EditorPrefs;
  languageServers: boolean;
  desktopNotifications?: boolean;
  /** The notification center's, absent from a computer without one. */
  notifyAttention?: boolean;
  notifyFinished?: boolean;
  /** Absent from a computer without it. */
  notifyQuietMinutes?: number;
  notifyAgents?: boolean;
  agentTextComputer?: boolean;
  agentTextPhone?: boolean;
  notificationsNumber?: boolean;
  notificationsArchiveDays?: number;
  notificationsDeleteDays?: number;
  /** Each absent from a computer without it. */
  showContextUsage?: boolean;
  /** Absent from a computer without it. */
  quietSessions?: boolean;
  /** Absent from a computer without it. */
  sessionPullRequests?: boolean;
  sessionLater?: boolean;
  /** Absent from a computer without it. */
  skillUsage?: boolean;
  scheduleConditions?: boolean;
  /** Absent from a computer without it. */
  scheduleTemplates?: boolean;
  offerOtherCli?: boolean;
  /** Absent from a computer without it. */
  chatAttachments?: boolean;
  commandSuggestions?: boolean;
  promptNavigation?: boolean;
  questionCards?: boolean;
  chatSyntaxHighlighting?: boolean;
  /** Absent from a computer without it. */
  overlappingPulls?: boolean;
  warnAgentSetup?: boolean;
  showOpenQuestions?: boolean;
}

/** A CLI the computer can start a session with. */
export interface HarnessOption {
  id: string;
  label: string;
  enabled: boolean;
}

export interface ShellProfileOption {
  id: string;
  name: string;
}

/** Which engine runs the computer's sessions right now (main.js, terminalEngineStatus). */
export interface TerminalEngineStatus {
  engine: 'hc' | 'inside';
  version?: string;
  /** 'bundled': the copy inside the app. */
  source?: string;
  path?: string;
  session?: string;
  /** Why sessions run inside the app. */
  reason?: string;
}

export interface GlobalSettingsInfo {
  values: GlobalSettingsValues;
  options: {
    harnesses: HarnessOption[];
    shellProfiles: ShellProfileOption[];
    terminalEngine: TerminalEngineStatus;
    /** The folder of the project templates; null when the computer has none. */
    templatesDir: string | null;
  };
}

/** What set-global-settings answers a saved patch: the global settings as the computer stored them (settings-patch.js). */
export interface SavedGlobalSettings {
  ok: true;
  settings: Record<string, unknown>;
}
