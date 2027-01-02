// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The unattended work, put together from what main.ts has (agents/unattended.ts): the quota reserve every automatic
// start asks, the waits of sessions, the queue of the night, "Send back" and the morning summary, looked at every half a
// minute once the sessions are picked up. No model is asked here, and nothing is merged or pushed.

import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { promisify } from 'node:util';
import type { App } from 'electron';
import type { MorningRow } from '../../common/ipc/agents-unattended-api';
import { fieldsOf, isList, isRecord, messageOf } from '../../common/unknown-values';
import { workItemKey } from '../../common/factory/work-item';
import { narrowed } from '../../common/narrow';
import { createAgentBilling } from '../agents/billing';
import { agentLaunches } from '../agents/agent-launch';
import { overWeeklyLimit, agentUsage } from '../agents/agent-usage';
import { maskSecrets } from '../agents/knowledge-text';
import { checksReader } from '../agents/ci-state';
import { isMorningDue, morningRows, morningWords } from '../agents/morning';
import { NightShift } from '../agents/night-shift';
import { NightStore, type NightItem } from '../agents/night-store';
import { quotaReserve, type StartAccount } from '../agents/quota-reserve';
import { registerUnattended } from '../agents/unattended-ipc';
import { entryGone, startNightItem, type NightAppDeps } from '../agents/unattended-night';
import { runningSession, stateOf, tell, type SessionsAccess, type UnattendedSession } from '../agents/unattended-sessions';
import { readUnattended } from '../agents/unattended-settings';
import { unattendedHandlers, type SentBackSource, type UnattendedDeps } from '../agents/unattended';
import { waitTools } from '../agents/wait-tools';
import { TICK_MS, Waits, type Wait } from '../agents/wait-until';
import { LEAD } from '../manage/squad-link';
import { FactoryStore } from '../factory/store';
import { getAuthMode } from '../codex-auth';
import { createLaunchQuota } from '../launch-quota';
import { buildPtyEnv } from '../pty-env';
import * as pullDetail from '../pull-request-detail';
import { findNestedRepos, hasGitEntry } from '../repo-nested';
import { createCheckStore } from '../schedules/check-store';
import { SessionPullRequests } from '../session-pull-requests';
import { claudeUsage, codexUsage } from '../usage-cache';
import * as worktrees from '../worktrees';
import type { createAgents } from './agents-wiring';
import type { SessionControlWiring } from './session-control-wiring';
import type { SessionHost } from './session-boot-types';

export interface UnattendedWiring {
  app: Pick<App, 'getPath' | 'on'>;
  agents: ReturnType<typeof createAgents>;
  sessionTools: SessionControlWiring;
  launcher: NightAppDeps['launcher'];
}

const MORNING_KEY = 'unattendedMorning';
const DAY_MS = 24 * 60 * 60 * 1000;

const text = (value: unknown): string => (typeof value === 'string' ? value : '');

/** The first of these that is a text with something in it. */
const firstText = (...values: unknown[]): string => values.map(text).find(Boolean) ?? '';

/** A session as it runs, and else as its saved conversation says. */
function sessionOf({ activeSessions, dbModule, getCachedSession }: SessionHost, id: string): UnattendedSession | null {
  const live = runningSession(activeSessions, id);
  const row = getCachedSession(id);
  if (!live && !row) return null;
  const meta = fieldsOf(dbModule.getMeta(id));
  const known = fieldsOf(live);
  const saved = fieldsOf(row);
  return {
    name: firstText(meta.name, saved.summary, id.slice(0, 8)),
    projectId: firstText(known.projectId, meta.projectId) || null,
    folder: firstText(known.projectPath, saved.projectPath) || null,
    cli: firstText(known.runtime, saved.runtime, 'claude'),
    account: live?.claudeAccount,
  };
}

function sessionsOf(host: SessionHost, { sessionTools, launcher }: UnattendedWiring): SessionsAccess {
  return {
    session: (id) => sessionOf(host, id),
    state: (id, waiterId) => stateOf(runningSession(host.activeSessions, id), waiterId === undefined ? null : runningSession(host.activeSessions, waiterId)),
    type: (id, line) => {
      sessionTools.delivery.enqueue(id, line, { keep: true });
    },
    resume: (sessionId, line) => launcher.launch({ mode: 'resume', sessionId, initialPrompt: line }),
  };
}

