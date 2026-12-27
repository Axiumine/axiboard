// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue in words, on the desktop and on a phone: each state says what happens and what the user can do.
import type { MergeQueueRepositoryDto, MergeQueueStateDto, QueueCheck, QueueFix, QueueItem, QueueLanding, QueueRejection } from './remote/dto-merge-queue';

const WAITING_TITLE = 'Commits and decisions of the merge queue that wait for you';
const WITHDRAW_QUESTION = 'Take this commit out of the queue? It stays in the worktree of its session.';

const REJECTIONS: Record<QueueRejection, string> = {
  'check-failed': 'The check failed with this commit.',
  conflict: 'This commit conflicts with the target branch.',
  dependency: 'A commit it waits for did not land.',
  timeout: 'The check took too long with this commit.',
  abandoned: 'Nobody dealt with this commit in time.',
  unknown: 'The queue did not accept this commit, and gave no reason.',
};

const rejectionText = (reason: QueueRejection): string => REJECTIONS[reason];

/** Who is left with the commit: its session, a fixer, or nobody that is known. */
function whoText({ sessionId, fix, failure }: QueueItem): string {
  if (fix) return fix.sessionId ? 'Its fixer can send a new commit in its place.' : 'Start a fixer to have it taken up.';
  if (!sessionId) return 'No session is known to have sent it.';
  const does = failure?.reason === 'conflict' ? 'solve the conflict in its worktree' : 'fix it and send a new commit';
  return `The session that sent it was told, and can ${does}.`;
}

/** What the user can do with a rejected commit. */
function adviceText(item: QueueItem): string {
  const retry = item.failure?.retry ? 'Retry runs this commit again as it is.' : 'It cannot be retried any more: its time has passed. A session can send the same commit again with land.';
  return `${whoText(item)} ${retry} Withdraw takes it out of the queue; the commit stays in its worktree.`;
}

/** How many things wait for the user: rejected commits, a push to approve, a queue that gave up. */
function waitingCount({ enabled, items, drain }: MergeQueueStateDto): number {
  if (!enabled) return 0;
  const asks = drain === 'awaiting-approval' || drain === 'stopped' ? 1 : 0;
  return items.filter((item) => item.state === 'rejected').length + asks;
}

const commits = (count: number): string => (count === 1 ? '1 commit' : `${count} commits`);

const SENTENCES: ((state: MergeQueueStateDto, pending: number) => string | false)[] = [
  (state) => state.target === null && state.problem === null && 'Reading the queue...',
  (state) => state.target === null && 'The queue cannot be read, so what waits in it is not known.',
  (state) => state.paused && 'Paused: nothing is checked and nothing lands. Sessions can still send commits. Resume to go on.',
  (state) => state.drain === 'awaiting-approval' && `The check passed. Nothing lands on ${state.target} until you approve it.`,
  (state) => state.drain === 'stopped' && 'The queue gave up after several failures. Read why below, then try again.',
  (state) => state.drain === 'retrying' && 'The last attempt failed. The queue tries again by itself.',
  (state) => state.check !== null && `Checking ${commits(state.check.entries.length)}. Those that pass land on ${state.target}.`,
  (state) => state.drain === 'running' && 'Starting the check.',
  (_state, pending) => pending > 0 && `${commits(pending)} waiting to be checked.`,
];
const NOTHING_WAITS = 'Nothing is waiting. Sessions send their commits here when they are ready to land.';

/** What the queue does now, in one line: the first sentence that holds. */
function headline(state: MergeQueueStateDto): string {
  const pending = state.items.filter((item) => item.state === 'queued').length;
  return SENTENCES.map((sentence) => sentence(state, pending)).find((said) => said !== false) ?? NOTHING_WAITS;
}

