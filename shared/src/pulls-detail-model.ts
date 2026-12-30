// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An open pull request as GitHub's page shows it: its tabs, conversation, review, checks, files and sidebar, on the
// phone and on the terminal. Pure: no screen, no call.
import { treeRows, type TreeRow } from './git-tree';
import type {
  PullRequestFile,
  PullRequest,
  TimelineCommit,
  TimelineEvent,
  TimelineItem,
  ReviewThread,
  PullRequestHead,
  CommitsAnswer,
  CheckBucket,
  ChecksAnswer,
  BranchesAnswer,
  EditParams,
  PullRequestReaction as Reaction,
  PullRequestReactionContent as ReactionContent,
  PullRequestHideReason as HideReason,
  PullRequestMessage as Message,
  PullRequestCommit as Commit,
  PullRequestCheck as Check,
  PullRequestReviewEvent as ReviewEvent,
} from './remote/dto-review';

// --- An open pull request's files ---

/** How the files are laid out; a tree at first, as on the desktop. Every diff starts closed. */
type FileView = 'tree' | 'list';
const DEFAULT_FILE_VIEW: FileView = 'tree';

/** The four tools over the files, icons whose names these are (shown on a long press). */
const FILE_TOOLS = {
  expandAll: 'Expand all',
  collapseAll: 'Collapse all',
  tree: 'View as tree',
  list: 'View as list',
} as const;

// --- An open pull request, as GitHub's page shows it (pull-request-detail.js on the desktop) ---

type DetailTab = 'conversation' | 'commits' | 'checks' | 'files';
const DETAIL_TABS: readonly { key: DetailTab; label: string; short: string }[] = [
  { key: 'conversation', label: 'Conversation', short: 'Conversation' },
  { key: 'commits', label: 'Commits', short: 'Commits' },
  { key: 'checks', label: 'Checks', short: 'Checks' },
  { key: 'files', label: 'Files changed', short: 'Files' },
];

const REACTIONS: readonly { content: ReactionContent; emoji: string; label: string }[] = [
  { content: 'THUMBS_UP', emoji: '👍', label: 'Thumbs up' },
  { content: 'THUMBS_DOWN', emoji: '👎', label: 'Thumbs down' },
  { content: 'LAUGH', emoji: '😄', label: 'Laugh' },
  { content: 'HOORAY', emoji: '🎉', label: 'Hooray' },
  { content: 'CONFUSED', emoji: '😕', label: 'Confused' },
  { content: 'HEART', emoji: '❤️', label: 'Heart' },
  { content: 'ROCKET', emoji: '🚀', label: 'Rocket' },
  { content: 'EYES', emoji: '👀', label: 'Eyes' },
];

const HIDE_REASONS: readonly { key: HideReason; label: string }[] = [
  { key: 'OUTDATED', label: 'Outdated' },
  { key: 'RESOLVED', label: 'Resolved' },
  { key: 'DUPLICATE', label: 'Duplicate' },
  { key: 'OFF_TOPIC', label: 'Off-topic' },
  { key: 'SPAM', label: 'Spam' },
  { key: 'ABUSE', label: 'Abuse' },
];

const REVIEW_EVENTS: readonly { key: ReviewEvent; label: string; help: string }[] = [
  { key: 'COMMENT', label: 'Comment', help: 'General feedback, without approving.' },
  { key: 'APPROVE', label: 'Approve', help: 'Feedback, and approval to merge.' },
  { key: 'REQUEST_CHANGES', label: 'Request changes', help: 'Feedback that must be addressed before merging.' },
];

/** Which review choices are open: on one's own pull request GitHub takes only Comment. */
function reviewChoices(mine: boolean): { key: ReviewEvent; label: string; help: string; disabled: boolean }[] {
  return REVIEW_EVENTS.map((event) => ({ ...event, disabled: mine && event.key !== 'COMMENT' }));
}

/** Why a review cannot be sent yet, or null. */
function reviewProblem(event: ReviewEvent, body: string, mine: boolean): string | null {
  if (mine && event !== 'COMMENT') return 'GitHub does not let you approve or request changes on your own pull request.';
  if (event !== 'APPROVE' && !body.trim()) return 'Write what the review says.';
  return null;
}

