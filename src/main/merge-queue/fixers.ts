// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Rejected commits nobody deals with: a fixer session for one, started by the user or, where that is turned on, by
// itself; and a notification when nobody is on one. The fixer's land takes the place of the rejected commit.

import { quotaReserve } from '../agents/quota-reserve';
import { starterIdOf } from '../../../shared/src/session-origin';
import { qualityHooks } from '../agents/quality/hooks';
import type { QueueFix } from '../../common/ipc/merge-queue-api';
import { messageOf } from '../../common/unknown-values';
import type { SentNotification } from '../notification-center-types';
import { TURNED_OFF } from '../session-control-messages';
import type { CreateWorktree } from '../session-control-worktree';
import { FACTORY_SENDER, QueueError } from './engine';
import type { QueueEngine, QueueEntry, QueueStatus } from './engine';
import { launchFixer } from './fix-launch';
import type { FixerApp } from './fix-launch';
import { noteFix, readFixes, saveFixes } from './fix-records';
import type { FixRecord } from './fix-records';
import { titleOf } from './outcome-text';
import { fixerOf, isLeft, isRejected, senderOf } from './orphans';
import type { Sessions } from './orphans';
import { addressOf, ownerOf } from './session-place';
import type { SessionHost } from './session-place';
import { forgetAutoFixer, readAutoFixer, readSettings, saveAutoFixer } from './settings';
import type { SettingsStore } from './settings';
import type { RunGit } from './worktree-git';

/** What a fixer needs of the app (app/session-control-wiring.ts). */
export interface FixerHost extends FixerApp {
  /** Resolves once the sessions that kept running are known again. */
  ready: () => Promise<unknown>;
  running: () => Sessions['running'];
  isCliEnabled: (cli: string) => boolean;
  /** The CLI of a session, or null when it is not known. */
  runtimeOf: (sessionId: string) => string | null;
  createWorktree: CreateWorktree;
  notify: (sessionId: string, sent: SentNotification) => { id: number } | { error: string };
}

export interface FixerDeps {
  engine: Pick<QueueEngine, 'claim' | 'failures'>;
  git: RunGit;
  store: SettingsStore;
  host: Pick<SessionHost, 'squadMembers' | 'getMeta'>;
  sessions: FixerHost;
  projects: () => { id: string; root: string }[];
  view: (projectId: string) => { status?: QueueStatus | null };
  /** Whether the account of that CLI has no quota left for a new session. */
  quotaFull: (projectId: string, cli: string) => Promise<boolean>;
  emit: (projectId: string) => void;
  warn: (message: string) => void;
  now: () => number;
  newId: () => string;
}

/** A repository with the queue on, the projects that have it, and the queue as last read. */
interface Followed {
  repository: string;
  projectIds: string[];
  status: QueueStatus;
}

/** Fixers working at once when they start by themselves, and how many a commit gets. */
const AT_ONCE = 1;
const TRIES = 2;
const RETRY_MS = 10 * 60_000;
const FORGET_MS = 24 * 60 * 60_000;
const CLIS = ['claude', 'codex', 'opencode'];

const refuse = (message: string): never => {
  throw new QueueError('refused', message);
};

export class Fixers {
  readonly #deps: FixerDeps;
  /** Entries whose fixer is being started. */
  readonly #starting = new Set<string>();
  readonly #said = new Map<string, string>();
  /** One start at a time: each one's checks see what the one before it started. */
  #last: Promise<unknown> = Promise.resolve();
  #looking = false;

  constructor(deps: FixerDeps) {
    this.#deps = deps;
  }

