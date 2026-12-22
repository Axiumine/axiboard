// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that continues another one, put together from what the activity
// has: the link is kept once the new session has started, and follows both
// sessions when they change id. The new one may then read the old one
// (manage/read-scope.ts).
import { createOwnership } from '../activity/ownership';
import { redact } from '../activity/redact';
import type { ActivityService } from '../activity/service';
import type { Sink } from '../broadcast';
import { continuations } from '../handoff/continuations';
import type { DbModule } from '../main-types';

export interface HandoffWiringDeps {
  db: Pick<DbModule, 'getCachedSessionInfo' | 'listProjects' | 'getAllMeta'>;
  service: Pick<ActivityService, 'store' | 'titleOf'>;
  emit: (channel: string, ...args: unknown[]) => void;
  addSink: (sink: Sink) => unknown;
}

const CHANGED = 'handoffs-changed';

/** Keeps the link to the session named by `from`, when there is such a session. */
function keepLink({ db, service }: HandoffWiringDeps, sessionId: string, from: unknown): boolean {
  if (typeof from !== 'string' || from === sessionId) return false;
  const cached = db.getCachedSessionInfo(from);
  if (!cached) return false;
  service.store.addHandoff({
    sessionId, fromSessionId: from, projectId: createOwnership(db)(from, cached.projectPath),
    title: redact(service.titleOf({ sessionId: from, title: null })), at: new Date().toISOString(),
  });
  return true;
}

export function wireHandoffs(deps: HandoffWiringDeps): void {
  const { service: { store }, emit, addSink } = deps;
  continuations.keepWith((sessionId, { continueFrom, forkFrom }) => {
    const kept = keepLink(deps, sessionId, continueFrom) || (typeof forkFrom === 'string' && store.copyHandoffs(forkFrom, sessionId));
    if (kept) emit(CHANGED);
  });
  addSink((channel, [oldId, newId]) => {
    if (channel !== 'session-detected' && channel !== 'session-forked') return;
    if (store.changeHandoffId(String(oldId), String(newId))) emit(CHANGED);
  });
}