/** The step of the check and, when a batch failed, how the failing commit is looked for. */
function checkText({ step, search, entries }: QueueCheck, items: readonly QueueItem[]): string[] {
  const titleOf = (id: string): string => items.find((item) => item.id === id)?.title ?? id;
  const named = (ids: string[]): string => ids.map(titleOf).join(', ');
  const running = step ? `Running "${step}" on ${commits(entries.length)}.` : `Preparing ${commits(entries.length)}.`;
  if (!search) return [running];
  const parts: [string, string[]][] = [
    ['Checking now', search.testing],
    ['Passed', search.passed],
    ['Fails the check', search.failed],
    ['Not checked yet', search.waiting],
  ];
  return [running, 'The check failed on these commits together, so the queue splits them in parts to find the one that breaks it.', ...parts.filter(([, ids]) => ids.length).map(([label, ids]) => `${label}: ${named(ids)}.`)];
}

/** Why a queued commit is not being checked, when it waits behind another. */
function waitText({ blockedBy }: QueueItem, items: readonly QueueItem[]): string | null {
  return blockedBy ? `Waits behind a rejected commit: ${items.find((item) => item.id === blockedBy)?.title ?? blockedBy}.` : null;
}

/** Whether a fixer is on a rejected commit. */
const fixText = ({ sessionId }: QueueFix): string => (sessionId ? 'A fixer session is working on it.' : 'Nobody is dealing with it.');

/** The commits that have not landed yet: what an approval is for. */
const pendingOf = (items: readonly QueueItem[]): QueueItem[] => items.filter((item) => item.state === 'queued' || item.state === 'verifying');

const approvalText = (pending: readonly QueueItem[]): string => `Waiting for your yes: ${pending.map((item) => item.title).join(', ')}.`;

const LANDINGS: Record<QueueLanding, (target: string) => string> = {
  direct: (target) => `Commits that pass the check land on ${target} by themselves.`,
  approve: (target) => `Commits that pass the check wait for your yes before they land on ${target}.`,
  integration: (target) => `Commits that pass the check land on ${target}, which one pull request takes to the default branch.`,
};

/** How commits land, and which other projects the queue is for; null until the queue has been read. */
function landingText({ target, landing, sharedWith }: MergeQueueStateDto): string | null {
  if (target === null) return null;
  const shared = sharedWith.length ? ` The queue is shared with ${sharedWith.join(', ')}.` : '';
  return LANDINGS[landing](target) + shared;
}

/** Whether what waits in the queue is not known: there is nothing to pause then. */
const isUnreadable = ({ target, problem }: MergeQueueStateDto): boolean => target === null && problem !== null;

const mainFolderText = (why: string): string => `${why} It is brought up by itself once that is solved.`;

// --- Turning it on and off ---

const QUEUE_INTRO = 'When several sessions work on a repository at once, each sends its finished commit to the merge queue instead of pushing. ' + 'The queue checks the commits together, lands only those that pass, and hands a commit that breaks the check back to the session that sent it.';
const NO_REPOSITORY = 'No folder of this project is in a git repository with a remote named origin, where the queue lands.';
const NO_BRANCH = 'The default branch of origin is not known. Run "git remote set-head origin --auto" in the main folder first.';
const AUTO_FIXER = 'Start a fixer by itself when nobody deals with a rejected commit (one at a time, two at most for a commit)';

/** It needs the branch it starts from, and a check: the one found, or its own file's. */
const canTurnOn = ({ branch, check, ownConfig }: MergeQueueRepositoryDto): boolean => branch !== null && (check !== '' || ownConfig !== null);

/** What checks the batches, with its file or command under it. `computer` is how the app names the one it runs on: "this computer", or "the computer" from a phone. */
function gateText({ ownConfig, check, gate }: MergeQueueRepositoryDto, computer: string): { text: string; code: string | null } {
  if (ownConfig !== null) return { text: `This repository has its own .mq.toml: its checks, hooks and strategy are used as they are, and run on ${computer}.`, code: ownConfig };
  if (check) return { text: `Each batch is checked on ${computer} with this command:`, code: gate };
  return { text: "No command that checks this repository was found. Set the check command of this folder in the software factory's settings first: the queue is only as good as its check.", code: null };
}