/** A message of Axiboard's to the session, in its squad, and the line that wakes it. */
function sendNews({ dbModule }: SessionHost, { sessionTools }: UnattendedWiring, sessionId: string, news: string): string {
  const meta = dbModule.getMeta(sessionId);
  const squadId = meta?.squadId || randomUUID();
  if (!meta?.squadId) dbModule.setSessionLaunch(sessionId, { launchedBy: meta?.launchedBy || null, squadId, squadName: LEAD });
  const { number } = sessionTools.squads.post({ squadId, from: 'axiboard', to: meta?.squadName || LEAD, subject: 'What you waited for', body: news });
  return `axiboard: message ${String(number).padStart(4, '0')} from axiboard. Run the read_messages tool.`;
}

/** A wait is over: the session is told, or the user when it cannot be. */
function wakerOf(host: SessionHost, wiring: UnattendedWiring, sessions: SessionsAccess): (wait: Wait, news: string) => Promise<void> {
  // Only the session of an agent has its permissions kept with it (agents/links.ts).
  const keepsPermissions = (sessionId: string): boolean => !!wiring.agents.store.links.linkOf(sessionId)?.choices;
  return async ({ sessionId, spec, expiresAt }, news) => {
    const say = (body: string): unknown => host.userNotifications.send(sessionId, { kind: 'agent', title: 'A wait is over', body });
    if (spec.kind === 'continue' && Date.now() > expiresAt) {
      // Axiboard was closed, or the computer slept: days later the session is not to go on by itself.
      say('The usage limit reset while Axiboard was not running: the session was not continued.');
    } else if (spec.kind === 'continue' && sessions.state(sessionId) === 'ended' && !keepsPermissions(sessionId)) {
      // A resume would take the folder's permissions, which may be wider than those it was started with.
      say('The usage limit has reset. Open the session to continue: Axiboard does not resume it by itself, as it would start with the permissions of the folder.');
    } else if (spec.kind === 'continue') {
      const why = await tell(sessions, sessionId, 'axiboard: the usage limit has reset. Continue where you stopped.');
      if (why) say(`The session could not continue: ${why}`);
    } else if (sessions.state(sessionId) === 'ended') {
      say(`${news} The session that waited is not running any more.`);
    } else {
      wiring.sessionTools.delivery.enqueue(sessionId, sendNews(host, wiring, sessionId, news));
    }
  };
}

function factoryKeysOf(host: SessionHost): NightAppDeps['factoryKeys'] {
  return (projectId) => {
    const store = new FactoryStore(host.dbModule.database);
    const jobs = store.listJobs(projectId).map((job) => workItemKey(job.item.source, job.item.id));
    return new Set([...store.marks(projectId), ...jobs]);
  };
}

const hasRepository = (folder: string): boolean => hasGitEntry(folder) || fs.existsSync(path.join(folder, '.hg'));

/** The project folder when it is a repository, and the repositories attached to the project or inside its folders. */
function repositoriesOf({ dbModule }: SessionHost, projectId: string): { path: string; name: string }[] {
  const project = dbModule.listProjects().find((one) => one.id === projectId);
  if (!project) return [];
  const attached = dbModule
    .listProjectFolders(projectId)
    .filter((folder) => folder.mode !== 'worktree')
    .flatMap((folder) => (hasRepository(folder.path) ? [folder.path] : findNestedRepos(folder.path, hasRepository)));
  const own = hasRepository(project.root) ? [project.root] : [];
  return [...new Set([...own, ...attached])].map((folder) => ({ path: folder, name: path.basename(folder) }));
}

/** A worktree made for a session that did not start, taken away with its branch, which has no commit of its own. */
async function removeUnused(projectId: string, worktreePath: string): Promise<string | null> {
  try {
    const answer = fieldsOf(await worktrees.removeWorktree(projectId, worktreePath, { force: true, deleteBranch: true, forceDeleteBranch: true }));
    return firstText(answer.error, answer.branchError) || null;
  } catch (err) {
    return messageOf(err);
  }
}

/** The commits only this branch has; null when git cannot say. */
async function commitsOf({ repository, branch }: NightItem): Promise<number | null> {
  if (!branch) return null;
  try {
    const { stdout } = await promisify(execFile)('git', ['-C', repository, 'rev-list', '--count', `refs/heads/${branch}`, '--not', `--exclude=${branch}`, '--branches', '--remotes']);
    return Number(stdout.trim());
  } catch {
    return null;
  }
}

