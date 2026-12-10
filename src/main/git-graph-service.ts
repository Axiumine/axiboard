// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-service.js — assembles Git Graph tab payloads, dispatches the
// whitelisted mutating actions from git-actions.js, and owns the
// cross-cutting safety mechanisms the plan calls out: per-repo mutating
// action serialization, per-action timeout/cancel, a repo-identity-checked
// RepoConfig cache, and a debounced watcher on the repo's common git dir.
//
// This module is a singleton initialised with init(ctx), the same shape as
// projects.js/session-cache.js, so tests can hand it a fake db and fake git/
// git-actions modules without touching the real ones. `git.js` and
// `git-actions.js` are the only things this file shells out through; it
// never runs a git subprocess itself.
//
// Boundary note: this module does not check whether folderPath is attached
// to a project — that check happens one layer up, in projects.js, exactly
// like it already does for projectGitDiff.

import fs from 'fs';
import path from 'path';
import crypto from 'crypto';

// --- Types ---

type Dict = Record<string, unknown>;
type Mutable<T> = { -readonly [K in keyof T]: T[K] };
type Validator = (value: unknown) => boolean;

export interface GraphLogger {
  info?: (...args: unknown[]) => void;
}

type SendFn = (channel: string, ...args: unknown[]) => void;

/** The settings store (db.js getSetting/setSetting). */
export interface GraphDb {
  getSetting(key: string): unknown;
  setSetting(key: string, value: unknown): unknown;
}

export interface GraphCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  authorName: string;
  authorEmail: string;
  authorDate: string;
  committerName: string;
  committerEmail: string;
  commitDate: string;
  subject: string;
  isHead?: boolean;
  refs?: { heads: string[]; remotes: Array<{ remote: string; name: string }>; tags: string[] };
  kind?: 'stash' | 'uncommitted';
  stashIndex?: number | null;
}

export interface GraphStash {
  hash: string;
  index: number | null;
  branch: string | null;
  message: string;
  date: string;
  baseCommitHash: string | null;
}

export interface GraphRefs {
  heads: Array<{ name: string; hash: string; isHead?: boolean; upstream?: string | null }>;
  remotes: Array<{ remote: string; name: string; hash: string }>;
  tags: Array<{ name: string; hash: string; annotated?: boolean }>;
}

export interface GraphRemote {
  name: string;
  url: string | null;
  pushUrl: string | null;
}

interface PorcelainChange {
  path: string;
  oldPath: string | null;
  code: string;
  status: string;
  indexStatus: string;
  worktreeStatus: string;
  staged: boolean;
}

export interface GraphChangedFile {
  path: string;
  oldPath: string | null;
  status: string;
  insertions: number;
  deletions: number;
}

export interface GraphUncommitted {
  changeCount: number;
  changes: GraphChangedFile[];
  stagedCount: number;
}

/** The part of git.js this module shells out through. */
export interface GraphGit {
  run(args: string[], cwd: string): Promise<string>;
  runRaw?: (args: string[], cwd: string) => Promise<string>;
  parsePorcelain(output: string): PorcelainChange[];
  logWithParents(dir: string, opts: { revspec: string[]; order: string; skip: number; limit: number; useMailmap?: boolean }): Promise<GraphCommit[]>;
  forEachRef(dir: string): Promise<GraphRefs>;
  stashList(dir: string): Promise<GraphStash[]>;
  blobAtRevision(dir: string, rev: string, relPath: string): Promise<string>;
  rootCommitHashes(dir: string): Promise<string[]>;
  userDetails(dir: string): Promise<unknown>;
  remoteList(dir: string): Promise<GraphRemote[]>;
  gitCommonDir(dir: string): Promise<string>;
}

export interface GraphActionEntry {
  run?: (dir: string, params: Dict, opts: { signal: AbortSignal; onProgress: (text: string) => void }) => unknown;
}

/** The part of git-actions.js this module uses. */
export interface GraphGitActions {
  ACTIONS?: Record<string, GraphActionEntry | undefined>;
  assertSafePositionalArg?: (value: unknown, kind?: string) => string;
}

export interface GraphAvatars {
  getAvatarUrl(email: string, opts: { originUrl: string | null; repoConfig: GraphRepoConfig }): Promise<string | null>;
  clearCache(): unknown;
}

export interface GraphServiceInitContext {
  db?: GraphDb | null;
  log?: GraphLogger | null;
  send?: SendFn;
  git?: GraphGit | null;
  gitActions?: GraphGitActions | null;
  avatars?: GraphAvatars | null;
  actionTimeoutMs?: number;
  networkActionTimeoutMs?: number;
  commitActionTimeoutMs?: number;
  repoWatchPollMs?: number;
  repoWatchDebounceMs?: number;
  repoWatchIdleSweepMs?: number;
  repoWatchStatusDebounceMs?: number;
  repoWatchIdleMaxMs?: number;
}

export interface GraphIssueLinking {
  regex?: string;
  url?: string;
  useGlobally?: boolean;
}

export interface GraphRepoConfig {
  showRemoteBranches: boolean;
  showRemoteHeads: boolean;
  showStashes: boolean;
  showTags: boolean;
  showCommitsOnlyReferencedByTags: boolean;
  showUncommittedChanges: boolean;
  showUntrackedFiles: boolean;
  includeCommitsMentionedByReflogs: boolean;
  onlyFollowFirstParent: boolean;
  muteMergeCommits: boolean;
  muteNonAncestors: boolean;
  commitsOrder: 'date' | 'author-date' | 'topo';
  useMailmap: boolean;
  signCommits: boolean;
  signTags: boolean;
  onLoadScrollToHead: boolean;
  onLoadShowCheckedOutBranch: boolean;
  onLoadShowSpecificBranches: string[];
  customDisplayName: string | null;
  perRemoteVisibility: Record<string, boolean>;
  issueLinking: GraphIssueLinking | null;
  pullRequestProvider: Dict | null;
  branchDropdownSelection: 'all' | string[];
  columnWidths: Record<string, number>;
  commitDetailsPanelHeight: number | null;
  fetchAvatars: boolean | null;
  fetchAndPrune: boolean;
  fetchAndPruneTags: boolean;
  showSignatureStatus: boolean;
  fileEncoding: string;
  rootCommitHashes: string[];
  trustedExternalConfig: boolean;
  trustedExternalConfigHash: string | null;
  codeReview: Dict;
  avatarsSelfHostedGitLabHost: string | null;
}

export interface GraphGlobalPrefs {
  dateFormat: string;
  dateType: string;
  graphStyle: string;
  graphColours: string[];
  columnVisibility: { date: boolean; author: boolean; commit: boolean };
  referenceLabelAlignment: string;
  combineLocalAndRemoteBranchLabels: boolean;
  fetchAvatars: boolean;
  contextMenuActionsVisibility: Dict;
  repositoryDropdownOrder: string;
  markdownRendering: boolean;
  enhancedAccessibility: boolean;
  graphUncommittedChangesStyle: string;
  commitDetailsView: { location: string; autoCenter: boolean };
  fileViewType: string;
  compactFolders: boolean;
  dialogDefaults: Dict;
  customBranchGlobPatterns: string[];
  customPullRequestProviders: Array<{ name: string; templateUrl: string }>;
  customEmojiShortcodeMappings: Dict;
  initialLoad: number;
  loadMore: number;
  loadMoreAutomatically: boolean;
}

/** Options of getProjectGitGraph, as the renderer sends them. */
export interface GraphOptions {
  limit?: number | string;
  skip?: number | string;
  order?: string;
  branches?: string[] | null;
  tags?: string[] | null;
  showRemote?: boolean;
  showTags?: boolean;
  showStashes?: boolean;
  showUncommittedChanges?: boolean;
  includeReflogCommits?: boolean;
  firstParentOnly?: boolean;
  refsUnchanged?: boolean;
}

interface InterleaveOptions {
  stashes?: GraphStash[];
  uncommitted?: GraphUncommitted | null;
  headHash?: string | null;
}

