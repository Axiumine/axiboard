// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the app asks OpenCode's service about a session that is there (opencode-tools.ts, design 5c): what it
// does, the line that wakes it (design 8), and its stop.

import { isRecentVersion } from './opencode-service';
import { NOT_CHECKED, SESSION_ID } from './opencode-sessions';
import { folderOf, isOpen, linkFor, realOrNull, sessionWith, type Link, type OpencodeOwn, type StopResult, type ToolsContext, type ToolsSession } from './opencode-tools-context';

// One deadline for a Stop, under the phone's 20 s: then its requests are aborted, and the terminal closes.
export const STOP_DEADLINE_MS = 15_000;

/** Does the app ask the service about this session? Only with the tools or a chosen model, and where they can work. */
const usesService = (own: OpencodeOwn | null | undefined): own is OpencodeOwn => !!own && own.canHaveTools && !own.isTooOld && (own.tools || own.usesModel);

/** Does the app ask the service about this session now? Not without a service registered: the TUI then runs its own. */
const asksService = (ctx: ToolsContext, own: OpencodeOwn | null | undefined): own is OpencodeOwn => usesService(own) && ctx.hasRegistration(own.stateHome);

/** An answer the service could not give, when its registration went meanwhile, or its process ended. */
async function withoutService<T>(link: Link, answer: T, signal?: AbortSignal): Promise<T | null> {
  const { reason } = await link.service.discover(signal ? { signal } : {});
  return reason === 'missing' || reason === 'gone' ? null : answer;
}

/**
 * What an open session does, by the id the app has for it now, its subagents
 * included: a promise of 'working', 'waiting', 'idle' or 'unknown' (an error
 * of the service, never idle), or of null when no service is registered.
 * Null at once for a session the app does not ask the service about.
 */
export function state(ctx: ToolsContext, id: string): Promise<string | null> | null {
  const session = sessionWith(ctx, id);
  const own = session?.opencode;
  if (!session || !asksService(ctx, own)) return null;
  const link = linkFor(ctx, own.stateHome);
  return link.sessions.state(own.openCodeId, folderOf(ctx, session))
    .then(now => (now === 'unknown' ? withoutService(link, now) : now));
}

// --- The wake of a squad's message (design 8; squad-delivery.js) ---

/** Can the session read its squad's messages: does it have the tools now? */
export function hasTools(ctx: ToolsContext, id: string): boolean {
  const own = sessionWith(ctx, id)?.opencode;
  return !!own && own.tools && own.canHaveTools && !own.isTooOld;
}

/** Send the wake line through the session's service: 'sent', 'failed' or 'unknown' (opencode-sessions.js). */
export async function prompt(ctx: ToolsContext, id: string, text: string, messageId: string): Promise<string> {
  const session = sessionWith(ctx, id);
  const own = session?.opencode;
  if (!session || !hasTools(ctx, id) || !asksService(ctx, own)) return 'failed';
  return linkFor(ctx, own.stateHome).sessions.prompt(own.openCodeId, folderOf(ctx, session), text, messageId);
}

/** Whether a wake sent earlier is there: 'found', 'missing' or 'unknown'. */
export async function findPrompt(ctx: ToolsContext, id: string, messageId: string): Promise<string> {
  const session = sessionWith(ctx, id);
  const own = session?.opencode;
  if (!session || !hasTools(ctx, id) || !asksService(ctx, own)) return 'unknown';
  return linkFor(ctx, own.stateHome).sessions.findPrompt(own.openCodeId, folderOf(ctx, session), messageId);
}

/** Another open session of the app has this OpenCode id: one started with start_session, never stopped with another. */
const isOtherOpen = (ctx: ToolsContext, id: string, session: ToolsSession | null | undefined): boolean => [...ctx.sessions.values()].some(other => other !== session && isOpen(other) && other.opencode?.openCodeId === id);

/**
 * Stop a session's agent and its subagents in the service of `stateHome`,
 * with one deadline that aborts what is pending. A promise of { stopped,
 * automations } (opencode-sessions.js), or of null when that service is not
 * there (its registration is missing, or its process has ended: so have its
 * agents) or is older than 2.4.1: then the terminal alone, as before. Null at
 * once when none is registered. Any other failure, a living service that does
 * not answer included, is a stop that is not confirmed.
 */
function stopThere(ctx: ToolsContext, { stateHome, openCodeId, folder }: { stateHome: string; openCodeId: string; folder: string | null }, spare: (id: string) => boolean): Promise<StopResult | null> | null {
  if (!ctx.hasRegistration(stateHome)) return null;
  const link = linkFor(ctx, stateHome);
  const deadline = new AbortController();
  const timer = ctx.timers.setTimeout(() => deadline.abort(), STOP_DEADLINE_MS);
  const notConfirmed: StopResult = { stopped: false, automations: NOT_CHECKED };
  // Asked again after each wait: it may have come meanwhile.
  const isLate = (): boolean => deadline.signal.aborted;
  const stopping = async (): Promise<StopResult | null> => {
    const found = await link.service.discover({ signal: deadline.signal });
    if (isLate()) return notConfirmed;
    if (!found.ok) return found.reason === 'missing' || found.reason === 'gone' ? null : notConfirmed;
    if (!isRecentVersion(found.version)) return null;
    const result = await link.sessions.stop(openCodeId, folder, { spare, signal: deadline.signal });
    return result.stopped || isLate() ? result : withoutService(link, result, deadline.signal);
  };
  return stopping().finally(() => ctx.timers.clearTimeout(timer));
}

/**
 * The Stop of an open OpenCode session, its terminal closed afterwards: for
 * any session the app opened, with the tools or not (the user asked for it),
 * where a service can have it: not on Windows or with its own server, and
 * only under an id of OpenCode's. null at once for any other, whose terminal
 * alone stops it.
 */
export function stop(ctx: ToolsContext, key: string, session?: ToolsSession | null): Promise<StopResult | null> | null {
  const own = session?.opencode;
  if (!session || !own?.canHaveTools || !SESSION_ID.test(own.openCodeId)) return null;
  return stopThere(ctx, { stateHome: own.stateHome, openCodeId: own.openCodeId, folder: folderOf(ctx, session) }, id => isOtherOpen(ctx, id, session));
}

/**
 * stop_session on a session whose terminal has already closed, by the core's
 * id for it: its agent may still work in the service. The same stop, by the
 * id OpenCode has for it (a new one ended before its re-key is known by its
 * first key), in the service its launch script named (or the default one).
 * Without its folder, its automations are 'not checked'. null at once where
 * there can be none of 2.4.1 or newer to ask: today's answer then holds.
 */
export function stopEnded(ctx: ToolsContext, id: string, folder?: string | null): Promise<StopResult | null> | null {
  const openCodeId = ctx.endedIds.get(id) ?? id;
  if (ctx.platform === 'win32' || !SESSION_ID.test(openCodeId)) return null;
  const directory = folder ? realOrNull(ctx, folder) ?? folder : null;
  return stopThere(ctx, { stateHome: ctx.stateHomes.get(openCodeId) ?? ctx.defaultStateHome, openCodeId, folder: directory }, other => isOtherOpen(ctx, other, null));
}