type Created = Awaited<ReturnType<NightAppDeps['createWorktree']>>;
const isCreated = (value: unknown): value is Created => isRecord(value) && (!!value.error || isRecord(value.worktree));

function nightAppOf(host: SessionHost, { agents, launcher }: UnattendedWiring): NightAppDeps {
  return {
    projects: () => host.dbModule.listProjects(),
    repositories: (projectId) => repositoriesOf(host, projectId),
    removeWorktree: removeUnused,
    plan: (projectId) => host.projects.planTools().read(projectId),
    factoryKeys: factoryKeysOf(host),
    profile: (id) => agents.store.get(id),
    createWorktree: async (projectId, spec) => narrowed(await host.createProjectWorktree(projectId, spec), isCreated, 'the answer of a new worktree'),
    launcher,
    now: () => Date.now(),
    newId: () => randomUUID(),
  };
}

function sentBackOf(host: SessionHost, { app }: UnattendedWiring): SentBackSource {
  const links = new SessionPullRequests(host.dbModule.database);
  return {
    pull(sessionId, url) {
      const found = links.all()[sessionId]?.find((one) => one.url === url);
      const folder = host.getCachedSession(sessionId)?.projectPath;
      return found && folder && fs.existsSync(folder) ? { number: found.number, folder } : null;
    },
    checks: (folder, number) => pullDetail.checks(folder, { number }),
    conversation: (folder, number) => pullDetail.conversation(folder, { number }),
    keep(text) {
      const dir = path.join(app.getPath('userData'), 'send-back');
      fs.mkdirSync(dir, { recursive: true, mode: 0o700 });
      const file = path.join(dir, `${randomUUID()}.md`);
      fs.writeFileSync(file, text, { mode: 0o600 });
      return file;
    },
    mask: maskSecrets,
  };
}

/** What happened since `since`, from the queue of the night, the scheduled tasks and the factory. */
function morningOf(host: SessionHost, nightApp: NightAppDeps, night: NightShift): (since: number) => MorningRow[] {
  const { dbModule } = host;
  const checks = createCheckStore(dbModule.database);
  const factory = new FactoryStore(dbModule.database);
  return (since) => {
    const listed: unknown = dbModule.listSchedules();
    const schedules = (isList(listed) ? listed : []).map(fieldsOf).map((row) => {
      const skipped = checks.get(String(row.id))?.skips?.find((skip) => skip.held);
      const ran = Date.parse(text(row.lastRunAt));
      return { name: String(row.name), ranAt: Number.isNaN(ran) ? null : ran, sessionId: typeof row.lastSessionId === 'string' ? row.lastSessionId : null, skipped: skipped ? { at: Date.parse(skipped.at), text: skipped.text } : null };
    });
    const jobs = dbModule.listProjects().flatMap((project) => factory.listJobs(project.id).map((job) => ({ title: job.item.title, stage: job.stage, updatedAt: Date.parse(job.updatedAt) })));
    const handed = night.list().map((item) => ({ ...item, agent: nightApp.profile(item.profileId)?.name ?? 'A deleted agent' }));
    return morningRows({ night: handed, schedules, jobs }, since);
  };
}

/** The summary of today, once, at the time chosen. */
function sendMorning(host: SessionHost, rows: (since: number) => MorningRow[]): void {
  const { dbModule, userNotifications } = host;
  const last = fieldsOf(dbModule.getSetting(MORNING_KEY));
  const now = new Date();
  if (!isMorningDue(readUnattended(dbModule).morningAt, text(last.day), now)) return;
  const since = typeof last.at === 'number' ? last.at : now.getTime() - DAY_MS;
  dbModule.setSetting(MORNING_KEY, { day: now.toDateString(), at: now.getTime(), since });
  const found = rows(since);
  if (found.length) userNotifications.send('', { kind: 'agent', title: 'Since yesterday', body: morningWords(found), agent: 'unattended/brief' });
}

/** Where the list of the morning begins: what the last summary covered. */
function summarySince(host: SessionHost): number {
  const { since } = fieldsOf(host.dbModule.getSetting(MORNING_KEY));
  return typeof since === 'number' ? since : Date.now() - DAY_MS;
}

