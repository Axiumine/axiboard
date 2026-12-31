// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session does with its squad (session-control.ts): its messages, its status, the files it claims, and the
// story.md that tells them.

import type { createDestination } from './manage/destination';
import { ALL, LEAD, OWNER, PARENT } from './manage/squad-link';
import { squadNameOf } from './session-control-guards';
import { NOT_IN_SQUAD, NOT_OPEN, refuse } from './session-control-messages';
import type { SessionControlDeps, SquadMemberRow } from './session-control-deps';
import type { FollowedSession, SessionStateName } from './session-control-live';
import type { SessionReads } from './session-control-read';
import { wakeLine } from './squad-delivery';
import type { ControlLiveState, SessionMeta } from './session-control-types';
import type { SquadMember } from './squad-store';

const NO_TOOLS = "That session does not have Axiboard's tools, so it cannot read messages.";
type Deps = Pick<SessionControlDeps, 'db' | 'squads' | 'hasTools' | 'newId' | 'log' | 'notify' | 'wake' | 'agents'>;

/** What the squad's tools read of the sessions. */
export interface SquadSessions {
  reads: Pick<SessionReads, 'rowOf'>;
  placeOf: ReturnType<typeof createDestination>['placeOf'];
  stateOf: (id: string) => SessionStateName;
  runningSession: (id: string) => ControlLiveState | null;
}

function createStory({ db, squads, log }: Deps, { reads, placeOf, stateOf }: SquadSessions) {
  /** story.md of a squad, with its members as list_sessions sees them now. */
  function writeStory(squadId: string): string {
    const members: SquadMember[] = db.squadMembers(squadId).map(({ sessionId, squadName }) => {
      const row = reads.rowOf(sessionId);
      return { name: squadName, cli: row.runtime, project: placeOf(sessionId, row.projectPath).project?.name ?? null, state: stateOf(sessionId) };
    });
    return squads.writeStory(squadId, members);
  }

  /** The story follows each change; the change is made even if the story cannot be written. */
  function storyAfterChange(squadId: string): void {
    try {
      writeStory(squadId);
    } catch (err) {
      log.error("[session-control] could not write a squad's story", err);
    }
  }

  /** "Squad messages" in a session's menu (main.js get-squad-story). */
  function squadStory(sessionId: string): { file: string } | { error: string } {
    const squadId = db.getMeta(sessionId)?.squadId;
    if (!squadId) return { error: 'This session is not in a squad.' };
    try {
      return { file: writeStory(squadId) };
    } catch (err) {
      log.error("[session-control] could not write a squad's story", err);
      return { error: "Axiboard could not write the squad's messages." };
    }
  }

  return { storyAfterChange, squadStory };
}

/** The caller's squad and name. A session alone is the lead of a squad of its own from now on. */
function ownSquad({ db, newId }: Deps, callerId: string): { squadId: string; name: string } {
  const meta = db.getMeta(callerId);
  if (meta?.squadId) return { squadId: meta.squadId, name: squadNameOf(meta.squadName) };
  const squadId = newId();
  db.setSessionLaunch(callerId, { launchedBy: meta?.launchedBy || null, squadId, squadName: LEAD });
  return { squadId, name: LEAD };
}

/**
 * Where a message from the caller to `to` goes: { to, wakes }, the address it
 * is stored under and the sessions to wake. Refused when it can reach no one.
 */
function addressed({ db, hasTools }: Deps, callerId: string, to: string): { to: string; wakes: SquadMemberRow[] } {
  if (to === OWNER) return { to, wakes: [] };
  const { squadId, launchedBy } = db.getMeta(callerId) ?? {};
  const members = squadId ? db.squadMembers(squadId) : [];
  if (to === ALL) return { to, wakes: members.filter((member) => member.sessionId !== callerId && hasTools(member.sessionId)) };
  const name = to === PARENT ? members.find((member) => member.sessionId === launchedBy)?.squadName : to;
  const member = name && members.find((one) => one.squadName === name);
  if (!member) refuse(NOT_IN_SQUAD);
  if (!hasTools(member.sessionId)) refuse(NO_TOOLS);
  return { to: member.squadName, wakes: [member] };
}

