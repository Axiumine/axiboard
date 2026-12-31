// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The unattended work as the windows use it: the settings, what an agent used, the waits of sessions, Continue at the
// reset, the queue of the night, "Send back" and the morning summary. app/unattended-wiring.ts gives it the app.

import type Database from 'better-sqlite3';
import type { MorningRow, UnattendedState, WaitView } from '../../common/ipc/agents-unattended-api';
import type { UsageReading } from '../launch-quota';
import { agentUsage, setWeeklyLimit } from './agent-usage';
import type { NightShift } from './night-shift';
import { sendBackText, commentsOf, failedChecks } from './send-back';
import { nightChangeOf, type UnattendedHandlers } from './unattended-ipc';
import { choicesOf, handOver, nightViews, type NightAppDeps } from './unattended-night';
import { tell, type SessionsAccess } from './unattended-sessions';
import { readUnattended, saveUnattended, type SettingStore } from './unattended-settings';
import { describeWait } from './wait-conditions';
import type { Wait, Waits } from './wait-until';

export interface SentBackSource {
  /** The pull request the session is linked to at this address, and the folder it is read from. */
  pull: (sessionId: string, url: string) => { number: number; folder: string } | null;
  checks: (folder: string, number: number) => Promise<unknown>;
  conversation: (folder: string, number: number) => Promise<unknown>;
  /** Writes the text to a private file and answers its path. */
  keep: (text: string) => string;
  mask: (text: string) => string;
}

export interface UnattendedDeps {
  db: SettingStore & { database: Database.Database };
  waits: Waits;
  night: NightShift;
  nightApp: NightAppDeps;
  sessions: SessionsAccess;
  usage: (cli: string, projectId: string | null, account?: string | null) => Promise<UsageReading>;
  sent: SentBackSource;
  morning: () => MorningRow[];
  now: () => number;
}

const string = (value: unknown): string => (typeof value === 'string' ? value : '');
const FULL = 100;
/** After the reset, so that the provider has counted it. */
const AFTER_RESET_MS = 60_000;

export const waitView = (deps: Pick<UnattendedDeps, 'sessions'>, { id, sessionId, spec, createdAt, expiresAt }: Wait): WaitView => ({
  ...{ id, sessionId, createdAt, expiresAt },
  kind: spec.kind,
  text: describeWait(spec),
  session: deps.sessions.session(sessionId)?.name ?? sessionId.slice(0, 8),
});

/** When the 5-hour window of the session's account is full and when it resets. */
async function resetOf(deps: UnattendedDeps, sessionId: string): Promise<number | null> {
  const session = deps.sessions.session(sessionId);
  if (!session) return null;
  const { sessionPercent, weekPercent, resetsAt } = await deps.usage(session.cli, session.projectId, session.account);
  // With the week full too, the reset of the 5 hours opens nothing.
  if (weekPercent !== null && weekPercent >= FULL) return null;
  const at = resetsAt === null ? Number.NaN : Date.parse(resetsAt);
  return sessionPercent !== null && sessionPercent >= FULL && at > deps.now() ? at : null;
}

const continueWait = (deps: UnattendedDeps, sessionId: string): Wait | undefined => deps.waits.list().find((wait) => wait.sessionId === sessionId && wait.spec.kind === 'continue');

async function continueAtReset(deps: UnattendedDeps, sessionId: string): Promise<{ ok: true; at: number } | { error: string }> {
  const reset = await resetOf(deps, sessionId);
  if (reset === null) return { error: 'The limit is not full, or the time it resets is not known.' };
  const at = reset + AFTER_RESET_MS;
  const added = deps.waits.add(sessionId, deps.sessions.session(sessionId)?.projectId ?? null, { spec: { kind: 'continue', at }, lasts: at - deps.now() + 60 * AFTER_RESET_MS });
  return 'error' in added ? added : { ok: true, at };
}

async function sendBack(deps: UnattendedDeps, sessionId: string, url: string): Promise<{ ok: true } | { error: string }> {
  const { sent, sessions } = deps;
  const pull = sent.pull(sessionId, url);
  if (!pull) return { error: 'This pull request is not linked to the session, or its folder is gone.' };
  const [checks, conversation] = await Promise.all([sent.checks(pull.folder, pull.number), sent.conversation(pull.folder, pull.number)]);
  const file = sent.keep(sendBackText({ number: pull.number, url, checks: failedChecks(checks), comments: commentsOf(conversation) }, sent.mask));
  const why = await tell(sessions, sessionId, `axiboard: the checks of pull request #${pull.number} failed. Read the file ${file} and fix them; do not push.`);
  return why ? { error: why } : { ok: true };
}

function state(deps: UnattendedDeps): UnattendedState {
  return { waits: deps.waits.list().map((wait) => waitView(deps, wait)), night: nightViews(deps.nightApp, deps.night.list()) };
}

function waitHandlers(deps: UnattendedDeps): Pick<UnattendedHandlers, 'getUnattendedState' | 'cancelSessionWait' | 'getContinueAt' | 'continueAtReset' | 'sendBackPullRequest' | 'getMorningSummary'> {
  return {
    getUnattendedState: () => state(deps),
    cancelSessionWait: (id) => (deps.waits.cancel(string(id)) ? { ok: true } : { error: 'This wait is over already.' }),
    getContinueAt: async (sessionId) => ({ resetsAt: await resetOf(deps, string(sessionId)), waitId: continueWait(deps, string(sessionId))?.id ?? null }),
    continueAtReset: (sessionId) => continueAtReset(deps, string(sessionId)),
    sendBackPullRequest: (sessionId, url) => sendBack(deps, string(sessionId), string(url)),
    getMorningSummary: () => deps.morning(),
  };
}

function nightHandlers({ night, nightApp }: UnattendedDeps): Pick<UnattendedHandlers, 'getHandOverChoices' | 'handOverTonight' | 'changeNightItem' | 'cancelNightItem'> {
  const answer = (why: string | null): { ok: true } | { error: string } => (why ? { error: why } : { ok: true });
  return {
    getHandOverChoices: (projectId) => {
      const found = choicesOf(nightApp, night, string(projectId));
      return found;
    },
    handOverTonight: (request) => handOver(nightApp, night, request),
    changeNightItem: (id, change) => {
      const asked = nightChangeOf(change);
      if (asked.profileId !== undefined && !nightApp.profile(asked.profileId)) return { error: 'The agent was deleted.' };
      return answer(night.change(string(id), asked));
    },
    cancelNightItem: (id) => answer(night.cancel(string(id))),
  };
}

export function unattendedHandlers(deps: UnattendedDeps): UnattendedHandlers {
  const { db, nightApp, now } = deps;
  return {
    ...waitHandlers(deps),
    ...nightHandlers(deps),
    getUnattendedSettings: () => readUnattended(db),
    saveUnattendedSettings: (change) => saveUnattended(db, change),
    getAgentUsage: (id) => (nightApp.profile(string(id)) ? agentUsage(db.database, string(id), new Date(now())) : { error: 'The agent was deleted.' }),
    setAgentWeeklyLimit: (id, tokens) => (nightApp.profile(string(id)) && setWeeklyLimit(db.database, string(id), tokens) ? { ok: true } : { error: 'That is not a number of tokens.' }),
  };
}
