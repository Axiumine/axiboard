// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that continues another one, put together from what the activity
// has. A window asks what to start it with (plan-handoff), has the copy of the
// old conversation written (write-handoff) and starts a session with
// `continueFrom`. The link is kept once that session has started, and follows
// both sessions when they change id; the new one may then read the old one
// (manage/read-scope.ts).
import fs from 'node:fs';
import type { HandoffPlan, Handoffs } from '../../common/ipc/handoff-answers';
import { isList, saidBy } from '../../common/unknown-values';
import { createOwnership } from '../activity/ownership';
import { redact } from '../activity/redact';
import type { ActivityService } from '../activity/service';
import type { ActivityStore } from '../activity/store';
import { AgentLinks, goingOnAgent } from '../agents/links';
import type { Sink } from '../broadcast';
import { continuations } from '../handoff/continuations';
import { createHandoffFiles, type HandoffFiles } from '../handoff/files';
import { conversationOf, headOf, MESSAGES_MAX } from '../handoff/prompt';
import type { IpcMainLike, Wrappers } from '../ipc/handler-types';
import { getHandler } from '../ipc-registry';
import type { DbModule } from '../main-types';
import { CLI_NAMES } from '../session-starts';
import type { TranscriptReads } from '../transcript-reads';
import { offerContinuation, type ContinuationDeps } from '../remote-handoff';
import { messagesOf } from '../turn-text';

export interface HandoffWiringDeps {
  db: Pick<DbModule, 'DATA_DIR' | 'getMeta' | 'getCachedSessionInfo' | 'listProjects' | 'getAllMeta'> & Partial<Pick<DbModule, 'database'>>;
  service: Pick<ActivityService, 'store' | 'titleOf' | 'projectOf' | 'settings'>;
  transcripts: Pick<TranscriptReads, 'lastMessages'>;
  /** Starts what a paired phone continues (remote-handoff.ts). */
  launcher: Pick<ContinuationDeps, 'launch'>;
  wrappers: Pick<Wrappers, 'guarded'>;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: Sink) => unknown;
}

const CLI_LABELS = new Map(Object.entries(CLI_NAMES));
const CHANGED = 'handoffs-changed';
/** How long the copy of a conversation is kept. */
const KEPT_MS = 30 * 24 * 60 * 60 * 1000;
const NO_CONVERSATION = { error: 'This session has no conversation yet.' };
const FOLDER_GONE = { error: 'The folder of this session is gone.' };

/** The old session as it is now, with the last `count` messages of its conversation. */
async function readOld({ db, service, transcripts }: HandoffWiringDeps, sessionId: unknown, count: number) {
  const row = typeof sessionId === 'string' ? db.getCachedSessionInfo(sessionId) : null;
  if (!row) return NO_CONVERSATION;
  const { sessionId: id, projectPath } = row;
  if (!projectPath || !fs.existsSync(projectPath)) return FOLDER_GONE;
  const cli = row.runtime;
  const label = CLI_LABELS.get(cli) ?? cli;
  const messages = await transcripts.lastMessages(row, count, (entries, n) => messagesOf(entries, n, cli));
  if (!messages.length) return NO_CONVERSATION;
  return { id, projectPath, cli, label, messages, title: service.titleOf({ sessionId: id, title: null }) };
}

export async function isRunning(sessionId: string): Promise<boolean> {
  const open = await getHandler('get-active-sessions')?.fn(null);
  return isList(open) && open.includes(sessionId);
}

/** Whether search_actions would find what the session did: its project keeps an index, and has it in there. */
function hasActions(service: HandoffWiringDeps['service'], sessionId: string): boolean {
  const projectId = service.projectOf(sessionId) ?? null;
  return projectId !== null && service.settings(projectId).index;
}