/** The Claude account a start would run on, as a start picks it (open-terminal-plan.ts): its own, the project's, the agent's. */
function accountOf({ projects }: SessionHost, { agents }: UnattendedWiring, projectId: string | null, { account, agentId, bySession }: StartAccount): string | undefined {
  const own = agentId && !bySession ? agents.store.get(agentId)?.claudeConfigDir || undefined : undefined;
  return account ?? (projectId ? projects.claudeAccountOf(projectId) : null) ?? own;
}

/** Whether there is no usage to read at all, and not merely one that could not be read: OpenCode, a key paid by use. */
async function unmeasurable({ dbModule, claudeAccounts, projects }: SessionHost, cli: string, { projectId, account }: { projectId: string | null; account: string }): Promise<boolean> {
  if (cli === 'opencode') return true;
  if (cli === 'codex') return getAuthMode() === 'apikey';
  const project = dbModule.listProjects().find((one) => one.id === projectId);
  const envFiles = project ? await projects.envFilesFor(project.id, project.root).catch(() => []) : [];
  const billing = createAgentBilling({ env: buildPtyEnv(process.env), accounts: claudeAccounts, codexAuthMode: getAuthMode });
  return (await billing({ cli: 'claude', account, root: project?.root ?? os.homedir(), envFiles })).billing === 'usage';
}

function connectReserve(host: SessionHost, wiring: UnattendedWiring, usage: UnattendedDeps['usage']): void {
  const { dbModule, userNotifications } = host;
  const { agents } = wiring;
  quotaReserve.connect({
    settings: () => readUnattended(dbModule),
    async usage(cli, projectId, who) {
      const account = accountOf(host, wiring, projectId, who);
      const reading = await usage(cli, projectId, account);
      if (reading.sessionPercent !== null || reading.weekPercent !== null) return reading;
      return { ...reading, unmeasurable: await unmeasurable(host, cli, { projectId, account: account ?? '' }) };
    },
    now: () => new Date(),
    agentOver: (id) => {
      const profile = agents.store.get(id);
      return profile ? overWeeklyLimit(dbModule.database, profile, new Date()) : null;
    },
    warn: (body) => {
      userNotifications.send('', { kind: 'agent', title: 'Quota reserve', body });
    },
  });
}

function connectWaitTool(host: SessionHost, { agents, sessionTools }: UnattendedWiring, { waits, sessions }: { waits: Waits; sessions: SessionsAccess }): void {
  waitTools.deps = {
    waits,
    folderOf: (id) => sessions.session(id)?.folder ?? null,
    projectOf: (id) => sessions.session(id)?.projectId ?? null,
    currentId: (id) => sessionTools.control.shared.live.currentId(id),
    stampOf(file) {
      const stat = fs.statSync(file, { throwIfNoEntry: false });
      return stat ? `${stat.size}:${stat.mtimeMs}` : '';
    },
    usageOf(id) {
      const link = agents.store.links.linkOf(id);
      if (!link) return null;
      const { tokens, costUsd, weeklyTokens } = agentUsage(host.dbModule.database, link.profileId, new Date());
      return { agent: link.profileName, tokensThisWeek: tokens, costUsdAtApiPrices: costUsd, weeklyTokenLimit: weeklyTokens || null };
    },
    now: () => Date.now(),
  };
}

/**
 * Why a handed over item cannot start now, asked before its worktree is made: the agent's limit, the reserve, then what
 * the preflight stops (the quota used up, no CLI, no account).
 */
async function nightHeld(nightApp: NightAppDeps, { projectId, repository, profileId }: NightItem): Promise<string | null> {
  const profile = nightApp.profile(profileId);
  const waits = quotaReserve.agentHeld(profileId) ?? (await quotaReserve.held(profile?.cli ?? 'claude', projectId, { agentId: profileId }));
  return waits ?? (profile ? await agentLaunches.startRefusal({ profileId, projectId, projectPath: repository, cli: profile.cli, bySession: false }) : null);
}

/** One notification for what did not work out in a look. */
function tellStopped({ userNotifications }: SessionHost, items: readonly NightItem[]): void {
  const title = items.length === 1 ? 'A handed over task stopped' : `${items.length} handed over tasks stopped`;
  userNotifications.send('', { kind: 'agent', title, body: items.map(({ text, detail }) => `${text}: ${detail}`).join('\n'), agent: 'unattended/brief' });
}

/** How long a session that has not begun its first turn is waited for: its post-create command may still run. */
const FIRST_TURN_MS = 30 * 60_000;

