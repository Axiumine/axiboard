// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The unattended work, put together from what main.ts has (agents/unattended.ts): the quota reserve every automatic
// start asks, the waits of sessions, the queue of the night, "Send back" and the morning summary, looked at every half a
// minute once the sessions are picked up. No model is asked here, and nothing is merged or pushed.

import { randomUUID } from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import type { App } from 'electron';
import type { MorningRow } from '../../common/ipc/agents-unattended-api';
import { fieldsOf, isList, isRecord } from '../../common/unknown-values';
import { workItemKey } from '../../common/factory/work-item';
import { narrowed } from '../../common/narrow';
import { overWeeklyLimit, agentUsage } from '../agents/agent-usage';
import { maskSecrets } from '../agents/knowledge-text';
import { checksReader } from '../agents/ci-state';
import { isMorningDue, morningRows, morningWords } from '../agents/morning';
import { NightShift } from '../agents/night-shift';
import { NightStore } from '../agents/night-store';
import { quotaReserve } from '../agents/quota-reserve';
import { registerUnattended } from '../agents/unattended-ipc';
import { startNightItem, nightViews, type NightAppDeps } from '../agents/unattended-night';
import { runningSession, stateOf, tell, type SessionsAccess, type UnattendedSession } from '../agents/unattended-sessions';
import { readUnattended } from '../agents/unattended-settings';
import { unattendedHandlers, type SentBackSource, type UnattendedDeps } from '../agents/unattended';
import { waitTools } from '../agents/wait-tools';
import { TICK_MS, Waits, type Wait } from '../agents/wait-until';
import { LEAD } from '../manage/squad-link';
import { FactoryStore } from '../factory/store';
import { fetchUsage as fetchCodexUsage, getAuthMode } from '../codex-auth';
import { createLaunchQuota } from '../launch-quota';
import * as pullDetail from '../pull-request-detail';
import { createCheckStore } from '../schedules/check-store';
import { SessionPullRequests } from '../session-pull-requests';
import { claudeUsage } from '../usage-cache';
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
    state: (id) => stateOf(runningSession(host.activeSessions, id)),
    type: (id, line) => {
      sessionTools.delivery.enqueue(id, line);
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
  return async ({ sessionId, spec }, news) => {
    const say = (body: string): unknown => host.userNotifications.send(sessionId, { kind: 'agent', title: 'A wait is over', body });
    if (spec.kind === 'continue') {
      const why = await tell(sessions, sessionId, 'axiboard: the usage limit has reset. Continue where you stopped.');
      if (why) say(`The session could not continue: ${why}`);
    } else if (sessions.state(sessionId) === 'ended') {
      say(`${news} The session that waited is not running any more.`);
    } else {
      sessions.type(sessionId, sendNews(host, wiring, sessionId, news));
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

type Created = Awaited<ReturnType<NightAppDeps['createWorktree']>>;
const isCreated = (value: unknown): value is Created => isRecord(value) && (!!value.error || isRecord(value.worktree));

function nightAppOf(host: SessionHost, { agents, launcher }: UnattendedWiring): NightAppDeps {
  return {
    projects: () => host.dbModule.listProjects(),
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
    const views = new Map(nightViews(nightApp, night.list()).map((view) => [view.id, view.agent]));
    const listed: unknown = dbModule.listSchedules();
    const schedules = (isList(listed) ? listed : []).map(fieldsOf).map((row) => {
      const [skipped] = checks.get(String(row.id))?.skips ?? [];
      const ran = Date.parse(text(row.lastRunAt));
      return { name: String(row.name), ranAt: Number.isNaN(ran) ? null : ran, sessionId: typeof row.lastSessionId === 'string' ? row.lastSessionId : null, skipped: skipped ? { at: Date.parse(skipped.at), text: skipped.text } : null };
    });
    const jobs = dbModule.listProjects().flatMap((project) => factory.listJobs(project.id).map((job) => ({ title: job.item.title, stage: job.stage, updatedAt: Date.parse(job.updatedAt) })));
    return morningRows({ night: night.list().map((item) => ({ ...item, agent: views.get(item.id) ?? '' })), schedules, jobs }, since);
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

function connectReserve(host: SessionHost, { agents }: UnattendedWiring, usage: UnattendedDeps['usage']): void {
  const { dbModule, userNotifications, projects } = host;
  // As a start picks it (open-terminal-plan.ts): the project's account comes before the agent's.
  const accountOf = (projectId: string | null, agentId: string | undefined): string | undefined => (projectId ? projects.claudeAccountOf(projectId) : null) ?? (agentId ? agents.store.get(agentId)?.claudeConfigDir || undefined : undefined);
  quotaReserve.connect({
    settings: () => readUnattended(dbModule),
    usage: (cli, projectId, agentId) => usage(cli, projectId, accountOf(projectId, agentId)),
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

function connectWaitTool(host: SessionHost, { agents }: UnattendedWiring, { waits, sessions }: { waits: Waits; sessions: SessionsAccess }): void {
  waitTools.deps = {
    waits,
    folderOf: (id) => sessions.session(id)?.folder ?? null,
    projectOf: (id) => sessions.session(id)?.projectId ?? null,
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

function madeOf(host: SessionHost, wiring: UnattendedWiring): Pick<UnattendedDeps, 'waits' | 'night' | 'nightApp' | 'sessions' | 'usage'> {
  const { dbModule, emit, log, claudeAccounts, projects } = host;
  const db = dbModule.database;
  const changed = (): void => emit('unattended-changed');
  const sessions = sessionsOf(host, wiring);
  const usage = createLaunchQuota({ claudeUsage: claudeUsage.raw, codexUsage: fetchCodexUsage, codexAuthMode: getAuthMode, accounts: claudeAccounts, claudeAccountOf: (id) => projects.claudeAccountOf(id), now: () => Date.now() });
  const probes = { sessionState: sessions.state, checks: checksReader(() => Date.now()), stampOf: (file: string) => waitTools.deps?.stampOf(file) ?? '' };
  const waits = new Waits({ db, probes, wake: wakerOf(host, wiring, sessions), changed, now: () => Date.now(), newId: () => randomUUID(), log });
  const nightApp = nightAppOf(host, wiring);
  const night = new NightShift({
    store: new NightStore(db),
    async held(item) {
      const profile = nightApp.profile(item.profileId);
      return quotaReserve.agentHeld(item.profileId) ?? (await quotaReserve.held(profile?.cli ?? 'claude', item.projectId, item.profileId));
    },
    start: (item) => startNightItem(nightApp, item),
    sessionState: sessions.state,
    changed,
    now: () => Date.now(),
    log,
  });
  return { waits, night, nightApp, sessions, usage };
}

export function wireUnattended(host: SessionHost, wiring: UnattendedWiring): void {
  const { ipcMain, dbModule, log, addSink, state } = host;
  const made = madeOf(host, wiring);
  const morning = morningOf(host, made.nightApp, made.night);
  connectReserve(host, wiring, made.usage);
  connectWaitTool(host, wiring, made);
  registerUnattended(ipcMain, unattendedHandlers({ ...made, db: dbModule, sent: sentBackOf(host, wiring), morning: () => morning(summarySince(host)), now: () => Date.now() }), log);
  // A CLI gives its session the real id once it has a transcript; a fork is another session, and waits stay where they are.
  addSink((channel, [from, to]) => {
    if (channel !== 'session-detected' || typeof from !== 'string' || typeof to !== 'string') return;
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