/** Why a title cannot be saved, or null: as GitHub, not empty, one line, at most 256 characters. */
function titleProblem(title: string): string | null {
  const text = title.trim();
  if (!text) return 'A title cannot be empty.';
  if (/[\r\n]/.test(title)) return 'A title is one line.';
  if (text.length > 256) return 'A title is at most 256 characters.';
  return null;
}

function commitsCount(pr: { commitCount?: number }, head: PullRequestHead | undefined, commits: CommitsAnswer | undefined): number | null {
  if (commits?.ok) return commits.totalCount ?? commits.commits?.length ?? null;
  return head?.commitCount ?? pr.commitCount ?? null;
}

/** The tabs' counts: the conversation's own once read, else the list's; the checks once read. */
function detailCounts(pr: Pick<PullRequest, 'changedFiles'> & { comments?: number; commitCount?: number }, head: PullRequestHead | undefined, commits: CommitsAnswer | undefined, checks: ChecksAnswer | undefined): Record<DetailTab, number | null> {
  const run = checks?.ok ? (checks.checks?.length ?? 0) : null;
  return { conversation: head?.comments ?? pr.comments ?? null, commits: commitsCount(pr, head, commits), checks: run, files: pr.changedFiles };
}

function isMessage(item: TimelineItem): item is Message {
  return item.kind === 'comment' || item.kind === 'review' || item.kind === 'review-comment' || item.kind === 'description';
}

type TimelineBlock = { kind: 'message'; key: string; message: Message } | { kind: 'review-line'; key: string; message: Message } | { kind: 'commits'; key: string; commits: TimelineCommit[] } | { kind: 'event'; key: string; event: TimelineEvent } | { kind: 'thread'; key: string; thread: ReviewThread };

/**
 * The timeline as GitHub shows it: commits in a row grouped, each review with
 * its threads under it (a review that is only its threads as one line), and
 * the threads whose review is on a page not read yet at the end, once every
 * page is read.
 */
function timelineBlocks(items: readonly TimelineItem[], threads: readonly ReviewThread[], hasNextPage: boolean): TimelineBlock[] {
  const blocks: TimelineBlock[] = [];
  const byReview = new Map<string | null, ReviewThread[]>();
  for (const thread of threads) byReview.set(thread.reviewId, [...(byReview.get(thread.reviewId) || []), thread]);
  const shown = new Set<string>();
  let commits: TimelineCommit[] = [];
  const flush = () => {
    const first = commits.at(0);
    if (first) blocks.push({ kind: 'commits', key: `c:${first.oid}`, commits });
    commits = [];
  };
  items.forEach((item, index) => {
    if (item.kind === 'commit') {
      commits.push(item);
      return;
    }
    flush();
    if (item.kind === 'event') {
      blocks.push({ kind: 'event', key: `e:${index}`, event: item });
      return;
    }
    const message = item;
    const own = message.kind === 'review' ? byReview.get(message.id) || [] : [];
    if (message.kind === 'review' && !message.body.trim() && own.length && message.state === 'COMMENTED') blocks.push({ kind: 'review-line', key: `m:${message.id}`, message });
    else blocks.push({ kind: 'message', key: `m:${message.id}`, message });
    for (const thread of own) {
      shown.add(thread.id);
      blocks.push({ kind: 'thread', key: `t:${thread.id}`, thread });
    }
  });
  flush();
  if (!hasNextPage) for (const thread of threads) if (!shown.has(thread.id)) blocks.push({ kind: 'thread', key: `t:${thread.id}`, thread });
  return blocks;
}

const someone = (subject: string | null | undefined): string => subject || 'someone';

function dismissed(event: TimelineEvent): string {
  const why = event.message ? `: ${event.message}` : '';
  return `dismissed ${someone(event.subject)}'s review${why}`;
}