async function planOf(deps: HandoffWiringDeps, files: HandoffFiles, sessionId: unknown): Promise<HandoffPlan | { error: string }> {
  const old = await readOld(deps, sessionId, 1);
  if ('error' in old) return old;
  const { id, title, cli, label, projectPath } = old;
  const path = files.pathOf(id);
  if (!path) return NO_CONVERSATION;
  const meta = deps.db.getMeta(id);
  const agent = goingOnAgent(deps.db.database, id);
  return {
    title,
    cli,
    projectPath,
    projectId: meta?.projectId ?? null,
    trackId: meta?.trackId ?? null,
    running: await isRunning(id),
    head: headOf({ title, cli: label, sessionId: id, path, hasActions: hasActions(deps.service, id) }),
    ...(agent ? { agentProfileId: agent } : {}),
  };
}

async function writeCopy(deps: HandoffWiringDeps, files: HandoffFiles, sessionId: unknown): Promise<{ path: string } | { error: string }> {
  // One more than the file keeps: it then says that older ones were left out.
  const old = await readOld(deps, sessionId, MESSAGES_MAX + 1);
  if ('error' in old) return old;
  const { id, title, label, messages } = old;
  files.removeOlderThan(KEPT_MS, Date.now());
  try {
    return { path: files.write(id, conversationOf({ title, cli: label, sessionId: id }, messages)) };
  } catch (err) {
    return { error: `The conversation was not saved: ${saidBy(err)}` };
  }
}

/** The links by the session that continues. */
function linksOf(store: ActivityStore, database: HandoffWiringDeps['db']['database']): Handoffs {
  const links = new Map<string, Handoffs[string]>();
  const agents = database ? new AgentLinks(database) : null;
  for (const { sessionId, fromSessionId, title } of store.handoffs()) {
    // A session born from Ask may read the one it was asked from, and continues nothing.
    if (agents?.linkOf(sessionId)?.how === 'asked') continue;
    links.set(sessionId, { from: [...(links.get(sessionId)?.from ?? []), fromSessionId], title });
  }
  return Object.fromEntries(links);
}

/** Keeps the link to the session named by `from`, when there is such a session. */
function keepLink({ db, service }: HandoffWiringDeps, sessionId: string, from: unknown): boolean {
  if (typeof from !== 'string' || from === sessionId) return false;
  const cached = db.getCachedSessionInfo(from);
  if (!cached) return false;
  service.store.addHandoff({
    sessionId,
    fromSessionId: from,
    projectId: createOwnership(db)(from, cached.projectPath),
    title: redact(service.titleOf({ sessionId: from, title: null })),
    at: new Date().toISOString(),
  });
  return true;
}

/** What is kept of the links: at each start, and at each change of id. */
function followLinks(deps: HandoffWiringDeps): void {
  const {
    service: { store },
    emit,
    addSink,
  } = deps;
  continuations.keepWith((sessionId, { continueFrom, forkFrom }) => {
    const kept = keepLink(deps, sessionId, continueFrom) || (typeof forkFrom === 'string' && store.copyHandoffs(forkFrom, sessionId));
    if (kept) emit(CHANGED);
  });
  addSink((channel, [oldId, newId]) => {
    if (channel !== 'session-detected' && channel !== 'session-forked') return;
    if (store.changeHandoffId(String(oldId), String(newId))) emit(CHANGED);
  });
}

export function wireHandoffs(ipcMain: IpcMainLike, deps: HandoffWiringDeps): void {
  const {
    db,
    service,
    wrappers: { guarded },
  } = deps;
  const files = createHandoffFiles(db.DATA_DIR);
  files.removeOlderThan(KEPT_MS, Date.now());
  followLinks(deps);
  offerContinuation({
    plan: (sessionId) => planOf(deps, files, sessionId),
    write: (sessionId) => writeCopy(deps, files, sessionId),
    launch: (spec, trusted) => deps.launcher.launch(spec, trusted),
    links: () => linksOf(service.store, db.database),
  });
  ipcMain.handle(
    'get-handoffs',
    guarded(() => linksOf(service.store, db.database)),
  );
  ipcMain.handle(
    'plan-handoff',
    guarded((sessionId: unknown) => planOf(deps, files, sessionId)),
  );
  ipcMain.handle(
    'write-handoff',
    guarded((sessionId: unknown) => writeCopy(deps, files, sessionId)),
  );
}