/** As `sessions.state`, but a session that never went to work yet is not one that finished. */
function nightStateOf({ activeSessions, dbModule }: SessionHost, id: string): ReturnType<SessionsAccess['state']> {
  const session = runningSession(activeSessions, id);
  const state = stateOf(session);
  if (state !== 'idle' || session?._cliBusy !== undefined) return state;
  const item = new NightStore(dbModule.database).list().find((one) => one.sessionId === id);
  return Date.now() - (item?.startedAt ?? 0) < FIRST_TURN_MS ? 'working' : state;
}

type NightParts = Pick<UnattendedDeps, 'nightApp' | 'usage'> & { changed: () => void };

function nightShiftOf(host: SessionHost, wiring: UnattendedWiring, { nightApp, usage, changed }: NightParts): NightShift {
  return new NightShift({
    store: new NightStore(host.dbModule.database),
    held: (item) => nightHeld(nightApp, item),
    start: (item, made) => startNightItem(nightApp, item, made),
    gone: (item) => entryGone(nightApp, item),
    async outcome(item) {
      const cli = nightApp.profile(item.profileId)?.cli ?? 'claude';
      const account = accountOf(host, wiring, item.projectId, { agentId: item.profileId });
      const { sessionPercent, weekPercent } = await usage(cli, item.projectId, account).catch(() => ({ sessionPercent: null, weekPercent: null }));
      return { commits: await commitsOf(item), limitReached: Math.max(sessionPercent ?? 0, weekPercent ?? 0) >= 100 };
    },
    stopped: (items) => tellStopped(host, items),
    sessionState: (id) => nightStateOf(host, id),
    changed,
    now: () => Date.now(),
    log: host.log,
  });
}

function madeOf(host: SessionHost, wiring: UnattendedWiring): Pick<UnattendedDeps, 'waits' | 'night' | 'nightApp' | 'sessions' | 'usage'> {
  const { dbModule, emit, log, claudeAccounts, projects } = host;
  const db = dbModule.database;
  const changed = (): void => emit('unattended-changed');
  const sessions = sessionsOf(host, wiring);
  const usage = createLaunchQuota({ claudeUsage: claudeUsage.raw, codexUsage: codexUsage.raw, codexAuthMode: getAuthMode, accounts: claudeAccounts, claudeAccountOf: (id) => projects.claudeAccountOf(id), now: () => Date.now() });
  const probes = { sessionState: sessions.state, checks: checksReader(() => Date.now()), stampOf: (file: string) => waitTools.deps?.stampOf(file) ?? '' };
  const waits = new Waits({ db, probes, wake: wakerOf(host, wiring, sessions), changed, now: () => Date.now(), newId: () => randomUUID(), log });
  const nightApp = nightAppOf(host, wiring);
  const night = nightShiftOf(host, wiring, { nightApp, usage, changed });
  return { waits, night, nightApp, sessions, usage };
}

export function wireUnattended(host: SessionHost, wiring: UnattendedWiring): void {
  const { ipcMain, dbModule, log, addSink, state } = host;
  const made = madeOf(host, wiring);
  const morning = morningOf(host, made.nightApp, made.night);
  connectReserve(host, wiring, made.usage);
  connectWaitTool(host, wiring, made);
  wiring.sessionTools.awaitings.serveRows(() => made.waits.list());
  registerUnattended(ipcMain, unattendedHandlers({ ...made, db: dbModule, sent: sentBackOf(host, wiring), morning: () => morning(summarySince(host)), now: () => Date.now() }), log);
  // A session goes on under another id when its CLI gives it the real one, and in the same process after /clear, a plan
  // accepted or a fork: what waits for it, and what it waits for, follow.
  addSink((channel, [from, to]) => {
    if ((channel !== 'session-detected' && channel !== 'session-forked') || typeof from !== 'string' || typeof to !== 'string') return;
    made.waits.rekey(from, to);
    made.night.rekey(from, to);
  });
  const tick = async (): Promise<void> => {
    await state.sessionsReady;
    await made.waits.tick();
    await made.night.tick();
    sendMorning(host, morning);
  };
  const timer = setInterval(() => {
    tick().catch((err: unknown) => log.error('[unattended] a look failed', err));
  }, TICK_MS);
  wiring.app.on('will-quit', () => clearInterval(timer));
}
