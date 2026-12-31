// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the merge queue's tools do for a session. It acts on the worktree it runs in and on no other: the tools take no
// folder, and the main checkout is refused. Who it is comes from the app, never from the agent.

import { qualityHooks } from '../agents/quality/hooks';
import { changesConfig } from './config-guard';
import { QueueError } from './engine';
import type { QueueEngine, QueueEntry, QueueStatus, Submission } from './engine';
import { cardText, nextStepOf, reasonText, titleOf } from './outcome-text';
import { isLapsed } from './orphans';
import type { Outcomes } from './outcomes';
import { addressFor, ownerOf } from './session-place';
import type { Place, SessionHost } from './session-place';
import type { Update } from './update';
import { commitOf } from './worktree-git';
import type { RunGit } from './worktree-git';

export interface LandingDeps {
  engine: QueueEngine;
  git: RunGit;
  host: SessionHost;
  outcomes: Outcomes;
  /** The rejected entry a session was started to fix, and where its tries go when a commit takes an entry's place. */
  fixes: {
    assigned(projectId: string, owner: string): string | null;
    replaced(projectId: string, from: string, to: string): void;
  };
  /** Why the queue of a project does not move, and whether it waits for the user (service.ts view). */
  view: (projectId: string) => { problem?: string | null; drain?: string };
  update: (folder: string) => Promise<Update>;
  /** Resolves after a moment, or at once when the signal aborts. */
  pause: (ms: number, signal: AbortSignal | undefined) => Promise<void>;
  now: () => number;
}

/** A session in its worktree. */
export interface Lander extends Place {
  sessionId: string;
  /** `name@squad`, and the session's link. */
  owner: string;
  link: string;
}

const POLL_MS = 3000;
const MAX_FILES = 20;

const listed = (files: string[]): string => {
  const more = files.length > MAX_FILES ? `, and ${files.length - MAX_FILES} more` : '';
  return files.slice(0, MAX_FILES).join(', ') + more;
};

/** The one next step for what kept a commit out. */
const STEPS: Partial<Record<QueueError['code'], string>> = {
  dirty: 'Commit these files, then call land again.',
  conflict: 'Solve these files, git add them, git commit --no-edit, then call land.',
  'preflight-conflict': 'Call update_from_main and follow what it says.',
};

/** A refusal of the queue, with its files and what to do. */
export function refusalText(err: QueueError): string {
  const files = err.files.length ? `\nFiles: ${listed(err.files)}` : '';
  const step = STEPS[err.code] ? `\nNext: ${STEPS[err.code]}` : '';
  return `${err.message}${files}${step}`;
}

const NEEDS_WORKTREE = (root: string): string => 'This session runs in the main folder of the repository, which the merge queue does not take from. ' + `Work in a worktree: call start_session with worktree: "<branch>" and folder: "${root}", and give it the task.`;

/** The session as the queue knows it; refused in the main checkout. */
export async function landerOf(deps: Pick<LandingDeps, 'git' | 'host'>, place: Place, sessionId: string): Promise<Lander> {
  const { code, stdout } = await deps.git(['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'], place.folder);
  const [own, common] = stdout.trim().split('\n');
  if (code !== 0 || own === common) throw new QueueError('refused', NEEDS_WORKTREE(place.repository.root));
  const owner = ownerOf(addressFor(deps.host, sessionId));
  return { ...place, sessionId, owner, link: `axiboard://session/${sessionId}` };
}

const time = (entry: QueueEntry): number => entry.submittedAt ?? 0;

/** The entries the session sent, oldest first. */
function mine(status: QueueStatus, { owner, link }: Lander): QueueEntry[] {
  return status.entries.filter((entry) => entry.submittedBy === owner || entry.session === link).sort((a, b) => time(a) - time(b));
}

/** The session's last entry when it was rejected and is still its to deal with. */
function rejectedOf(status: QueueStatus, lander: Lander): QueueEntry | null {
  const last = mine(status, lander).at(-1);
  if (last?.state !== 'rejected' || last.reason === 'cancelled') return null;
  return last.owner === null || last.owner === lander.owner ? last : null;
}

/** Its own rejected entry, or else the one it was started to fix. */
function toFix({ fixes }: LandingDeps, status: QueueStatus, lander: Lander): QueueEntry | null {
  const own = rejectedOf(status, lander);
  if (own) return own;
  const id = fixes.assigned(lander.projectId, lander.owner);
  return status.entries.find((entry) => entry.id === id && entry.state === 'rejected' && entry.reason !== 'cancelled') ?? null;
}