  auto(projectId: string): boolean {
    return readAutoFixer(this.#deps.store, projectId);
  }

  setAuto(projectId: string, on: boolean): void {
    saveAutoFixer(this.#deps.store, projectId, on);
    this.#deps.emit(projectId);
  }

  /** Its queue was turned off, or it is gone. */
  forget(projectId: string): void {
    forgetAutoFixer(this.#deps.store, projectId);
  }

  /** The rejected entry a session was started to fix. */
  assigned(projectId: string, owner: string): string | null {
    const { repository } = readSettings(this.#deps.store, projectId);
    const found = [...readFixes(this.#deps.store, String(repository))].find(([, record]) => record.owner === owner);
    return found?.[0] ?? null;
  }

  /** A new commit took the place of an entry: what was tried for that one counts for it. */
  replaced(projectId: string, from: string, to: string): void {
    const repository = String(readSettings(this.#deps.store, projectId).repository);
    const fixes = readFixes(this.#deps.store, repository);
    const record = fixes.get(from);
    if (!record) return;
    fixes.delete(from);
    saveFixes(this.#deps.store, repository, fixes.set(to, { ...record, owner: null, told: null, failedAt: null }));
  }

  /** What the Queue tab shows beside a rejected entry; null when there is nothing to show, as for one of the software factory. */
  fixOf(repository: string, entry: QueueEntry): QueueFix | null {
    if (!isRejected(entry) || entry.submittedBy === FACTORY_SENDER || this.#starting.has(entry.id)) return null;
    const sessions = this.#sessions();
    const record = readFixes(this.#deps.store, repository).get(entry.id);
    const sessionId = fixerOf(sessions, record);
    if (sessionId) return { sessionId, offered: false };
    return isLeft(sessions, entry, record, this.#deps.now()) ? { sessionId: null, offered: true } : null;
  }

  /** The user's "Start a fixer". */
  async start(projectId: string, entryId: string): Promise<{ sessionId: string }> {
    await this.#deps.sessions.ready();
    const { enabled, repository } = readSettings(this.#deps.store, projectId);
    if (!enabled || !repository) return refuse('The merge queue of this project is not on.');
    const entry = this.#deps.view(projectId).status?.entries.find((one) => one.id === entryId);
    if (!entry || !isRejected(entry)) return refuse('There is no rejected commit of that name.');
    if (entry.submittedBy === FACTORY_SENDER) return refuse('The software factory sent it: its own builder deals with it.');
    return this.#inTurn(projectId, repository, entry);
  }

  /** Looks at every rejected entry: tells the user, or starts a fixer, and tells the window what changed. */
  async look(): Promise<void> {
    if (this.#looking) return;
    this.#looking = true;
    try {
      await this.#deps.sessions.ready();
      for (const followed of this.#followed()) await this.#lookAt(followed);
    } catch (err) {
      this.#deps.warn(messageOf(err));
    } finally {
      this.#looking = false;
    }
  }

  #sessions(): Sessions {
    return { members: (id) => this.#deps.host.squadMembers(id), running: this.#deps.sessions.running() };
  }

  #followed(): Followed[] {
    const found = new Map<string, Followed>();
    for (const { id } of this.#deps.projects()) {
      const { enabled, repository } = readSettings(this.#deps.store, id);
      const status = enabled && repository ? this.#deps.view(id).status : null;
      if (!repository || !status) continue;
      found.set(repository, { repository, status, projectIds: [...(found.get(repository)?.projectIds ?? []), id] });
    }
    return [...found.values()];
  }

  async #lookAt(followed: Followed): Promise<void> {
    this.#forgetGone(followed);
    for (const entry of followed.status.entries.filter(isRejected)) await this.#deal(followed, entry);
    this.#publish(followed);
  }

  /** Records of entries that left the queue a day ago or more. */
  #forgetGone({ repository, status }: Followed): void {
    const fixes = readFixes(this.#deps.store, repository);
    const there = new Set(status.entries.map((entry) => entry.id));
    const gone = [...fixes].filter(([id, record]) => !there.has(id) && this.#deps.now() - record.at > FORGET_MS);
    if (!gone.length) return;
    for (const [id] of gone) fixes.delete(id);
    saveFixes(this.#deps.store, repository, fixes);
  }

  /** What a session sent and nobody is on. */
  async #deal(followed: Followed, entry: QueueEntry): Promise<void> {
    const sent = addressOf(entry.submittedBy ?? '') !== null || entry.session !== null;
    if (!sent || !this.fixOf(followed.repository, entry)?.offered) return;
    const auto = followed.projectIds.find((id) => this.auto(id));
    if (auto) await this.#dealByItself(followed, entry, auto);
    else this.#tell(followed, entry, 'Nobody is dealing with a rejected commit', 'Open the Queue tab to start a fixer, or withdraw it.');
  }

  async #dealByItself(followed: Followed, entry: QueueEntry, projectId: string): Promise<void> {
    const record = readFixes(this.#deps.store, followed.repository).get(entry.id);
    if ((record?.attempts ?? 0) >= TRIES) {
      this.#tell(followed, entry, 'The merge queue gave up on a commit', `It had ${TRIES} fixers. Look at it in the Queue tab.`);
    } else if (this.#mayStart(record)) {
      await this.#startByItself(followed, entry, projectId);
    }
  }

  #mayStart(record: FixRecord | undefined): boolean {
    if (record?.failedAt && this.#deps.now() - record.failedAt < RETRY_MS) return false;
    const sessions = this.#sessions();
    const working = this.#followed().flatMap((other) => [...readFixes(this.#deps.store, other.repository)].filter(([id, fix]) => other.status.entries.some((entry) => entry.id === id && isRejected(entry)) && fixerOf(sessions, fix)));
    return working.length < AT_ONCE;
  }

  async #startByItself(followed: Followed, entry: QueueEntry, projectId: string): Promise<void> {
    // What starts by itself keeps to the user's quota reserve; a fixer the user starts does not.
    const sender = senderOf(this.#sessions(), entry);
    const agentId = qualityHooks.projectAgent(projectId, 'fixer')?.id;
    const held = await quotaReserve.holdStart({ cli: this.#wantedCli(projectId, sender), projectId, agentId });
    if (held) {
      this.#tell(followed, entry, 'A fixer waits for quota', held);
      return;
    }
    try {
      await this.#inTurn(projectId, followed.repository, entry);
    } catch (err) {
      noteFix(this.#deps.store, followed.repository, entry.id, { failedAt: this.#deps.now(), at: this.#deps.now() });
      this.#tell(followed, entry, 'A fixer could not start', messageOf(err));
    }
  }

  /** Once for each rejection and each thing to say. */
  #tell({ repository }: Followed, entry: QueueEntry, title: string, what: string): void {
    const told = `${title}:${entry.finishedAt ?? 0}`;
    const sessionId = senderOf(this.#sessions(), entry);
    if (!sessionId || readFixes(this.#deps.store, repository).get(entry.id)?.told === told) return;
    noteFix(this.#deps.store, repository, entry.id, { told, at: this.#deps.now() });
    const answer = this.#deps.sessions.notify(sessionId, { kind: 'agent', title, body: `"${titleOf(entry)}" was rejected by the merge queue. ${what}` });
    if ('error' in answer) this.#deps.warn(answer.error);
  }

  #publish({ repository, projectIds, status }: Followed): void {
    const view = JSON.stringify(status.entries.map((entry) => this.fixOf(repository, entry)));
    if (this.#said.get(repository) === view) return;
    this.#said.set(repository, view);
    for (const id of projectIds) this.#deps.emit(id);
  }

  #inTurn(projectId: string, repository: string, entry: QueueEntry): Promise<{ sessionId: string }> {
    const start = this.#last.then(() => this.#start(projectId, repository, entry));
    this.#last = start.catch(() => {}); // its own caller gets the error
    return start;
  }

  /** The CLI a fixer would run on: the fixer agent's (agents/quality/), else the sender's. */
  #wantedCli(projectId: string, sender: string | null): string {
    return qualityHooks.projectAgent(projectId, 'fixer')?.cli ?? (sender ? this.#deps.sessions.runtimeOf(sender) : null) ?? 'claude';
  }

  /** That CLI, or the first that is on. */
  async #cliFor(projectId: string, sender: string | null): Promise<string> {
    const { sessions, quotaFull } = this.#deps;
    const cli = [this.#wantedCli(projectId, sender), ...CLIS].find((one) => sessions.isCliEnabled(one)) ?? refuse("No agent is turned on in Axiboard's settings.");
    if (await quotaFull(projectId, cli)) refuse('There is not enough quota left for a new session.');
    return cli;
  }

  /** The switch and the limit every started session is held to (Settings › CLIs & sessions). */
  #checkRoom(repository: string): void {
    const { sessions, host } = this.#deps;
    const { agentSessions, agentSessionsMaxRunning: most = Infinity } = sessions.settingsFor(repository);
    if (!agentSessions) refuse(TURNED_OFF);
    const started = sessions.running().filter((one) => starterIdOf(host.getMeta(one.sessionId)?.launchedBy)).length;
    if (started >= most) refuse(`${started} sessions started by sessions are already running (limit ${most}).`);
  }

  async #start(projectId: string, repository: string, entry: QueueEntry): Promise<{ sessionId: string }> {
    const offer = this.fixOf(repository, entry);
    if (offer?.sessionId) refuse('A fixer is working on it already.');
    if (!offer) refuse('The session that sent it still has it.');
    const { commit } = entry;
    if (commit === null) return refuse('The rejected commit is not known.');
    this.#checkRoom(repository);
    const sender = senderOf(this.#sessions(), entry);
    const cli = await this.#cliFor(projectId, sender);
    this.#starting.add(entry.id);
    try {
      const sessionId = await this.#launch({ projectId, repository, entry: { ...entry, commit }, cli }, sender);
      return { sessionId };
    } finally {
      this.#starting.delete(entry.id);
      this.#deps.emit(projectId);
    }
  }

  /** `fixer-<n>` in the squad of the sender, or in one of its own. */
  #addressFor(repository: string, entry: QueueEntry): { squadId: string; name: string } {
    const squadId = addressOf(entry.submittedBy ?? '')?.squadId ?? this.#deps.newId();
    const taken = new Set([...this.#deps.host.squadMembers(squadId).map((member) => `${member.squadName}@${squadId}`), ...[...readFixes(this.#deps.store, repository).values()].map((record) => record.owner)]);
    let number = 1;
    while (taken.has(ownerOf({ squadId, name: `fixer-${number}` }))) number += 1;
    return { squadId, name: `fixer-${number}` };
  }

  /** The try is written down before anything is made, so that a restart never starts a second one on top of it. */
  async #launch(asked: { projectId: string; repository: string; entry: QueueEntry & { commit: string }; cli: string }, sender: string | null): Promise<string> {
    const { store, sessions, git, engine, now, warn } = this.#deps;
    const { repository, entry } = asked;
    const card = (await engine.failures(repository, { entryId: entry.id })).at(0) ?? null;
    const address = this.#addressFor(repository, entry);
    const owner = ownerOf(address);
    const attempts = (readFixes(store, repository).get(entry.id)?.attempts ?? 0) + 1;
    noteFix(store, repository, entry.id, { attempts, owner, at: now(), failedAt: null });
    let sessionId: string;
    try {
      const launch = { launchedBy: sender ?? '', squadId: address.squadId, squadName: address.name };
      sessionId = await launchFixer({ app: sessions, git, warn }, { ...asked, card, launch, running: sessions.running() });
    } catch (err) {
      noteFix(store, repository, entry.id, { owner: null });
      throw err;
    }
    // So that the sender does not take it up meanwhile. A claim the queue refuses changes nothing: the land replaces it.
    await engine.claim(repository, { entryId: entry.id, owner, session: `axiboard://session/${sessionId}` }).catch((err: unknown) => warn(messageOf(err)));
    return sessionId;
  }
}