const TIMELINE_WORDS: Partial<Record<string, (event: TimelineEvent) => string>> = {
  'force-pushed': (event) => `force-pushed the branch from ${event.from} to ${event.to}`,
  'base-changed': (event) => `changed the base branch from ${event.from} to ${event.to}`,
  renamed: (event) => `changed the title from “${event.from}” to “${event.to}”`,
  closed: () => 'closed this',
  reopened: () => 'reopened this',
  merged: (event) => `merged commit ${event.commit} into ${event.to}`,
  ready: () => 'marked this pull request as ready for review',
  draft: () => 'marked this pull request as draft',
  'review-requested': (event) => `requested a review from ${someone(event.subject)}`,
  'review-request-removed': (event) => `removed the review request for ${someone(event.subject)}`,
  'review-dismissed': dismissed,
  labeled: (event) => `added the ${event.label?.name || ''} label`,
  unlabeled: (event) => `removed the ${event.label?.name || ''} label`,
  assigned: (event) => (event.subject === event.actor ? 'self-assigned this' : `assigned ${someone(event.subject)}`),
  unassigned: (event) => `unassigned ${someone(event.subject)}`,
  'branch-deleted': (event) => `deleted the ${event.to} branch`,
  'branch-restored': () => 'restored the head branch',
};

/** One event of the timeline as a sentence, as the desktop words it. */
function eventText(event: TimelineEvent): string {
  const who = event.actor || 'ghost';
  const words = TIMELINE_WORDS[event.type]?.(event);
  return words ? `${who} ${words}` : who;
}

const REVIEW_WORDS: Partial<Record<string, string>> = {
  APPROVED: 'approved these changes',
  CHANGES_REQUESTED: 'requested changes',
  COMMENTED: 'reviewed',
  DISMISSED: 'reviewed (dismissed)',
  PENDING: 'started a review',
};

/** "commented", "approved these changes"… */
function messageVerb(message: Pick<Message, 'kind' | 'state'>): string {
  if (message.kind === 'description') return 'opened this';
  if (message.kind === 'review') return REVIEW_WORDS[message.state || 'COMMENTED'] ?? 'reviewed';
  return 'commented';
}

type MessageAction = 'copy' | 'quote' | 'edit' | 'hide' | 'unhide' | 'web' | 'delete';

type ActedOn = Pick<Message, 'kind' | 'url' | 'can' | 'minimized' | 'id'>;

/** Hide or Unhide, for a comment the account may minimize: not the description, not a review. */
function hideAction(message: ActedOn): MessageAction | null {
  if (!message.can.minimize || !message.id || message.kind === 'description' || message.kind === 'review') return null;
  return message.minimized ? 'unhide' : 'hide';
}

const deletable = (message: ActedOn): boolean => message.can.delete && (message.kind === 'comment' || message.kind === 'review-comment');

/** The "…" of a message: what GitHub lets this account do with it, as on the desktop. */
function messageActions(message: ActedOn): MessageAction[] {
  const linked = !!message.url;
  const offered: (MessageAction | null | false)[] = [linked && 'copy', 'quote', message.can.update && 'edit', hideAction(message), linked && 'web', deletable(message) && 'delete'];
  return offered.filter((action): action is MessageAction => !!action);
}

/** Which kind of comment a change names (comment-edit, comment-delete). */
function commentType(message: Pick<Message, 'kind'>): 'issue' | 'review-comment' | 'review' {
  if (message.kind === 'review') return 'review';
  if (message.kind === 'review-comment') return 'review-comment';
  return 'issue';
}

/** A quote reply: every line behind "> ", then an empty line. */
function quoteText(body: string): string {
  const lines = (body || '').replace(/\r\n/g, '\n').trimEnd().split('\n');
  const quoted = lines.map((line) => (line ? `> ${line}` : '>')).join('\n');
  return `${quoted}\n\n`;
}

/** A reaction on or off in a list of reactions, as it shows before GitHub answers. */
function toggleReaction(reactions: readonly Reaction[], content: ReactionContent): Reaction[] {
  const existing = reactions.find((r) => r.content === content);
  if (!existing) return [...reactions, { content, count: 1, mine: true }];
  if (!existing.mine) return reactions.map((r) => (r === existing ? { ...r, count: r.count + 1, mine: true } : r));
  return reactions.map((r) => (r === existing ? { ...r, count: r.count - 1, mine: false } : r)).filter((r) => r.count > 0);
}

/** The end of a review thread's diff hunk: its header and the last lines, where the comment was made. */
function hunkTail(hunk: string, lines = 5): string {
  const all = (hunk || '').split('\n');
  const head = all[0]?.startsWith('@@') ? [all[0]] : [];
  return [...head, ...all.slice(head.length).slice(-lines)].join('\n');
}