const isWaiting = (entry: QueueEntry): boolean => entry.state === 'queued' || entry.state === 'verifying';

/** The place in the queue, from 1; null for an entry that does not wait. */
function positionOf(status: QueueStatus, id: string): number | null {
  const at = status.entries
    .filter(isWaiting)
    .sort((a, b) => time(a) - time(b))
    .findIndex((entry) => entry.id === id);
  return at < 0 ? null : at + 1;
}

/** An entry as the session is told of it. */
function told(status: QueueStatus, entry: QueueEntry) {
  const { id, state, reason } = entry;
  const position = positionOf(status, id);
  return {
    id,
    title: titleOf(entry),
    state,
    ...(position === null ? {} : { position }),
    ...(state === 'rejected' ? { reason: reasonText(reason), next: reason === 'cancelled' ? 'Call land again if it should land.' : nextStepOf(reason) } : {}),
    ...(entry.landedCommit ? { landedCommit: entry.landedCommit } : {}),
  };
}

/** What of the queue keeps a commit from moving. */
function queueState(deps: LandingDeps, { projectId }: Lander, status: QueueStatus) {
  const { problem, drain } = deps.view(projectId);
  return {
    target: status.targetBranch,
    ...(status.paused ? { paused: 'The queue is paused: nothing lands until the user resumes it.' } : {}),
    ...(drain === 'awaiting-approval' ? { approval: 'A checked batch waits for the user to approve the push.' } : {}),
    ...(problem ? { problem } : {}),
  };
}

const OUTCOME_COMES = 'The outcome comes as a message: go on with other work, or call wait_for_landing.';
const OTHERS = 'Another session sent this commit already: its outcome goes to that session. Do not send it again.';
const CHANGES_CONFIG = 'This commit changes .mq.toml, which says how the merge queue checks and lands commits: such a change does not go through the queue. ' + 'Take it out of your commits and call land again; if the file has to change, ask the user.';

/** The answer for a commit that waits already, whoever sent it: sending it again would take it from its sender. */
function queuedAlready(status: QueueStatus, lander: Lander, head: string) {
  const entry = status.entries.find((one) => one.commit === head && isWaiting(one));
  if (!entry) return null;
  const own = mine(status, lander).some((one) => one.id === entry.id);
  return { ...told(status, entry), note: own ? `This commit is in the queue already. ${OUTCOME_COMES}` : OTHERS };
}

/** The rejected entry this commit takes the place of; refused when it would only be the same commit again, too soon. */
function replacedBy(deps: LandingDeps, status: QueueStatus, lander: Lander, head: string): QueueEntry | null {
  const rejected = toFix(deps, status, lander);
  // Once its time has passed the queue does not retry it: sending the same commit is the only way left.
  if (rejected && rejected.commit === head && !isLapsed(rejected, deps.now())) {
    throw new QueueError('refused', `This commit was rejected: ${reasonText(rejected.reason)}. ${nextStepOf(rejected.reason)}`);
  }
  return rejected;
}

export async function land(deps: LandingDeps, lander: Lander) {
  const { engine, git, outcomes } = deps;
  const { folder, owner, link, projectId, repository } = lander;
  const before = await engine.status(folder);
  const head = await commitOf(git, folder, 'HEAD');
  const waiting = queuedAlready(before, lander, head);
  if (waiting) return waiting;
  const rejected = replacedBy(deps, before, lander, head);
  if (await changesConfig(git, folder, before.targetBranch, head)) throw new QueueError('refused', CHANGES_CONFIG);
  // A review the project asks before landing (agents/quality/landing.ts).
  const unreviewed = await qualityHooks.landingRefusal({ projectId, folder, commit: head, target: before.targetBranch });
  if (unreviewed) throw new QueueError('refused', unreviewed);
  const replaces = rejected ? { replaces: rejected.id } : {};
  const made: Submission = await engine.submit(folder, { session: link, owner, ...replaces });
  if (rejected) {
    // Before the new one is noted: the same commit sent again has the same id.
    outcomes.forget(projectId, rejected.id);
    deps.fixes.replaced(projectId, rejected.id, made.id);
  }
  outcomes.expect(projectId, made.id, owner);
  const status = await engine.status(folder);
  // A drain may have ended before the entry was noted.
  void outcomes.look(repository.root);
  return {
    id: made.id,
    position: positionOf(status, made.id) ?? 0,
    overlaps: made.overlaps.map(({ entryId, files }) => ({ id: entryId, files: files.slice(0, MAX_FILES) })),
    ...(rejected ? { replaced: rejected.id } : {}),
    ...queueState(deps, lander, status),
    note: OUTCOME_COMES,
  };
}