/** The ways commits can land, in the order they are offered. */
function landingChoices({ branch }: MergeQueueRepositoryDto, integration: string): { landing: QueueLanding; label: string }[] {
  const target = branch ?? 'the default branch';
  return [
    { landing: 'direct', label: `Land on ${target} by itself` },
    { landing: 'approve', label: `Check, then wait for your yes before landing on ${target}` },
    { landing: 'integration', label: `Land on the branch ${integration} first, and take it to ${target} with one pull request` },
  ];
}

/** The queue is the repository's: another project may have it on already, and its choice of how commits land is shared. */
function sharedText({ shared }: MergeQueueRepositoryDto, landing: QueueLanding): string | null {
  if (!shared) return null;
  const names = shared.projects.join(', ');
  const changes = landing === shared.landing ? '' : ` The way commits land that you chose changes it for ${names} too.`;
  return `The queue of this repository is on for ${names}: its hooks stop direct pushes from this project too, and only a project that turns it on gets the tools for its sessions.${changes}`;
}

/** What turning it on writes; null when it writes nothing. */
function writtenText({ ownConfig, noHooks }: MergeQueueRepositoryDto): string | null {
  const config = ownConfig === null ? 'Writes .mq.toml in the main folder, kept out of git' : null;
  if (noHooks !== null) return config && `${config}.`;
  return config ? `${config}, and two git hooks in the repository.` : 'Installs two git hooks in the repository.';
}

/** What to know before turning it on, a line each. */
function turnOnEffects(repository: MergeQueueRepositoryDto, landing: QueueLanding, integration: string): string[] {
  const target = landing === 'integration' ? integration : (repository.branch ?? 'the target branch');
  const lines = [
    writtenText(repository),
    repository.noHooks ?? `The hooks stop a direct push to ${target}, yours too, and an agent's commit on it in the main folder. A repository with hooks of its own, or with core.hooksPath set, gets none.`,
    landing === 'integration' ? `Creates the branch ${integration} on origin, if it is not there.` : null,
    'Sessions of this project get tools to send their commits, and are told how to use them.',
    `Turning the queue off takes back what was written${repository.shared ? ', once no project of this repository has it on' : ''}.`,
  ];
  return lines.filter((line) => line !== null);
}

const TURN_OFF = 'Turn off the merge queue of this project?';
const TAKEN_BACK = 'Its hooks and its .mq.toml are taken back, and sessions push again as before.';

/** What is asked before it is turned off: who keeps it on, and the commits that will not land. */
function turnOffQuestion({ items, sharedWith }: MergeQueueStateDto): string {
  if (sharedWith.length) return `${TURN_OFF} The queue stays on for ${sharedWith.join(', ')}, which has the same repository: its hooks and its .mq.toml stay, and direct pushes stay stopped.`;
  const waiting = pendingOf(items).length;
  if (!waiting) return `${TURN_OFF} ${TAKEN_BACK}`;
  const lost = waiting === 1 ? '1 commit is waiting: it will not land. It stays in its worktree.' : `${waiting} commits are waiting: they will not land. They stay in their worktrees.`;
  return `${TURN_OFF} ${lost} ${TAKEN_BACK}`;
}

export {
  AUTO_FIXER,
  NO_BRANCH,
  NO_REPOSITORY,
  QUEUE_INTRO,
  WAITING_TITLE,
  WITHDRAW_QUESTION,
  adviceText,
  approvalText,
  canTurnOn,
  checkText,
  fixText,
  gateText,
  headline,
  isUnreadable,
  landingChoices,
  landingText,
  mainFolderText,
  pendingOf,
  rejectionText,
  sharedText,
  turnOffQuestion,
  turnOnEffects,
  waitText,
  waitingCount,
};