function createMail(deps: Deps, storyAfterChange: (squadId: string) => void) {
  const { db, squads, notify, wake } = deps;

  function sendMessage(caller: FollowedSession, { to, subject, body }: { to: string; subject: string; body: string }) {
    const { to: address, wakes } = addressed(deps, caller.id, to);
    const { squadId, name } = ownSquad(deps, caller.id);
    // Another session reads it under Axiboard's line of who speaks, when an agent is one of the two (agents/agent-header.ts).
    const said = address === OWNER ? body : (deps.agents?.said(caller.id, { sessionIds: wakes.map((member) => member.sessionId) }, body) ?? body);
    const { number } = squads.post({ squadId, from: name, to: address, subject, body: said });
    for (const member of wakes) wake(member.sessionId, wakeLine(number, name));
    const told = address === OWNER ? notify(caller.id, { kind: 'message', title: subject, body }) : null;
    storyAfterChange(squadId);
    return told && 'error' in told ? { number, notNotified: told.error } : { number };
  }

  /** notify_user: the user hears of it now, and the session goes on. */
  function notifyUser(caller: FollowedSession, { title: given, message = '' }: { title: string; message?: string }) {
    const title = given.replace(/\s+/g, ' ').trim();
    if (!title) refuse('"title" must not be blank.');
    const told = notify(caller.id, { kind: 'agent', title, body: message.trim() });
    if ('error' in told) refuse(told.error);
    return { notified: true };
  }

  function readMessages(caller: FollowedSession, { peek }: { peek?: boolean }) {
    const { squadId, squadName }: SessionMeta = db.getMeta(caller.id) ?? {};
    const options = peek === undefined ? {} : { peek };
    return squadId ? squads.unread(squadId, squadNameOf(squadName), options) : [];
  }

  return { sendMessage, notifyUser, readMessages };
}

// --- Status and claimed files (design 9) ---

function createWork(deps: Deps, runningSession: SquadSessions['runningSession'], storyAfterChange: (squadId: string) => void) {
  const { db, squads } = deps;

  function setStatus(caller: FollowedSession, fields: { issue?: string; files?: string; next?: string; blocked?: string }) {
    const { squadId, name } = ownSquad(deps, caller.id);
    const status = squads.setStatus(squadId, name, fields);
    storyAfterChange(squadId);
    return status;
  }

  /** The folder a caller's paths are from: the one it runs in. */
  function callerFolder(caller: FollowedSession): string {
    return runningSession(caller.id)?.projectPath || refuse(NOT_OPEN);
  }

  function claimFiles(caller: FollowedSession, { paths, minutes }: { paths: string[]; minutes: number }) {
    const folder = callerFolder(caller);
    const { squadId, name } = ownSquad(deps, caller.id);
    const result = squads.claim(squadId, name, { folder, paths, minutes });
    storyAfterChange(squadId);
    return result;
  }

  function releaseFiles(caller: FollowedSession, { paths }: { paths?: string[] }) {
    const folder = callerFolder(caller);
    const { squadId, squadName }: SessionMeta = db.getMeta(caller.id) ?? {};
    if (!squadId) return { released: 0 };
    const released = squads.release(squadId, squadNameOf(squadName), paths ?? null, folder);
    if (released) storyAfterChange(squadId);
    return { released };
  }

  return { setStatus, claimFiles, releaseFiles };
}

/** The tools of a squad, and `squadStory` for the session's menu. */
export function createSquadTools(deps: Deps, sessions: SquadSessions) {
  const { storyAfterChange, squadStory } = createStory(deps, sessions);
  return { squadStory, ...createMail(deps, storyAfterChange), ...createWork(deps, sessions.runningSession, storyAfterChange) };
}
