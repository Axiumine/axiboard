// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Queue tab of a project reads: the queue as it is, in the terms of merge-queue-api.d.ts, and before it is
// turned on, what each repository would meet.

import fs from 'fs';
import path from 'path';
import type { MergeQueueSetup, MergeQueueState, QueueCheck, QueueFailure, QueueItem, QueueRejection, QueueSearch } from '../../common/ipc/merge-queue-api';
import { effectiveCheck } from '../factory/folder-detect';
import { gateCommand, INTEGRATION_BRANCH } from './config-file';
import { defaultEngine } from './engine-choice';
import type { Fixers } from './fixers';
import type { ActiveBatch, BisectionNode, FailureCard, QueueEngine, QueueEntry, QueueStatus } from './engine';
import { cleanLog, readTail } from './git-mq-card';
import { INSTALL_COMMAND } from './git-mq-program';
import { noGuards } from './guards';
import { landedToday } from './landed-today';
import { MAX_OVER } from './native/store';
import { isLapsed } from './orphans';
import { repositoryOf } from './repositories';
import type { ProjectQueue } from './service';
import type { Sharer } from './switching';
import { addressOf } from './session-place';
import type { SessionHost } from './session-place';
import { defaultBranch } from './target';
import type { RunGit } from './worktree-git';

export interface TabStateDeps {
  service: { view(projectId: string): ProjectQueue; sharing(projectId: string, repository: string): Sharer[] };
  engine: Pick<QueueEngine, 'failures'>;
  host: Pick<SessionHost, 'squadMembers'>;
  fixers: Pick<Fixers, 'fixOf' | 'auto'>;
}

export interface SetupDeps {
  service: { repositories(projectId: string): Promise<string[]>; sharing(projectId: string, repository: string): Sharer[] };
  git: RunGit;
  /** Where the program is. */
  program: () => string | null;
  platform?: string;
  /** The check command set for a repository of the project, '' when none. */
  checkCommand: (projectId: string, repository: string) => string;
}

const LANDED_LISTED = 10;
const LOG_CHARS = 64 * 1024;
const LINK = 'axiboard://session/';

/** The card of a rejected entry; null when the queue has none or cannot say. */
async function cardOf({ engine }: TabStateDeps, root: string, entryId: string): Promise<FailureCard | null> {
  try {
    return (await engine.failures(root, { entryId })).at(0) ?? null;
  } catch {
    return null;
  }
}

/** The files a conflict's summary names: "rebase conflict in a.txt, src/b.js". */
function conflictFiles(reason: QueueRejection, summary: string): string[] {
  const named = reason === 'conflict' ? summary.split(' conflict in ').at(1) : undefined;
  return named
    ? named
        .split(',')
        .map((file) => file.trim())
        .filter(Boolean)
    : [];
}

/** An entry the tab shows: one that was withdrawn, or whose state this version does not know, is left out. */
type Listed = QueueEntry & { state: QueueItem['state']; reason: QueueRejection | null };

const isListed = (entry: QueueEntry): entry is Listed => entry.state !== 'unknown' && entry.reason !== 'cancelled';

function failureOf(entry: Listed, card: FailureCard | null): QueueFailure {
  const reason = entry.reason ?? 'unknown';
  const summary = card?.summary || entry.summary || '';
  return {
    reason,
    summary,
    gate: card?.gate ?? null,
    failedTest: card?.failedTest ?? null,
    files: conflictFiles(reason, summary),
    hasLog: !!card?.logPath,
    retry: !isLapsed(entry, Date.now()),
  };
}

/** Who sent an entry, and the session when it is still known. */
function senderOf(host: TabStateDeps['host'], { submittedBy, session }: QueueEntry): Pick<QueueItem, 'sender' | 'sessionId'> {
  const address = addressOf(submittedBy ?? '');
  const member = address ? host.squadMembers(address.squadId).find((one) => one.squadName === address.name) : undefined;
  const linked = session?.startsWith(LINK) ? session.slice(LINK.length) : null;
  return { sender: address?.name ?? submittedBy, sessionId: member?.sessionId ?? linked };
}

async function itemOf(deps: TabStateDeps, root: string, status: QueueStatus, entry: Listed): Promise<QueueItem> {
  const isOver = entry.state === 'landed' || entry.state === 'rejected';
  const failure = entry.state === 'rejected' ? failureOf(entry, await cardOf(deps, root, entry.id)) : null;
  const fix = deps.fixers.fixOf(root, entry);
  return {
    ...(fix ? { fix } : {}),
    ...(entry.branch ? { branch: entry.branch } : {}),
    id: entry.id,
    title: entry.title ?? entry.name,
    state: entry.state,
    ...senderOf(deps.host, entry),
    failure,
    since: (isOver ? entry.finishedAt : null) ?? entry.submittedAt,
    blockedBy: status.blocked.find((row) => row.id === entry.id)?.blockedBy ?? null,
  };
}

