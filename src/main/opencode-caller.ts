// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Who calls Axiboard's tools from an OpenCode session (design 5b). One
// connection serves a whole folder, so there is no token: OpenCode itself puts
// the calling session's id in every call (`_meta["ai.opencode/sessionID"]`),
// and that alone says who calls. Never the arguments, which the model writes.
//
// The id is known from the launch on: the app chooses it, and tracks it before
// OpenCode has a row for it. A subagent acts as the main session above it, as
// Claude's and Codex's subagents do with their session's token. Every other
// session is refused, a fork too: its row has no parent_id, only a
// fork_session_id, which is never followed.
//
// Every call is checked again, here and then by the core (checkCaller): the
// session is open in this app, the tools are on in its folder, and the call
// came through the connection of that folder (or of either while it moves).

import { fieldsOf } from '../common/unknown-values';

export const REFUSALS = {
  notOurs: 'This session was not started by Axiboard, so it cannot use these tools.',
  notOpen: 'This session is not open in Axiboard. Open it there to use these tools.',
  toolsOff: "Axiboard's tools are turned off for this folder.",
  unchecked: 'Axiboard could not check which session made this call. Try again.',
};
export const META_KEY = 'ai.opencode/sessionID';
export const OPENCODE_ID = /^ses_[0-9A-Za-z]{1,64}$/;
const MAX_LEVELS = 10;

export interface CallerRefusal {
  ok: false;
  error: string;
}
export type CallerOfResult = { ok: true; callerId: string } | CallerRefusal;
type LaunchKeyResult = { ok: true; key: string } | CallerRefusal;

export interface OpencodeCallerDeps {
  parentOf: (openCodeId: string) => string | null | undefined;
  folderOf: (callerId: string) => string[];
  liveSession: (launchKey: string) => { callerId: string; projectPath: string } | null | undefined;
  enabledFor: (projectPath: string) => boolean;
}

export interface OpencodeCaller {
  track: (openCodeId: string, launchKey: string) => void;
  rekey: (fromKey: string, toKey: string) => void;
  callerOf: (meta: unknown, folder: string) => CallerOfResult;
}

const refused = (error: string): CallerRefusal => ({ ok: false, error });

/**
 *   parentOf(openCodeId)   the parent_id of its row, or null (opencode.js parentSessionId);
 *                          throws when OpenCode's database cannot be read
 *   folderOf(callerId)     the real folders whose connection may carry its calls now
 *   liveSession(launchKey) { callerId, projectPath } of the session open in this app under
 *                          that key's current id, or null
 *   enabledFor(projectPath) whether Axiboard's tools are on in that folder
 * Returns:
 *   track(openCodeId, launchKey)  at the launch, and again when a session is picked up
 *   rekey(fromKey, toKey)         the session's key changed (session-detected). An id
 *                                 stays known after its session ends: its calls are then
 *                                 told that it is not open
 *   callerOf(meta, folder)        { ok: true, callerId } or { ok: false, error } for a call
 *                                 with this _meta, through the connection of this real folder
 */
export function createOpencodeCaller({ parentOf, folderOf, liveSession, enabledFor }: OpencodeCallerDeps): OpencodeCaller {
  const launches = new Map<string, string>(); // OpenCode's id → the key the app launched it under

  /** The launch key of the session that makes calls as `openCodeId`, or a refusal. */
  function launchKeyOf(openCodeId: string): LaunchKeyResult {
    const seen = new Set<string>();
    let id = openCodeId;
    for (let level = 0; ; level++) {
      const key = launches.get(id);
      if (key !== undefined) return { ok: true, key };
      if (level === MAX_LEVELS) return refused(REFUSALS.notOurs);
      seen.add(id);
      let parent: string | null | undefined;
      try {
        parent = parentOf(id);
      } catch {
        return refused(REFUSALS.unchecked);
      }
      if (!parent || seen.has(parent)) return refused(REFUSALS.notOurs);
      id = parent;
    }
  }

  function callerOf(meta: unknown, folder: string): CallerOfResult {
    const openCodeId = fieldsOf(meta)[META_KEY];
    if (typeof openCodeId !== 'string' || !OPENCODE_ID.test(openCodeId)) return refused(REFUSALS.notOurs);
    const launch = launchKeyOf(openCodeId);
    if (!launch.ok) return launch;
    const session = liveSession(launch.key);
    if (!session) return refused(REFUSALS.notOpen);
    // Before the folder: turning the tools off lets the session's connection go.
    if (!enabledFor(session.projectPath)) return refused(REFUSALS.toolsOff);
    if (!folderOf(session.callerId).includes(folder)) return refused(REFUSALS.notOpen);
    return { ok: true, callerId: session.callerId };
  }

  return {
    track(openCodeId: string, launchKey: string) {
      launches.set(openCodeId, launchKey);
    },
    rekey(fromKey: string, toKey: string) {
      for (const [id, key] of launches) if (key === fromKey) launches.set(id, toKey);
    },
    callerOf,
  };
}