type StatusRow = { tone: 'good' | 'bad' | 'warn' | 'muted'; text: string };

const CHECKS_FAILED: StatusRow = { tone: 'bad', text: 'Some checks were not successful' };
const CHECKS_RUNNING: StatusRow = { tone: 'warn', text: 'Some checks haven’t completed yet' };
const CHECK_ROWS: Partial<Record<string, StatusRow>> = { SUCCESS: { tone: 'good', text: 'All checks have passed' }, FAILURE: CHECKS_FAILED, ERROR: CHECKS_FAILED, PENDING: CHECKS_RUNNING, EXPECTED: CHECKS_RUNNING };
const REVIEW_ROWS: Partial<Record<string, StatusRow>> = { APPROVED: { tone: 'good', text: 'Changes approved' }, CHANGES_REQUESTED: { tone: 'bad', text: 'Changes requested' }, REVIEW_REQUIRED: { tone: 'warn', text: 'Review required' } };

/** What the status box at the end of an open conversation says, and whether Update branch is there. */
function statusRows(head: PullRequestHead): { rows: StatusRow[]; canUpdateBranch: boolean } {
  if (head.state !== 'OPEN') return { rows: [], canUpdateBranch: false };
  const behind = head.mergeStateStatus === 'BEHIND';
  const offered: (StatusRow | false | undefined)[] = [
    CHECK_ROWS[head.checks ?? ''],
    REVIEW_ROWS[head.reviewDecision ?? ''],
    head.mergeable === 'CONFLICTING' && { tone: 'bad', text: `This branch has conflicts with ${head.base} that must be resolved` },
    head.isDraft && { tone: 'muted', text: 'This pull request is still a work in progress' },
    behind && { tone: 'warn', text: 'This branch is out-of-date with the base branch' },
  ];
  return { rows: offered.filter((row): row is StatusRow => !!row), canUpdateBranch: behind && head.can.updateBranch };
}

/** Commits by the day they were made, as GitHub's Commits tab lists them. */
function commitDays(commits: readonly Commit[]): { day: string; commits: Commit[] }[] {
  const days: { day: string; commits: Commit[] }[] = [];
  for (const commit of commits) {
    const date = new Date(commit.date || '');
    const day = Number.isNaN(date.getTime()) ? 'Unknown date' : date.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    let last = days.at(-1);
    if (last?.day !== day) {
      last = { day, commits: [] };
      days.push(last);
    }
    last.commits.push(commit);
  }
  return days;
}

/** "2 failing, 1 in progress, 10 successful" */
function checksSummaryText(summary: Partial<Record<CheckBucket, number>> | undefined): string {
  const s = summary || {};
  const parts: string[] = [];
  if (s.fail) parts.push(`${s.fail} failing`);
  if (s.pending) parts.push(`${s.pending} in progress`);
  if (s.cancelled) parts.push(`${s.cancelled} cancelled`);
  if (s.skipped) parts.push(`${s.skipped} skipped`);
  if (s.pass) parts.push(`${s.pass} successful`);
  return parts.join(', ');
}

/** Checks by workflow (or app), each group with the runs whose failed jobs can run again. */
function checkGroups(checks: readonly Check[]): { name: string; checks: Check[]; failedRuns: number[] }[] {
  const groups: { name: string; checks: Check[]; failedRuns: number[] }[] = [];
  for (const check of checks) {
    const name = check.group || 'Other checks';
    let group = groups.find((g) => g.name === name);
    if (!group) {
      group = { name, checks: [], failedRuns: [] };
      groups.push(group);
    }
    group.checks.push(check);
    if (check.actions && check.runId && check.bucket === 'fail' && !group.failedRuns.includes(check.runId)) group.failedRuns.push(check.runId);
  }
  return groups;
}

/** A finished GitHub Actions job: it has a log and can run again. */
function checkFinishedJob(check: Check): boolean {
  return check.actions && !!check.id && check.status === 'COMPLETED';
}

/** "3m 12s", "45s", "1h 2m". */
function checkDuration(start: string | null | undefined, end: string | null | undefined): string {
  const a = Date.parse(start || '');
  const b = Date.parse(end || '');
  if (!Number.isFinite(a) || !Number.isFinite(b) || b < a) return '';
  const secs = Math.round((b - a) / 1000);
  if (secs < 60) return `${secs}s`;
  const mins = Math.floor(secs / 60);
  if (mins < 60) return `${mins}m ${secs % 60}s`;
  return `${Math.floor(mins / 60)}h ${mins % 60}m`;
}