export async function landingStatus(deps: LandingDeps, lander: Lander) {
  const status = await deps.engine.status(lander.folder);
  return {
    ...queueState(deps, lander, status),
    waiting: status.entries.filter(isWaiting).length,
    yours: mine(status, lander)
      .slice(-5)
      .map((entry) => told(status, entry)),
  };
}

/** The entry a wait is for, by the id it had when the wait began. */
function outcomeOf(deps: LandingDeps, lander: Lander, status: QueueStatus, id: string) {
  const entry = status.entries.find((one) => one.id === id);
  if (entry && isWaiting(entry)) return null;
  deps.outcomes.forget(lander.projectId, id);
  if (!entry) return { id, state: 'gone', next: 'It is not in the queue any more: it was withdrawn or replaced.' };
  return told(status, entry);
}

export async function waitForLanding(deps: LandingDeps, lander: Lander, seconds: number, signal?: AbortSignal) {
  const status = await deps.engine.status(lander.folder);
  const last = mine(status, lander).at(-1);
  if (!last) return { yours: [], note: 'Nothing of this session is in the queue. Call land first.' };
  const release = deps.outcomes.hold(last.id);
  try {
    return await ended(deps, lander, { id: last.id, status, end: deps.now() + seconds * 1000, signal });
  } finally {
    release();
    // What ended too late for the answer is told as a message.
    void deps.outcomes.look(lander.repository.root);
  }
}

interface Waiting {
  id: string;
  status: QueueStatus;
  end: number;
  signal: AbortSignal | undefined;
}

async function ended(deps: LandingDeps, lander: Lander, { id, status: first, end, signal }: Waiting) {
  let status = first;
  for (;;) {
    const outcome = outcomeOf(deps, lander, status, id);
    if (outcome) return { ...outcome, timedOut: false };
    const left = end - deps.now();
    if (left <= 0) return { id, ...queueState(deps, lander, status), timedOut: true };
    await deps.pause(Math.min(POLL_MS, left), signal);
    if (signal?.aborted) throw new QueueError('stopped', 'The call was cancelled.');
    status = await deps.engine.status(lander.folder);
  }
}

/** The session's own failure, or the one it was started to fix: taking another's would put its next commit in that one's place. */
export async function takeFailure(deps: LandingDeps, lander: Lander): Promise<string> {
  const { engine } = deps;
  const { folder, owner, link, projectId } = lander;
  const rejected = toFix(deps, await engine.status(folder), lander);
  if (!rejected) return 'You have no rejected commit to deal with.';
  const assigned = deps.fixes.assigned(projectId, owner) === rejected.id;
  const claimed = engine.claim(folder, { entryId: rejected.id, owner, session: link });
  // The queue may refuse the claim, to a fixer or once the sender's time has passed: the card is read without one.
  let readAlone = assigned;
  const claim = await claimed.catch((err: unknown) => {
    if (!assigned && !(err instanceof QueueError && err.code === 'claimed')) throw err;
    readAlone = true;
    return null;
  });
  const card = claim?.card ?? (readAlone ? (await engine.failures(folder, { entryId: rejected.id })).at(0) : null);
  if (!claim && !card) return 'You have no rejected commit to deal with.';
  return `${cardText(rejected.id, rejected.reason, card ?? null)}\nNext: ${nextStepOf(rejected.reason)}`;
}

export async function withdraw(deps: LandingDeps, lander: Lander) {
  const { engine, outcomes } = deps;
  const status = await engine.status(lander.folder);
  const waiting = mine(status, lander).filter(isWaiting);
  const rejected = rejectedOf(status, lander);
  const wanted = waiting.length || !rejected ? waiting : [rejected];
  const withdrawn: string[] = [];
  // The newest first: an older one may hold a newer one back.
  for (const { id } of wanted.reverse()) {
    // Struck off before: the session asked for it, and needs no message.
    outcomes.forget(lander.projectId, id);
    try {
      await engine.cancel(lander.folder, id);
    } catch (err) {
      outcomes.expect(lander.projectId, id, lander.owner);
      throw err;
    }
    withdrawn.push(id);
  }
  return { withdrawn, ...(withdrawn.length ? {} : { note: 'Nothing of this session was in the queue.' }) };
}

export async function updateFromMain(deps: LandingDeps, lander: Lander) {
  const { state, targetBranch, files, nextStep } = await deps.update(lander.folder);
  return { state, ...(targetBranch ? { target: targetBranch } : {}), ...(files.length ? { files: files.slice(0, MAX_FILES) } : {}), nextStep };
}