/** The entries in the queue's order, without those withdrawn and with only the last that landed. */
function listed({ entries }: QueueStatus): Listed[] {
  const known = entries.filter(isListed);
  const landed = known.filter((entry) => entry.state === 'landed').sort((a, b) => Number(a.finishedAt) - Number(b.finishedAt));
  const old = new Set(landed.slice(0, -LANDED_LISTED));
  return known.filter((entry) => !old.has(entry));
}

const leaves = (node: BisectionNode): BisectionNode[] => (node.children.length ? node.children.flatMap(leaves) : [node]);

/** Where the search for the failing commit is; null while the batch is verified whole. */
function searchOf(root: BisectionNode | null): QueueSearch | null {
  if (!root?.children.length) return null;
  const found = leaves(root);
  const entriesOf = (...outcomes: BisectionNode['outcome'][]): string[] => found.filter((node) => outcomes.includes(node.outcome)).flatMap((node) => node.entries);
  return { testing: entriesOf('testing'), passed: entriesOf('landed'), failed: entriesOf('rejected'), waiting: entriesOf('split', 'other') };
}

const checkOf = ({ currentGate, startedAt, entries, bisection }: ActiveBatch): QueueCheck => ({ step: currentGate, startedAt, entries, search: searchOf(bisection) });

/** What the program says of the queue, or nothing of it while it cannot be read. */
function statusPart(status: QueueStatus | null | undefined): Pick<MergeQueueState, 'target' | 'paused' | 'check'> {
  if (!status) return { target: null, paused: false, check: null };
  return { target: status.targetBranch, paused: status.paused, check: status.batch ? checkOf(status.batch) : null };
}

export async function queueState(deps: TabStateDeps, projectId: string): Promise<MergeQueueState> {
  const view = deps.service.view(projectId);
  const { enabled, unsupported, repository, landing, status, mainFolder, engine } = view;
  const root = String(repository);
  const items = status ? await Promise.all(listed(status).map((entry) => itemOf(deps, root, status, entry))) : [];
  return {
    enabled,
    unsupported,
    repository,
    landing,
    items,
    ...statusPart(status),
    autoFixer: deps.fixers.auto(projectId),
    ...(status ? { landedToday: landedToday(status.entries, Date.now(), engine === 'native' ? MAX_OVER : undefined) } : {}),
    ...(engine === 'native' ? { ownEngine: true } : {}),
    sharedWith: enabled ? deps.service.sharing(projectId, root).map((other) => other.name) : [],
    drain: view.drain ?? 'idle',
    problem: view.problem ?? null,
    mainFolder: mainFolder && mainFolder.state !== 'synced' ? mainFolder.message : null,
  };
}

export async function queueLog(deps: TabStateDeps, projectId: string, entryId: string): Promise<{ text: string } | { error: string }> {
  const { enabled, repository } = deps.service.view(projectId);
  if (!enabled || !repository) return { error: 'The merge queue of this project is not on.' };
  const card = await cardOf(deps, repository, entryId);
  if (!card?.logPath) return { error: 'There is no log for this entry.' };
  const text = cleanLog(readTail(card.logPath));
  return text ? { text: text.slice(-LOG_CHARS) } : { error: 'The log is not there any more.' };
}

const textOf = (file: string): string | null => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);

/** The .mq.toml the repository has of its own: the one on the branch, else the one in the main folder Axiboard did not write. */
async function ownConfigOf({ git }: SetupDeps, root: string, branch: string | null, others: readonly Sharer[]): Promise<string | null> {
  const onBranch = await git(['cat-file', 'blob', `refs/remotes/origin/${String(branch)}:.mq.toml`], root);
  if (onBranch.code === 0) return onBranch.stdout;
  const local = textOf(path.join(root, '.mq.toml'));
  return others.some((other) => other.config === local) ? null : local;
}

/** What turning the queue on for one repository would meet there. */
async function repositorySetup(deps: SetupDeps, projectId: string, root: string): Promise<MergeQueueSetup['repositories'][number] | null> {
  const found = await repositoryOf(deps.git, root);
  if (!found) return null;
  const branch = await defaultBranch(deps.git, root);
  const { command } = effectiveCheck(deps.checkCommand(projectId, root), root);
  const others = deps.service.sharing(projectId, root);
  const first = others.at(0);
  return {
    root,
    branch,
    check: command,
    gate: command ? gateCommand(root, command, deps.platform) : '',
    ownConfig: await ownConfigOf(deps, root, branch, others),
    noHooks: await noGuards(deps.git, found, defaultEngine(deps.platform)),
    shared: first ? { projects: others.map((other) => other.name), landing: first.landing } : null,
  };
}

export async function queueSetup(deps: SetupDeps, projectId: string): Promise<MergeQueueSetup> {
  const engine = defaultEngine(deps.platform);
  const repositories: MergeQueueSetup['repositories'] = [];
  for (const root of await deps.service.repositories(projectId)) {
    const found = await repositorySetup(deps, projectId, root);
    if (found) repositories.push(found);
  }
  return { installed: engine === 'native' || deps.program() !== null, installCommand: INSTALL_COMMAND, integrationBranch: INTEGRATION_BRANCH, repositories };
}