const toneOf = (mark: string | undefined): 'error' | 'warning' | 'plain' => (mark === 'error' || mark === 'warning' ? mark : 'plain');

/**
 * A job's log for a phone: GitHub Actions' marks read (a group's title kept,
 * its end gone), and only the last `lines`, as a long text is slow to draw.
 */
function logLines(text: string, lines = 400): { lines: { text: string; tone: 'group' | 'error' | 'warning' | 'plain' }[]; cut: boolean } {
  const all = (text || '').split('\n').filter((line) => !line.startsWith('##[endgroup]'));
  const shown = all.slice(-lines);
  return {
    cut: all.length > shown.length,
    lines: shown.map((line) => {
      const group = /^##\[group](.*)$/.exec(line);
      if (group) return { text: `▸ ${group[1]}`, tone: 'group' };
      const mark = /^##\[(error|warning|notice|command|debug)]/.exec(line);
      if (mark) return { text: line.slice(mark[0].length), tone: toneOf(mark[1]) };
      return { text: line, tone: 'plain' };
    }),
  };
}

/** The branches Change base offers: the default first, never the head or the current base. */
function baseChoices(answer: BranchesAnswer | undefined, pr: Pick<PullRequest, 'head' | 'base'>): string[] {
  const names = (answer?.branches || []).filter((name) => name !== pr.head && name !== pr.base);
  const def = answer?.defaultBranch;
  if (def && names.includes(def)) return [def, ...names.filter((n) => n !== def)];
  return names;
}

/** What a sidebar picker saves: the whole set for reviewers (team requests kept), additions and removals for the rest. */
function sideChange(side: 'reviewers' | 'assignees' | 'labels', head: PullRequestHead, chosen: ReadonlySet<string>): EditParams | null {
  if (side === 'reviewers') {
    const before = head.reviewers.filter((r) => r.kind !== 'team').map((r) => r.login);
    const same = before.length === chosen.size && before.every((login) => chosen.has(login));
    if (same) return null;
    return { kind: 'reviewers', pullRequestId: head.id, users: [...chosen], teams: head.reviewers.filter((r) => r.kind === 'team' && r.state === 'REQUESTED').map((r) => r.login) };
  }
  const before = new Set((side === 'labels' ? head.labels : head.assignees).map((x) => x.id));
  const add = [...chosen].filter((id) => !before.has(id));
  const remove = [...before].filter((id) => !chosen.has(id));
  if (!add.length && !remove.length) return null;
  return { kind: side, pullRequestId: head.id, add, remove };
}
/** A label's colour as GitHub gives it (six hex digits), or null. */
function labelHex(color: string): string | null {
  return /^[0-9a-f]{6}$/i.test(color || '') ? `#${color}` : null;
}

/**
 * The files as rows: a tree as the Git tab draws one (folders first, a chain of single folders on one row, a collapsed
 * folder keeping only its own row), or the list in GitHub's order.
 */
function fileRows(files: readonly PullRequestFile[], view: FileView, collapsed: ReadonlySet<string> = new Set()): TreeRow<PullRequestFile>[] {
  if (view === 'tree') return treeRows(files, { collapsed, compact: true });
  return files.map((file) => ({ kind: 'file', key: file.path, depth: 0, name: file.path.split('/').pop() || file.path, item: file }));
}

export {
  fileRows,
  type FileView,
  DEFAULT_FILE_VIEW,
  FILE_TOOLS,
  type DetailTab,
  DETAIL_TABS,
  REACTIONS,
  HIDE_REASONS,
  REVIEW_EVENTS,
  reviewChoices,
  reviewProblem,
  titleProblem,
  detailCounts,
  isMessage,
  type TimelineBlock,
  timelineBlocks,
  eventText,
  messageVerb,
  type MessageAction,
  messageActions,
  commentType,
  quoteText,
  toggleReaction,
  hunkTail,
  statusRows,
  commitDays,
  checksSummaryText,
  checkGroups,
  checkFinishedJob,
  checkDuration,
  logLines,
  baseChoices,
  sideChange,
  labelHex,
};