const EMPTY_TREE_HASH = '4b825dc642cb6eb9a060e54bf8d69288fbee4904'; // git's well-known empty-tree constant
const EXTERNAL_CONFIG_FILE = '.axiboard-git-graph.json';
const EXTERNAL_CONFIG_MAX_BYTES = 64 * 1024;
const EXTERNAL_CONFIG_FIELDS = ['issueLinking', 'pullRequestProvider', 'customDisplayName'];

const GLOBAL_PREFS_KEY = 'gitGraph.preferences';
const repoConfigKey = (folderPath: string): string => `gitGraph.repo:${folderPath}`;

const NETWORK_ACTION_IDS = new Set(['fetchRemote', 'fetchAllRemotes', 'fetchIntoLocalBranch', 'pullBranch', 'pullCurrentBranch', 'pushBranch']);
const REFS_WALK_MAX_ENTRIES = 20_000;

// Timing knobs, overridable via init(ctx) so tests can run in milliseconds
// instead of real minutes without touching the mechanism under test.
let DEFAULT_ACTION_TIMEOUT_MS = 30_000;
let NETWORK_ACTION_TIMEOUT_MS = 120_000;
// A commit runs the repository's hooks, which may lint or test.
let COMMIT_ACTION_TIMEOUT_MS = 10 * 60_000;
let REPO_WATCH_POLL_MS = 1500;
let REPO_WATCH_DEBOUNCE_MS = 300;
let REPO_WATCH_IDLE_SWEEP_MS = 5 * 60 * 1000;
// How long the working tree has to settle after a file event before its
// status is read again (see watchWorkingTree).
let REPO_WATCH_STATUS_DEBOUNCE_MS = 700;
let REPO_WATCH_IDLE_MAX_MS = 15 * 60 * 1000;

// Axiboard's own palette for lanes 1-4, extended
// with additional hues for lanes 5-12 rather than upstream's own values.
const DEFAULT_GRAPH_COLOURS: string[] = [
  '#69c47c', '#df7180', '#e0aa63', '#8992dc',
  '#5fb3d9', '#c77dd1', '#9fd15a', '#e08fb0',
  '#6fa8e0', '#d1a5e0', '#7fd1b8', '#e0c05f',
];

export const DEFAULT_REPO_CONFIG = Object.freeze<GraphRepoConfig>({
  showRemoteBranches: true,
  showRemoteHeads: true,
  showStashes: true,
  showTags: true,
  showCommitsOnlyReferencedByTags: true,
  showUncommittedChanges: true,
  showUntrackedFiles: true,
  includeCommitsMentionedByReflogs: false,
  onlyFollowFirstParent: false,
  muteMergeCommits: true,
  muteNonAncestors: false,
  commitsOrder: 'date',
  useMailmap: false,
  signCommits: false,
  signTags: false,
  onLoadScrollToHead: false,
  onLoadShowCheckedOutBranch: false,
  onLoadShowSpecificBranches: [],
  customDisplayName: null,
  perRemoteVisibility: {},
  issueLinking: null,
  pullRequestProvider: null,
  branchDropdownSelection: 'all',
  columnWidths: {},
  commitDetailsPanelHeight: null,
  fetchAvatars: null,
  fetchAndPrune: false,
  fetchAndPruneTags: false,
  showSignatureStatus: false,
  fileEncoding: 'utf8',
  rootCommitHashes: [],
  trustedExternalConfig: false,
  trustedExternalConfigHash: null,
  codeReview: {},
  // A self-hosted GitLab host the user has
  // explicitly confirmed for this repo. Never auto-derived from the remote
  // origin URL — see git-graph-avatars.js.
  avatarsSelfHostedGitLabHost: null,
});

export const DEFAULT_GLOBAL_PREFS = Object.freeze<GraphGlobalPrefs>({
  dateFormat: 'date-time',
  dateType: 'author',
  graphStyle: 'rounded',
  graphColours: DEFAULT_GRAPH_COLOURS,
  columnVisibility: { date: true, author: true, commit: true },
  referenceLabelAlignment: 'normal',
  combineLocalAndRemoteBranchLabels: true,
  fetchAvatars: false,
  contextMenuActionsVisibility: {},
  repositoryDropdownOrder: 'attachmentOrder',
  markdownRendering: true,
  enhancedAccessibility: false,
  graphUncommittedChangesStyle: 'openAtUncommitted',
  commitDetailsView: { location: 'inline', autoCenter: true },
  fileViewType: 'tree',
  compactFolders: true,
  dialogDefaults: {
    addTag: { type: 'lightweight', pushToRemote: false },
    createBranch: { checkOut: false },
    cherryPick: { noCommit: false, recordOrigin: false },
    merge: { noFastForward: true, noCommit: false, squashCommits: false, squashMessageFormat: 'default' },
    pullBranch: { noFastForward: false, noCommit: false, squashCommits: false, squashMessageFormat: 'default' },
    rebase: { ignoreDate: true },
    resetCurrentBranchToCommit: { mode: 'mixed' },
    resetUncommittedChanges: { mode: 'mixed' },
    stashUncommittedChanges: { includeUntracked: true },
    applyStash: { reinstateIndex: false },
    popStash: { reinstateIndex: false },
    deleteBranch: { forceDelete: false },
    fetchRemote: { prune: false, pruneTags: false },
    fetchIntoLocalBranch: { forceFetch: false },
    cleanUntracked: { removeDirectories: false },
    pushBranch: { setUpstream: true, force: 'none' },
    referenceInputSpaceSubstitution: 'none',
  },
  customBranchGlobPatterns: [],
  customPullRequestProviders: [],
  customEmojiShortcodeMappings: {},
  initialLoad: 300,
  loadMore: 100,
  loadMoreAutomatically: true,
});

let db: GraphDb | null;
let log: GraphLogger;
let send: SendFn;
let git: GraphGit;
let gitActionsOverride: GraphGitActions | null | undefined;
let avatarsOverride: GraphAvatars | null | undefined;

function store(): GraphDb {
  if (!db) throw new TypeError('git-graph-service: not initialised with a db');
  return db;
}

/** Wire dependencies. Mirrors projects.js's init(ctx) so tests can inject fakes. */
export function init(ctx: GraphServiceInitContext = {}): void {
  db = ctx.db || null;
  log = ctx.log || console;
  send = typeof ctx.send === 'function' ? ctx.send : (() => {});
  git = ctx.git || (require('./git') as GraphGit);
  gitActionsOverride = ctx.gitActions || null;
  avatarsOverride = ctx.avatars || null;
  if (ctx.actionTimeoutMs) DEFAULT_ACTION_TIMEOUT_MS = ctx.actionTimeoutMs;
  if (ctx.networkActionTimeoutMs) NETWORK_ACTION_TIMEOUT_MS = ctx.networkActionTimeoutMs;
  if (ctx.commitActionTimeoutMs) COMMIT_ACTION_TIMEOUT_MS = ctx.commitActionTimeoutMs;
  if (ctx.repoWatchPollMs) REPO_WATCH_POLL_MS = ctx.repoWatchPollMs;
  if (ctx.repoWatchDebounceMs) REPO_WATCH_DEBOUNCE_MS = ctx.repoWatchDebounceMs;
  if (ctx.repoWatchIdleSweepMs) REPO_WATCH_IDLE_SWEEP_MS = ctx.repoWatchIdleSweepMs;
  if (ctx.repoWatchStatusDebounceMs) REPO_WATCH_STATUS_DEBOUNCE_MS = ctx.repoWatchStatusDebounceMs;
  if (ctx.repoWatchIdleMaxMs) REPO_WATCH_IDLE_MAX_MS = ctx.repoWatchIdleMaxMs;
}

// git-actions.js may not exist yet at require-time in a partially-built
// tree; requiring it lazily (rather than at module scope) means this whole
// service can still load and be tested before that file lands. Tests inject
// a fake table via init({ gitActions }).
function loadGitActions(): GraphGitActions {
  if (gitActionsOverride) return gitActionsOverride;
  return require('./git-actions') as GraphGitActions;
}

// --- Shared positional-argument validation for the read endpoints below ---
// Every rev/hash/remote read-endpoint argument here goes through the same
// discipline as git-actions.js's mutating whitelist — so this
// delegates to git-actions.js's real assertSafePositionalArg(value, kind)
// (the single choke point it defines for exactly this), falling back to an
// equivalent local baseline only if that module is unavailable (e.g. a
// stubbed gitActions in a unit test that doesn't care about this specific
// behaviour). This is intentionally the *same* function, not a second copy
// left to drift from it.
const HASH_RE = /^[0-9a-f]{4,40}$/i;
const REF_BASELINE_INVALID_RE = /[\x00-\x1f\x7f]|\.\.|@\{|(^\/)|(\/$)|(\.lock$)/;

function localAssertSafePositionalArg(value: unknown, kind?: string): string {
  const label = kind || 'value';
  if (typeof value !== 'string' || value.length === 0) throw new Error(`${label}: a value is required`);
  if (value.includes('\0')) throw new Error(`${label}: must not contain a NUL byte`);
  if (value.startsWith('-')) throw new Error(`${label}: must not start with '-'`);
  if (kind === 'hash') {
    if (!HASH_RE.test(value)) throw new Error(`${label}: '${value}' is not a valid commit hash`);
  } else if (REF_BASELINE_INVALID_RE.test(value)) {
    throw new Error(`${label}: '${value}' is not a valid reference name`);
  }
  return value;
}

function assertSafePositionalArg(value: unknown, kind?: string): string {
  try {
    const shared = loadGitActions().assertSafePositionalArg;
    if (typeof shared === 'function') return shared(value, kind);
  } catch { /* git-actions.js unavailable (or a test stub without it) — use the local baseline */ }
  return localAssertSafePositionalArg(value, kind);
}

function assertRev(value: unknown, label = 'revision'): string {
  return assertSafePositionalArg(value, label);
}

function assertHash(value: unknown, _label = 'hash'): string {
  return assertSafePositionalArg(value, 'hash');
}

/** Path-traversal containment for a repo-relative file path touching the real worktree. */
function safeRelative(dir: string, relPath: unknown, label = 'path'): { absolute: string; relative: string } {
  if (typeof relPath !== 'string' || !relPath) throw new Error(`${label} is required`);
  const normalized = relPath.replace(/\\/g, '/');
  const absolute = path.resolve(dir, normalized);
  const relative = path.relative(dir, absolute);
  if (!relative || relative.startsWith('..' + path.sep) || path.isAbsolute(relative)) {
    throw new Error(`${label} is outside the repository`);
  }
  return { absolute, relative: relative.split(path.sep).join('/') };
}

// --- Log revspec / ordering ---

function orderArgs(order: unknown): string[] {
  if (order === 'author-date') return ['--author-date-order'];
  if (order === 'topo') return ['--topo-order'];
  return ['--date-order'];
}

function buildRevspec(opts: GraphOptions = {}): string[] | null {
  const args: string[] = [];
  const { branches, tags } = opts;
  const allBranches = !Array.isArray(branches);
  // An explicit branch list restricts the graph to those branches (plus any
  // explicitly picked tags); remote branches and all tags only join when every
  // branch is selected, or all tags when no branch is.
  if (allBranches) {
    args.push('--branches');
    if (opts.showRemote) args.push('--remotes');
  } else {
    for (const name of branches) args.push(assertRev(name, 'branch'));
  }
  if (Array.isArray(tags)) {
    for (const name of tags) args.push(`refs/tags/${assertRev(name, 'tag')}`);
  } else if ((allBranches || !branches.length) && opts.showTags !== false) {
    args.push('--tags');
  }
  // Nothing selected: git would fall back to HEAD, so report no revisions instead.
  if (!args.length && !opts.includeReflogCommits) return null;
  if (opts.includeReflogCommits) args.push('--reflog');
  if (opts.firstParentOnly) args.push('--first-parent');
  return args;
}

// --- Pseudo-commit synthesis ---
//
// Turns a Stash/Uncommitted entry into a commit-shaped row for display. Not
// wired into getProjectGitGraph below: that endpoint's paging (skip/hasMore)
// is defined purely in terms of real commits, and the renderer already does
// its own equivalent merge once it has the real commits plus the separate
// `stashes`/`uncommitted` fields — doing it here too would show every stash
// and the working-tree row twice. Kept as a plain, independently-tested
// formatter in case a future single-page (non-paginated) endpoint wants the
// same row shape without re-deriving it.

export function synthesizeStashPseudoCommit(stash: GraphStash): GraphCommit {
  return {
    hash: stash.hash,
    shortHash: stash.hash.slice(0, 7),
    parents: stash.baseCommitHash ? [stash.baseCommitHash] : [],
    authorName: stash.branch ? `stash@{${stash.index}} on ${stash.branch}` : `stash@{${stash.index}}`,
    authorEmail: '',
    authorDate: stash.date,
    committerName: '',
    committerEmail: '',
    commitDate: stash.date,
    subject: stash.message,
    isHead: false,
    refs: { heads: [], remotes: [], tags: [] },
    kind: 'stash',
    stashIndex: stash.index,
  };
}

export function synthesizeUncommittedPseudoCommit(headHash: string | null | undefined, uncommitted: GraphUncommitted | null | undefined): GraphCommit {
  const now = new Date().toISOString();
  return {
    hash: '#uncommitted',
    shortHash: '#uncommit',
    parents: headHash ? [headHash] : [],
    authorName: '*',
    authorEmail: '',
    authorDate: now,
    committerName: '*',
    committerEmail: '',
    commitDate: now,
    subject: `Uncommitted Changes (${uncommitted ? uncommitted.changeCount : 0})`,
    isHead: false,
    refs: { heads: [], remotes: [], tags: [] },
    kind: 'uncommitted',
  };
}

/** Merge stash/uncommitted pseudo-commits into the loaded commit window. */
export function interleavePseudoCommits(commits: GraphCommit[], { stashes = [], uncommitted = null, headHash = null }: InterleaveOptions = {}): GraphCommit[] {
  const byHash = new Map(commits.map((c, i) => [c.hash, i]));
  const out = commits.slice();
  // Insert each stash directly above its base commit's row, when that base
  // commit is actually part of this loaded window. A stash whose base commit
  // is outside the current page is still reported in `stashes` (for the
  // stash list / menus) but is not mis-positioned into this page's rows —
  // a documented simplification, not silently wrong placement.
  const insertions: Array<{ at: number; commit: GraphCommit }> = [];
  for (const stash of stashes) {
    const pseudo = synthesizeStashPseudoCommit(stash);
    const idx = stash.baseCommitHash == null ? undefined : byHash.get(stash.baseCommitHash);
    if (idx !== undefined) insertions.push({ at: idx, commit: pseudo });
  }
  insertions.sort((a, b) => a.at - b.at);
  let offset = 0;
  for (const { at, commit } of insertions) {
    out.splice(at + offset, 0, commit);
    offset += 1;
  }
  if (uncommitted) {
    out.unshift(synthesizeUncommittedPseudoCommit(headHash, uncommitted));
  }
  return out;
}

// --- Uncommitted changes (built from git.js's already-exported primitives —
// no new frozen git.js function needed for this) ---

const UNTRACKED_STAT_MAX_BYTES = 2 * 1024 * 1024;

function countFileLines(absolutePath: string): number {
  try {
    const stat = fs.statSync(absolutePath);
    if (!stat.isFile() || stat.size > UNTRACKED_STAT_MAX_BYTES) return 0;
    const content = fs.readFileSync(absolutePath);
    if (content.includes(0)) return 0; // binary
    if (!content.length) return 0;
    return content.toString('utf8').split('\n').length - (content.at(-1) === 10 ? 1 : 0);
  } catch { return 0; }
}

function parseNumstat(output: unknown): Map<string, { insertions: number; deletions: number }> {
  const byPath = new Map<string, { insertions: number; deletions: number }>();
  for (const line of String(output || '').split('\n')) {
    if (!line) continue;
    const [ins, del, ...rest] = line.split('\t');
    const filePath = rest.join('\t');
    if (!filePath) continue;
    const arrow = filePath.split(' => ');
    const finalPath = arrow.length > 1 ? arrow[1].replace(/[{}]/g, '').trim() : filePath;
    byPath.set(finalPath, {
      insertions: ins === '-' ? 0 : Number(ins) || 0,
      deletions: del === '-' ? 0 : Number(del) || 0,
    });
  }
  return byPath;
}

const STATUS_ARGS: string[] = ['-c', 'core.quotepath=false', '--no-optional-locks', 'status', '--porcelain=v1', '-z', '--untracked-files=all'];

/**
 * `git status -z`, untrimmed. A trim would eat the leading space of the
 * first record (" M a.txt", a change not staged yet) and shift its path by
 * one character ("a.txt" read as ".txt").
 */
function workingTreeStatus(dir: string): Promise<string> {
  return typeof git.runRaw === 'function' ? git.runRaw(STATUS_ARGS, dir) : git.run(STATUS_ARGS, dir);
}

async function buildUncommitted(dir: string): Promise<GraphUncommitted | null> {
  const raw = await workingTreeStatus(dir);
  const changes = git.parsePorcelain(raw);
  if (!changes.length) return null;

  let numstat = new Map<string, { insertions: number; deletions: number }>();
  try {
    const out = await git.run(['-c', 'core.quotepath=false', '--no-optional-locks', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '--numstat', 'HEAD'], dir);
    numstat = parseNumstat(out);
  } catch { /* unborn HEAD or nothing staged against HEAD yet */ }

  const files: GraphChangedFile[] = changes.map((change) => {
    const stat = numstat.get(change.path) || null;
    let insertions = stat ? stat.insertions : 0;
    let deletions = stat ? stat.deletions : 0;
    if (change.status === 'untracked' && !stat) {
      insertions = countFileLines(path.resolve(dir, change.path));
    }
    return {
      path: change.path,
      oldPath: change.oldPath,
      status: change.status,
      insertions,
      deletions,
    };
  });

  // What a commit would take now (a conflict is not staged until resolved).
  const stagedCount = changes.filter((change) => change.staged && change.status !== 'conflicted').length;
  return { changeCount: files.length, changes: files, stagedCount };
}

// --- Read endpoints ---

/** Current HEAD commit hash, or null on an unborn HEAD. Works whether HEAD is attached or detached. */
async function currentHeadHash(dir: string): Promise<string | null> {
  try { return await git.run(['--no-optional-locks', 'rev-parse', 'HEAD'], dir); } catch { return null; }
}

/** getProjectGitGraph — assembles commits+refs+stashes+uncommitted, paged. */
export async function getProjectGitGraph(dir: string, opts: GraphOptions = {}) {
  const limit = Math.max(1, Math.min(5000, Number(opts.limit) || 300));
  const skip = Math.max(0, Number(opts.skip) || 0);
  const order = opts.order === 'author-date' || opts.order === 'topo' ? opts.order : 'date';

  const revspec = buildRevspec(opts);
  const [raw, headHash] = await Promise.all([
    revspec ? git.logWithParents(dir, { revspec, order, skip, limit: limit + 1 }) : [],
    currentHeadHash(dir),
  ]);
  const hasMore = raw.length > limit;
  const commits = raw.slice(0, limit);

  let refs: GraphRefs | null = null;
  if (!opts.refsUnchanged) {
    refs = await git.forEachRef(dir);
    // showTags only gated the log traversal above (whether a tag-only commit
    // is reachable at all); the ref set itself always comes back with every
    // tag, so "Show Tags" off must also strip them here or every tag pill
    // stays visible regardless of the toggle.
    if (opts.showTags === false) refs.tags = [];
    applyRefsToCommits(commits, refs, headHash);
  } else {
    markHead(commits, headHash);
  }

  let stashes: GraphStash[] = [];
  if (opts.showStashes !== false) {
    try { stashes = await git.stashList(dir); } catch (err) { log.info?.('[git-graph] stashList failed', (err as Error).message); }
  }

  let uncommitted: GraphUncommitted | null = null;
  if (opts.showUncommittedChanges !== false) {
    try { uncommitted = await buildUncommitted(dir); } catch (err) { log.info?.('[git-graph] uncommitted diff failed', (err as Error).message); }
  }

  // `commits` here is real commits only — see the note above
  // synthesizeStashPseudoCommit for why the stash/uncommitted rows aren't
  // merged into it at this layer.
  return { ok: true, commits, refs, stashes, uncommitted, hasMore };
}

function markHead(commits: GraphCommit[], headHash: string | null): void {
  if (!headHash) return;
  const c = commits.find(item => item.hash === headHash);
  if (c) c.isHead = true;
}

// forEachRef (git.js) reports `isHead` per local-branch entry, but that
// only tells us *which branch* is checked out, not the commit HEAD actually
// points at while detached — so commit-level isHead is always derived from
// the separately rev-parsed headHash, never from refs.heads[].isHead.
function applyRefsToCommits(commits: GraphCommit[], refs: GraphRefs | null, headHash: string | null): void {
  if (!refs) return;
  const byHash = new Map(commits.map(c => [c.hash, c]));
  for (const head of refs.heads || []) {
    const c = byHash.get(head.hash);
    if (c) {
      c.refs = c.refs || { heads: [], remotes: [], tags: [] };
      c.refs.heads.push(head.name);
    }
  }
  for (const remote of refs.remotes || []) {
    const c = byHash.get(remote.hash);
    if (c) {
      c.refs = c.refs || { heads: [], remotes: [], tags: [] };
      c.refs.remotes.push({ remote: remote.remote, name: remote.name });
    }
  }
  for (const tag of refs.tags || []) {
    const c = byHash.get(tag.hash);
    if (c) {
      c.refs = c.refs || { heads: [], remotes: [], tags: [] };
      c.refs.tags.push(tag.name);
    }
  }
  markHead(commits, headHash);
}

async function diffNameStatusAndStat(dir: string, fromRev: unknown, toRevOrNull: unknown): Promise<GraphChangedFile[]> {
  const fromRevision = assertRev(fromRev, 'fromRev');
  const uncommitted = toRevOrNull === null || toRevOrNull === '#uncommitted' || toRevOrNull === undefined;
  const toArgs = uncommitted ? [] : [assertRev(toRevOrNull, 'toRev')];

  // `git diff` never reports a file it has no tracked blob for on either
  // side, so a plain diff against the working tree always omits untracked
  // files — listed here separately and merged in below, the same way
  // buildUncommitted() already does for the Uncommitted Changes row's own
  // file count.
  const [nameStatusRaw, numstatRaw, untrackedRaw] = await Promise.all([
    git.run(['-c', 'core.quotepath=false', '--no-optional-locks', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M', '--name-status', '-z', fromRevision, ...toArgs], dir),
    git.run(['-c', 'core.quotepath=false', '--no-optional-locks', 'diff', '--no-color', '--no-ext-diff', '--no-textconv', '-M', '--numstat', '-z', fromRevision, ...toArgs], dir),
    uncommitted
      ? git.run(['-c', 'core.quotepath=false', '--no-optional-locks', 'ls-files', '--others', '--exclude-standard', '-z'], dir)
      : Promise.resolve(''),
  ]);

  const statusByPath = new Map<string, GraphChangedFile>();
  const nsFields = nameStatusRaw.split('\0').filter(Boolean);
  for (let i = 0; i < nsFields.length; i += 1) {
    const code = nsFields[i];
    if (!/^[AMDRCU]/.test(code)) continue;
    let filePath = nsFields[++i];
    let oldPath: string | null = null;
    if (/^[RC]/.test(code)) { oldPath = filePath; filePath = nsFields[++i]; }
    const kind = code[0] === 'A' ? 'added' : code[0] === 'D' ? 'deleted'
      : code[0] === 'R' ? 'renamed' : code[0] === 'C' ? 'renamed'
      : code[0] === 'U' ? 'conflicted' : 'modified';
    statusByPath.set(filePath, { path: filePath, oldPath, status: kind, insertions: 0, deletions: 0 });
  }

  const nsNum = numstatRaw.split('\0').filter(Boolean);
  for (let i = 0; i < nsNum.length; i += 1) {
    const insRaw = nsNum[i];
    const parts = insRaw.split('\t');
    const ins = parts[0], del = parts[1];
    let filePath: string | undefined = parts[2];
    if (filePath === undefined) { filePath = nsNum[++i]; }
    let oldPath: string | undefined;
    if (filePath === '' || filePath === undefined) { oldPath = nsNum[++i]; filePath = nsNum[++i]; }
    const entry = statusByPath.get(filePath as string) || statusByPath.get(oldPath as string);
    if (entry) {
      entry.insertions = ins === '-' ? 0 : Number(ins) || 0;
      entry.deletions = del === '-' ? 0 : Number(del) || 0;
    }
  }

  if (uncommitted) {
    for (const filePath of untrackedRaw.split('\0').filter(Boolean)) {
      if (statusByPath.has(filePath)) continue;
      statusByPath.set(filePath, {
        path: filePath, oldPath: null, status: 'untracked',
        insertions: countFileLines(path.resolve(dir, filePath)), deletions: 0,
      });
    }
  }

  return [...statusByPath.values()];
}

export async function getGitGraphCommitDetail(dir: string, hash: unknown) {
  const commitHash = assertHash(hash, 'hash');
  const fields = ['%H', '%h', '%P', '%an', '%ae', '%aI', '%cn', '%ce', '%cI', '%s'].join('%x00');
  const raw = await git.run(['--no-optional-locks', 'log', '-1', '--no-color', '--no-show-signature', `--pretty=format:${fields}%x00%b`, commitHash], dir);
  const parts = raw.split('\0');
  const [rawHash, shortHash, parentsRaw, authorName, authorEmail, authorDate, committerName, committerEmail, commitDate, subject] = parts;
  const body = parts.slice(10).join('\0');
  const parents = parentsRaw ? parentsRaw.split(' ').filter(Boolean) : [];
  const fromRev = parents[0] || EMPTY_TREE_HASH;
  const files = await diffNameStatusAndStat(dir, fromRev, rawHash);
  return {
    ok: true,
    commit: {
      hash: rawHash, shortHash, parents,
      authorName, authorEmail, authorDate,
      committerName, committerEmail, commitDate,
      subject, body,
      isHead: false,
      refs: { heads: [], remotes: [], tags: [] },
    },
    files,
  };
}

export async function getGitGraphCompareDetail(dir: string, fromHash: unknown, toHash?: unknown) {
  assertHash(fromHash, 'fromHash');
  if (toHash !== null && toHash !== undefined) assertHash(toHash, 'toHash');
  const files = await diffNameStatusAndStat(dir, fromHash, toHash ?? null);
  return { ok: true, files };
}

export async function getGitGraphFileAtRevision(dir: string, rev: unknown, relPath: unknown) {
  const revision = assertRev(rev, 'rev');
  const { relative } = safeRelative(dir, relPath, 'path');
  const content = await git.blobAtRevision(dir, revision, relative);
  return { ok: true, content };
}

export async function getGitGraphFileDiffBetween(dir: string, fromRev: unknown, toRevOrNull: unknown, relPath: unknown) {
  const fromRevision = assertRev(fromRev, 'fromRev');
  const { relative, absolute } = safeRelative(dir, relPath, 'path');
  let oldContent = '';
  try { oldContent = await git.blobAtRevision(dir, fromRevision, relative); } catch { oldContent = ''; }

  let newContent = '';
  if (toRevOrNull === null || toRevOrNull === undefined) {
    try { newContent = fs.readFileSync(absolute, 'utf8'); } catch { newContent = ''; }
  } else {
    const toRevision = assertRev(toRevOrNull, 'toRev');
    try { newContent = await git.blobAtRevision(dir, toRevision, relative); } catch { newContent = ''; }
  }
  return { ok: true, oldContent, newContent };
}

// --- Repo config ---

function readExternalConfigFile(dir: string): Dict | null {
  try {
    const file = path.join(dir, EXTERNAL_CONFIG_FILE);
    const stat = fs.statSync(file);
    if (!stat.isFile() || stat.size > EXTERNAL_CONFIG_MAX_BYTES) return null;
    const parsed = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!parsed || typeof parsed !== 'object') return null;
    return parsed as Dict;
  } catch { return null; }
}

function pickExternalFields(raw: object): Dict {
  const out: Dict = {};
  for (const key of EXTERNAL_CONFIG_FIELDS) if (key in raw) out[key] = (raw as Dict)[key];
  return out;
}

/** A stable digest of the picked external fields, so a later commit that changes
 * .axiboard-git-graph.json can be told apart from the exact content a user
 * already reviewed and trusted — the trust gate below is keyed on this
 * content, not just on which repo occupies this path — see
 * trustGitGraphRepoConfig/getGitGraphRepoConfig. */
function hashExternalFields(fields: Dict): string {
  return crypto.createHash('sha256').update(JSON.stringify(fields)).digest('hex');
}

function sameHashSet(a: string[] | null | undefined, b: string[] | null | undefined): boolean {
  const sortedA = [...(a || [])].sort().join(',');
  const sortedB = [...(b || [])].sort().join(',');
  return sortedA === sortedB;
}

/**
 * The persisted base config, identity-checked but with the
 * external-file merge NOT yet applied. Every writer (setGitGraphRepoConfig,
 * trustGitGraphRepoConfig) must build on *this*, never on
 * getGitGraphRepoConfig's own return value — that one may already have the
 * external file's fields merged in, and persisting that merged view back
 * would bake a trusted file's contents permanently into the stored config,
 * surviving even after trust is later revoked.
 */
async function getStoredRepoConfigBase(dir: string): Promise<GraphRepoConfig> {
  const stored = store().getSetting(repoConfigKey(dir)) as Partial<GraphRepoConfig> | null | undefined;
  let rootHashes: string[] = [];
  try { rootHashes = await git.rootCommitHashes(dir); } catch { rootHashes = []; }

  if (!stored || !sameHashSet(stored.rootCommitHashes, rootHashes)) {
    // No stored config yet, or a different repository now occupies this path
    // — never inherit its settings.
    const fresh = { ...DEFAULT_REPO_CONFIG, rootCommitHashes: rootHashes };
    store().setSetting(repoConfigKey(dir), fresh);
    return fresh;
  }
  return { ...DEFAULT_REPO_CONFIG, ...stored, rootCommitHashes: rootHashes };
}

/** Read RepoConfig, re-checking repo identity before trusting the cache. */
export async function getGitGraphRepoConfig(dir: string) {
  const base = await getStoredRepoConfigBase(dir);
  let trusted = !!base.trustedExternalConfig;
  let config: GraphRepoConfig = base;
  if (trusted) {
    const ext = readExternalConfigFile(dir);
    if (ext) {
      const picked = pickExternalFields(ext);
      if (hashExternalFields(picked) === base.trustedExternalConfigHash) {
        config = { ...base, ...picked };
      } else {
        // The file has changed since the user actually reviewed and trusted
        // it — a further commit could just as easily be a supply-chain
        // compromise as a legitimate edit, so trust does not silently carry
        // over to new content. Revert to untrusted and drop the stale hash,
        // so gitGraphShowTrustRepoConfigDialog runs again on the new content.
        trusted = false;
        config = { ...base, trustedExternalConfig: false, trustedExternalConfigHash: null };
        store().setSetting(repoConfigKey(dir), config);
      }
    }
  }
  return { ok: true, config, trusted };
}

// --- Patch validation — every field the view round-trips through
// setGitGraphRepoConfig/setGitGraphGlobalPreferences is checked against a
// known-field allow-list and a light type check before it's ever persisted,
// so a caller's typo (or a stale/renamed field from an older build) fails
// loudly instead of quietly living on forever in a stored blob nothing reads
// back. This is deliberately shallow (one predicate per field, no schema
// library) — the fields here are plain, already-enumerated in DEFAULT_REPO_
// CONFIG/DEFAULT_GLOBAL_PREFS above, so a full schema would just restate
// that table a second time. ---

const isBoolean: Validator = (v) => typeof v === 'boolean';
const isBooleanOrNull: Validator = (v) => v === null || typeof v === 'boolean';
const isFiniteNumber: Validator = (v) => typeof v === 'number' && Number.isFinite(v);
const isFiniteNumberOrNull: Validator = (v) => v === null || isFiniteNumber(v);
const isNonEmptyString: Validator = (v) => typeof v === 'string';
const isStringOrNull: Validator = (v) => v === null || typeof v === 'string';
const isPlainObject = (v: unknown): v is Dict => !!v && typeof v === 'object' && !Array.isArray(v);
const isArrayOfStrings: Validator = (v) => Array.isArray(v) && v.every((item) => typeof item === 'string');
const isEnumOf = (...values: string[]): Validator => (v) => values.includes(v as string);

/** {name: string, templateUrl: string}[] — git-graph.customPullRequestProviders. */
const isCustomPullRequestProviderList: Validator = (v) => Array.isArray(v)
  && v.every((entry) => isPlainObject(entry) && typeof entry.name === 'string' && typeof entry.templateUrl === 'string');

const REPO_CONFIG_VALIDATORS: Record<string, Validator> = {
  showRemoteBranches: isBoolean,
  showRemoteHeads: isBoolean,
  showStashes: isBoolean,
  showTags: isBoolean,
  showCommitsOnlyReferencedByTags: isBoolean,
  showUncommittedChanges: isBoolean,
  showUntrackedFiles: isBoolean,
  includeCommitsMentionedByReflogs: isBoolean,
  onlyFollowFirstParent: isBoolean,
  muteMergeCommits: isBoolean,
  muteNonAncestors: isBoolean,
  commitsOrder: isEnumOf('date', 'author-date', 'topo'),
  useMailmap: isBoolean,
  signCommits: isBoolean,
  signTags: isBoolean,
  onLoadScrollToHead: isBoolean,
  onLoadShowCheckedOutBranch: isBoolean,
  onLoadShowSpecificBranches: isArrayOfStrings,
  customDisplayName: isStringOrNull,
  perRemoteVisibility: (v) => isPlainObject(v) && Object.values(v).every(isBoolean),
  issueLinking: (v) => v === null || (isPlainObject(v)
    && (v.regex === undefined || typeof v.regex === 'string')
    && (v.url === undefined || typeof v.url === 'string')
    && (v.useGlobally === undefined || isBoolean(v.useGlobally))),
  pullRequestProvider: (v) => v === null || isPlainObject(v),
  branchDropdownSelection: (v) => v === 'all' || isArrayOfStrings(v),
  columnWidths: (v) => isPlainObject(v) && Object.values(v).every(isFiniteNumber),
  commitDetailsPanelHeight: isFiniteNumberOrNull,
  fetchAvatars: isBooleanOrNull,
  fetchAndPrune: isBoolean,
  fetchAndPruneTags: isBoolean,
  showSignatureStatus: isBoolean,
  fileEncoding: isNonEmptyString,
  codeReview: isPlainObject,
};

/** Fields a patch may carry but that are never taken from it directly —
 * validated as "known" but silently stripped, not type-checked or rejected here.
 * avatarsSelfHostedGitLabHost is here for a different reason than the other
 * two: it's meant to require its own one-time confirmation of exactly which
 * host commit-author emails will be sent to (see setGitGraphAvatarsSelfHostedGitLabHost
 * below), so the generic patch channel — reachable from any script running in
 * the renderer — must never be able to set it, confirmed or not. */
const REPO_CONFIG_SERVER_MANAGED_FIELDS = new Set<string>(['rootCommitHashes', 'trustedExternalConfig', 'trustedExternalConfigHash', 'avatarsSelfHostedGitLabHost']);

const SELF_HOSTED_GITLAB_HOST_RE = /^[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?(\.[a-zA-Z0-9]([a-zA-Z0-9-]*[a-zA-Z0-9])?)*$/;

/**
 * Sets RepoConfig.avatarsSelfHostedGitLabHost directly, bypassing the generic
 * setGitGraphRepoConfig patch path entirely — the only way this field is ever
 * written. Callers (main.js's IPC handler) must only reach this after the
 * user has actually confirmed, in a real dialog naming this exact host, that
 * this repo's commit-author email addresses may be sent to it for avatar
 * lookup; this function itself only validates the host's shape, it does not
 * (and cannot, from here) confirm anything.
 */
export async function setGitGraphAvatarsSelfHostedGitLabHost(dir: string, host: unknown) {
  if (host !== null && (typeof host !== 'string' || !SELF_HOSTED_GITLAB_HOST_RE.test(host))) {
    throw new Error(`'${host}' is not a valid host name`);
  }
  const current = await getStoredRepoConfigBase(dir);
  store().setSetting(repoConfigKey(dir), { ...current, avatarsSelfHostedGitLabHost: host });
  return getGitGraphRepoConfig(dir);
}

function validateRepoConfigPatch(patch: Dict | null | undefined): void {
  const source: Dict = patch || {};
  for (const key of Object.keys(source)) {
    if (REPO_CONFIG_SERVER_MANAGED_FIELDS.has(key)) continue;
    if (!(key in DEFAULT_REPO_CONFIG)) throw new Error(`Unknown Git Graph repository setting: '${key}'`);
    const value = source[key];
    const isValid = REPO_CONFIG_VALIDATORS[key];
    if (value !== undefined && isValid && !isValid(value)) throw new Error(`Invalid value for Git Graph repository setting '${key}'`);
  }
}

export async function setGitGraphRepoConfig(dir: string, patch: Dict = {}) {
  validateRepoConfigPatch(patch);
  const current = await getStoredRepoConfigBase(dir);
  const safePatch = { ...patch };
  for (const key of REPO_CONFIG_SERVER_MANAGED_FIELDS) delete safePatch[key];
  const next = { ...current, ...safePatch };
  store().setSetting(repoConfigKey(dir), next);
  return getGitGraphRepoConfig(dir);
}

export async function trustGitGraphRepoConfig(dir: string, trusted: unknown) {
  const current = await getStoredRepoConfigBase(dir);
  // Pin trust to the exact content the user is reviewing right now (in
  // gitGraphShowTrustRepoConfigDialog) — not just to this repo's identity —
  // so a later, unreviewed commit to the external file can't silently ride
  // in on an old approval (see the matching check in getGitGraphRepoConfig).
  const ext = trusted ? readExternalConfigFile(dir) : null;
  const trustedExternalConfigHash = trusted && ext ? hashExternalFields(pickExternalFields(ext)) : null;
  store().setSetting(repoConfigKey(dir), { ...current, trustedExternalConfig: !!trusted, trustedExternalConfigHash });
  return getGitGraphRepoConfig(dir);
}

/**
 * Writes this repo's shareable Git Graph settings to `.axiboard-git-graph.json`
 * at the repo root — exactly the same EXTERNAL_CONFIG_FIELDS
 * allow-list that readExternalConfigFile()/pickExternalFields() apply on the
 * way back in, so export and the trust-gated import stay symmetric by
 * construction rather than by two lists kept in sync by hand. The write is
 * atomic (write to a sibling temp file, then rename over the target) so a
 * reader — including this same process's next getGitGraphRepoConfig() call —
 * never observes a half-written file.
 */
export async function exportGitGraphRepoConfig(dir: string) {
  const base = await getStoredRepoConfigBase(dir);
  const payload = pickExternalFields(base);
  const file = path.join(dir, EXTERNAL_CONFIG_FILE);
  const tmpFile = path.join(dir, `${EXTERNAL_CONFIG_FILE}.${process.pid}.${Date.now()}.tmp`);
  fs.writeFileSync(tmpFile, `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
  fs.renameSync(tmpFile, file);
  return { ok: true, path: file };
}

// --- User Details — local vs global git identity, read-only here;
// the write path is setUserDetails in git-actions.js. ---

export async function getGitGraphUserDetails(dir: string) {
  return { ok: true, details: await git.userDetails(dir) };
}

// --- Global preferences ---

function mergeOneLevel<T extends object>(base: T, patch: object | null | undefined): Mutable<T> {
  const baseDict = base as Dict;
  const patchDict = (patch || {}) as Dict;
  const out: Dict = { ...baseDict };
  for (const key of Object.keys(patchDict)) {
    const value = patchDict[key];
    const baseValue = baseDict[key];
    if (value && typeof value === 'object' && !Array.isArray(value) && baseValue && typeof baseValue === 'object' && !Array.isArray(baseValue)) {
      out[key] = { ...baseValue, ...value };
    } else {
      out[key] = value;
    }
  }
  return out as Mutable<T>;
}

export function getGitGraphGlobalPreferences() {
  const stored = store().getSetting(GLOBAL_PREFS_KEY) as Partial<GraphGlobalPrefs> | null | undefined;
  const preferences = mergeOneLevel(DEFAULT_GLOBAL_PREFS, stored || {});
  if (stored && stored.dialogDefaults) {
    preferences.dialogDefaults = mergeOneLevel(DEFAULT_GLOBAL_PREFS.dialogDefaults, stored.dialogDefaults);
  }
  return { ok: true, preferences };
}

const GLOBAL_PREFS_VALIDATORS: Record<string, Validator> = {
  dateFormat: isEnumOf('date-time', 'date-only', 'iso', 'iso-date-only', 'relative'),
  dateType: isEnumOf('author', 'commit'),
  graphStyle: isEnumOf('rounded', 'angular'),
  graphColours: isArrayOfStrings,
  columnVisibility: (v) => isPlainObject(v) && ['date', 'author', 'commit'].every((k) => v[k] === undefined || isBoolean(v[k])),
  referenceLabelAlignment: isEnumOf('normal', 'branches-left-tags-right', 'branches-on-graph-tags-right'),
  combineLocalAndRemoteBranchLabels: isBoolean,
  fetchAvatars: isBoolean,
  contextMenuActionsVisibility: isPlainObject,
  repositoryDropdownOrder: isEnumOf('fullPath', 'name', 'attachmentOrder'),
  markdownRendering: isBoolean,
  enhancedAccessibility: isBoolean,
  graphUncommittedChangesStyle: isEnumOf('openAtUncommitted', 'openAtCheckedOutCommit'),
  commitDetailsView: (v) => isPlainObject(v)
    && (v.location === undefined || isEnumOf('inline', 'docked')(v.location))
    && (v.autoCenter === undefined || isBoolean(v.autoCenter)),
  fileViewType: isEnumOf('tree', 'list'),
  compactFolders: isBoolean,
  customBranchGlobPatterns: isArrayOfStrings,
  customPullRequestProviders: isCustomPullRequestProviderList,
  customEmojiShortcodeMappings: isPlainObject,
  initialLoad: isFiniteNumber,
  loadMore: isFiniteNumber,
  loadMoreAutomatically: isBoolean,
};

/** One level down from validateGlobalPrefsPatch below — checks only that every
 * sub-key of a `dialogDefaults` patch names a real dialog (per-field value shape
 * inside each dialog's own defaults object is left to that dialog, same as
 * today; the field this closes is the "typo'd/renamed dialog name silently
 * ignored forever" gap, not a full per-field schema for all 16 dialogs). */
function validateDialogDefaultsPatch(patch: unknown): void {
  if (!isPlainObject(patch)) throw new Error("Invalid value for Git Graph preference 'dialogDefaults'");
  for (const key of Object.keys(patch)) {
    if (!(key in DEFAULT_GLOBAL_PREFS.dialogDefaults)) throw new Error(`Unknown Git Graph dialog default: '${key}'`);
  }
}

function validateGlobalPrefsPatch(patch: Dict | null | undefined): void {
  const source: Dict = patch || {};
  for (const key of Object.keys(source)) {
    if (!(key in DEFAULT_GLOBAL_PREFS)) throw new Error(`Unknown Git Graph preference: '${key}'`);
    const value = source[key];
    if (key === 'dialogDefaults') {
      if (value !== undefined) validateDialogDefaultsPatch(value);
      continue;
    }
    const isValid = GLOBAL_PREFS_VALIDATORS[key];
    if (value !== undefined && isValid && !isValid(value)) throw new Error(`Invalid value for Git Graph preference '${key}'`);
  }
}

export function setGitGraphGlobalPreferences(patch: Dict = {}) {
  validateGlobalPrefsPatch(patch);
  const current = getGitGraphGlobalPreferences().preferences;
  const next = mergeOneLevel(current, patch);
  if (patch.dialogDefaults) next.dialogDefaults = mergeOneLevel(current.dialogDefaults, patch.dialogDefaults as Dict);
  store().setSetting(GLOBAL_PREFS_KEY, next);
  return { ok: true, preferences: next };
}

// --- Remotes / tags ---

export async function getGitGraphRemotes(dir: string) {
  return { ok: true, remotes: await git.remoteList(dir) };
}

export async function getGitGraphTagDetails(dir: string, tagName: unknown) {
  const tag = assertRev(tagName, 'tagName');
  const format = ['%(objectname)', '%(*objectname)', '%(taggername)', '%(taggeremail:trim)', '%(taggerdate:iso-strict)', '%(contents)'].join('%00');
  const raw = await git.run(['--no-optional-locks', 'for-each-ref', `refs/tags/${tag}`, `--format=${format}`], dir);
  if (!raw) throw new Error(`Tag not found: ${tag}`);
  const [objectHash, dereferenced, tagger, email, date, ...rest] = raw.split('\0');
  const message = rest.join('\0');
  const commitHash = dereferenced || objectHash;
  return {
    ok: true,
    tag: { name: tag, tagger: tagger || null, email: email || null, date: date || null, message: message || '', objectHash, commitHash },
  };
}

// --- Avatars (delegated to git-graph-avatars.js) ---

function loadAvatars(): GraphAvatars {
  if (avatarsOverride) return avatarsOverride;
  return require('./git-graph-avatars') as typeof import('./git-graph-avatars');
}

export async function getGitGraphAvatarUrl(dir: string, email: string) {
  const { config } = await getGitGraphRepoConfig(dir);
  const { preferences } = getGitGraphGlobalPreferences();
  const enabled = config.fetchAvatars === null || config.fetchAvatars === undefined ? preferences.fetchAvatars : config.fetchAvatars;
  if (!enabled) return { ok: true, url: null };
  const avatars = loadAvatars();
  try {
    const remotes = await git.remoteList(dir).catch((): GraphRemote[] => []);
    const origin = remotes.find(r => r.name === 'origin') || remotes[0] || null;
    const url = await avatars.getAvatarUrl(email, { originUrl: origin ? origin.url : null, repoConfig: config });
    return { ok: true, url };
  } catch (err) {
    log.info?.('[git-graph] avatar lookup failed', (err as Error).message);
    return { ok: true, url: null };
  }
}

export async function clearAvatarCache() {
  const avatars = loadAvatars();
  return avatars.clearCache();
}

// --- Mutating action dispatcher ---

interface InFlightRecord {
  actionId: string;
  controller: AbortController;
  cancelled: boolean;
  timedOut: boolean;
}

const inFlight = new Map<string, InFlightRecord>(); // folderPath -> the running action

export async function runGitGraphAction(dir: string, actionId: string, params?: Dict) {
  let actions: GraphGitActions['ACTIONS'];
  try {
    actions = loadGitActions().ACTIONS;
  } catch (err) {
    return { error: `Git actions are unavailable: ${(err as Error).message}` };
  }
  const entry = actions && actions[actionId];
  if (!entry || typeof entry.run !== 'function') {
    return { error: `Unknown git graph action: ${actionId}` };
  }
  if (inFlight.has(dir)) {
    return { error: 'An operation is already running for this repository' };
  }

  const controller = new AbortController();
  let timeoutMs = NETWORK_ACTION_IDS.has(actionId) ? NETWORK_ACTION_TIMEOUT_MS : DEFAULT_ACTION_TIMEOUT_MS;
  if (actionId === 'commitStaged') timeoutMs = COMMIT_ACTION_TIMEOUT_MS;
  const record: InFlightRecord = { actionId, controller, cancelled: false, timedOut: false };
  inFlight.set(dir, record);
  const timer = setTimeout(() => { record.timedOut = true; controller.abort(); }, timeoutMs);

  const onProgress = (text: string): void => { try { send('git-graph-action-progress', { folderPath: dir, actionId, text }); } catch {} };

  try {
    const result = await entry.run(dir, params || {}, { signal: controller.signal, onProgress });
    return result && typeof result === 'object' ? { ok: true, ...result } : { ok: true };
  } catch (err) {
    if (record.timedOut) return { error: `git-graph: "${actionId}" timed out` };
    if (record.cancelled) return { error: `git-graph: "${actionId}" was cancelled` };
    return { error: (err as Error | undefined)?.message || String(err) };
  } finally {
    clearTimeout(timer);
    inFlight.delete(dir);
  }
}

export function cancelGitGraphAction(dir: string, actionId?: string) {
  const record = inFlight.get(dir);
  if (!record || (actionId && record.actionId !== actionId)) return { ok: true, cancelled: false };
  record.cancelled = true;
  record.controller.abort();
  return { ok: true, cancelled: true };
}

// --- Repo-change watcher — polling fingerprint of HEAD/packed-refs/refs/*,
// deliberately not relying on fs.watch's inconsistent recursive support. ---

interface WatchState {
  commonDir: string;
  gitDir: string;
  fingerprint: string | null;
  primed: boolean;
  timer: NodeJS.Timeout;
  debounceTimer: NodeJS.Timeout | undefined;
  lastAccess: number;
  statusSignature: string | null;
  statusTimer: NodeJS.Timeout | undefined;
  treeWatcher: fs.FSWatcher | null;
}

const watches = new Map<string, WatchState>(); // folderPath -> its watcher state
let idleSweepTimer: NodeJS.Timeout | null = null;

function statMtime(file: string): number {
  try { return fs.statSync(file).mtimeMs; } catch { return 0; }
}

function computeFingerprint(commonDir: string, gitDir: string = commonDir): string {
  const parts: Array<string | number> = [statMtime(path.join(commonDir, 'HEAD')), statMtime(path.join(commonDir, 'packed-refs')), statMtime(path.join(commonDir, 'index'))];
  // A linked worktree keeps its HEAD and its index apart: without them,
  // staging in one went unnoticed.
  if (gitDir !== commonDir) parts.push(statMtime(path.join(gitDir, 'HEAD')), statMtime(path.join(gitDir, 'index')));
  const refsRoot = path.join(commonDir, 'refs');
  let count = 0;
  const stack: string[] = [refsRoot];
  while (stack.length && count < REFS_WALK_MAX_ENTRIES) {
    const current = stack.pop() as string;
    let entries: fs.Dirent[];
    try { entries = fs.readdirSync(current, { withFileTypes: true }); } catch { continue; }
    for (const entry of entries) {
      if (count >= REFS_WALK_MAX_ENTRIES) break;
      const full = path.join(current, entry.name);
      if (entry.isDirectory()) { stack.push(full); continue; }
      parts.push(`${full}:${statMtime(full)}`);
      count += 1;
    }
  }
  return crypto.createHash('sha1').update(parts.join('|')).digest('hex');
}

// Editing a file never touches .git, so the fingerprint above misses it and
// the Uncommitted Changes row stayed as it was until the next commit or
// ref change. A recursive watch of the working tree (FSEvents on macOS,
// native on Windows) wakes a status check instead; only a change in what
// `git status` reports reaches the window, so builds and editors saving
// the same files over and over cost one status read each.
function watchWorkingTree(dir: string, state: WatchState): void {
  if (process.platform !== 'darwin' && process.platform !== 'win32') return;
  try {
    const watcher = fs.watch(dir, { recursive: true, persistent: false }, (_event, filename) => {
      const name = String(filename || '');
      if (name === '.git' || name.startsWith('.git/') || name.startsWith('.git\\')) return;
      clearTimeout(state.statusTimer);
      state.statusTimer = setTimeout(() => checkWorkingTree(dir), REPO_WATCH_STATUS_DEBOUNCE_MS);
    });
    state.treeWatcher = watcher;
    watcher.on('error', () => {
      try { watcher.close(); } catch {}
      state.treeWatcher = null;
    });
  } catch {
    state.treeWatcher = null;
  }
}

async function checkWorkingTree(folderPath: string): Promise<void> {
  const state = watches.get(folderPath);
  if (!state) return;
  let signature: string;
  try {
    signature = crypto.createHash('sha1').update(await workingTreeStatus(folderPath)).digest('hex');
  } catch { return; }
  if (watches.get(folderPath) !== state || signature === state.statusSignature) return;
  const first = state.statusSignature === null;
  state.statusSignature = signature;
  if (first) return; // the baseline, read when the watch starts
  try { send('git-graph-repo-changed', folderPath, { workingTree: true }); } catch {}
}

function pollOnce(folderPath: string): void {
  const state = watches.get(folderPath);
  if (!state) return;
  const fp = computeFingerprint(state.commonDir, state.gitDir);
  if (!state.primed) { state.fingerprint = fp; state.primed = true; return; }
  if (fp === state.fingerprint) return;
  state.fingerprint = fp;
  clearTimeout(state.debounceTimer);
  state.debounceTimer = setTimeout(() => { try { send('git-graph-repo-changed', folderPath); } catch {} }, REPO_WATCH_DEBOUNCE_MS);
}

function sweepIdleWatches(): void {
  const now = Date.now();
  for (const [folderPath, state] of watches) {
    if (now - state.lastAccess > REPO_WATCH_IDLE_MAX_MS) stopRepoWatch(folderPath);
  }
}

export async function ensureRepoWatch(dir: string): Promise<void> {
  const existing = watches.get(dir);
  if (existing) { existing.lastAccess = Date.now(); return; }
  let commonDir: string;
  let gitDir: string | null;
  try {
    [commonDir, gitDir] = await Promise.all([
      git.gitCommonDir(dir),
      git.run(['rev-parse', '--absolute-git-dir'], dir).catch(() => null),
    ]);
  } catch { return; }
  // The same folder can be spelled two ways (a link in the path): compare what they are.
  const real = (p: string): string => { try { return fs.realpathSync(p); } catch { return p; } };
  if (!gitDir || real(gitDir) === real(commonDir)) gitDir = commonDir;
  const timer = setInterval(() => pollOnce(dir), REPO_WATCH_POLL_MS);
  const state: WatchState = { commonDir, gitDir, fingerprint: null, primed: false, timer, debounceTimer: undefined, lastAccess: Date.now(), statusSignature: null, statusTimer: undefined, treeWatcher: null };
  if (typeof state.timer.unref === 'function') state.timer.unref();
  watches.set(dir, state);
  pollOnce(dir); // establish the baseline fingerprint without firing a spurious change
  checkWorkingTree(dir); // and the working tree's baseline status
  watchWorkingTree(dir, state);

  if (!idleSweepTimer) {
    idleSweepTimer = setInterval(sweepIdleWatches, REPO_WATCH_IDLE_SWEEP_MS);
    if (typeof idleSweepTimer.unref === 'function') idleSweepTimer.unref();
  }
}

export function stopRepoWatch(dir: string): void {
  const state = watches.get(dir);
  if (!state) return;
  clearInterval(state.timer);
  clearTimeout(state.debounceTimer);
  clearTimeout(state.statusTimer);
  if (state.treeWatcher) { try { state.treeWatcher.close(); } catch {} }
  watches.delete(dir);
}

export function stopAllRepoWatches(): void {
  for (const folderPath of [...watches.keys()]) stopRepoWatch(folderPath);
  if (idleSweepTimer) { clearInterval(idleSweepTimer); idleSweepTimer = null; }
}
