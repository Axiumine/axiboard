// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an OpenCode session of the app holds in its service (opencode-tools.ts): the connections of its
// folders, its instructions and the code graph's server, taken and let go.

import { linkFor, realOrNull, tooOld, type Link, type OpencodeOwn, type ToolsContext, type ToolsSession } from './opencode-tools-context';

// How long a session resumed with the tools off looks for its service, to take its old text away.
const TAKE_AWAY_EVERY_MS = 500;
const TAKE_AWAY_FOR_MS = 30_000;

const sleep = (ctx: ToolsContext, ms: number): Promise<void> =>
  new Promise<void>((resolve) => {
    ctx.timers.setTimeout(resolve, ms);
  });

/** Its end has come, or another start of the session holds what it needs now. */
export const isOver = (session: ToolsSession, own: OpencodeOwn): boolean => own.ended.signal.aborted || session.opencode !== own;

/** Connect a folder for the session: its real path, or null. Never once the app quits. */
export function attach(ctx: ToolsContext, own: OpencodeOwn, link: Link, directory: string): string | null {
  if (ctx.isClosed) return null;
  const folder = link.host.retain(directory, own.holder);
  if (folder && !own.folders.includes(folder)) own.folders.push(folder);
  return folder;
}

export function letGo(ctx: ToolsContext, own: OpencodeOwn): void {
  const link = ctx.links.get(own.stateHome);
  for (const folder of own.folders) link?.host.release(folder, own.holder);
  own.folders = [];
}

/** Does the database say that this session has the app's instructions? An error says no. */
export function hasRecordedText(ctx: ToolsContext, openCodeId: string): boolean {
  try {
    return !!ctx.texts.has(openCodeId);
  } catch (err) {
    ctx.log.error('[opencode] could not read which sessions have the instructions', err);
    return false;
  }
}

function recordText(ctx: ToolsContext, openCodeId: string, written: boolean): void {
  try {
    ctx.texts.set(openCodeId, written);
  } catch (err) {
    ctx.log.error('[opencode] could not record which sessions have the instructions', err);
  }
}

/** Write the session's instructions, or take them away with null, and record which. */
export async function setText(ctx: ToolsContext, link: Link, { openCodeId, folder, text }: { openCodeId: string; folder: string; text: string | null }) {
  const result = await link.sessions.setInstructions(openCodeId, folder, text);
  if (result.ok) recordText(ctx, openCodeId, text !== null);
  return result;
}

export async function writeText(ctx: ToolsContext, own: OpencodeOwn, text: string | null): Promise<void> {
  const link = linkFor(ctx, own.stateHome);
  const folder = String(own.folders.at(-1)); // every caller holds a folder: attachLater, takeTools and rekey check
  const written = await setText(ctx, link, { openCodeId: own.openCodeId, folder, text });
  if (text !== null) own.hasText = written.ok;
  if (!written.ok) ctx.log.info(`[opencode] the instructions of ${own.openCodeId} were not ${text === null ? 'taken away' : 'written'}: ${written.error}`);
}

/**
 * The tools, connected after the start (no script, a preparation that failed,
 * picked up again, or turned on): from a later step on. The text is written
 * once the connection is there, unless it already was for this start.
 */
export async function attachLater(ctx: ToolsContext, session: ToolsSession, own: OpencodeOwn): Promise<void> {
  const link = linkFor(ctx, own.stateHome);
  const folder = attach(ctx, own, link, session.projectPath);
  if (!folder) return;
  const isReady = await link.host.ready(folder);
  if (session.opencode !== own || !own.tools) return;
  if (!isReady) {
    if ((await link.service.supportsClientMcp()) === 'no') tooOld(ctx, link, session);
    return;
  }
  // A new session has no row in OpenCode yet: its text comes at its re-key (rekey).
  if (own.hasText || (session.pendingLaunch && !session.realSessionId)) return;
  await writeText(ctx, own, ctx.instructionsFor(link.host.serverName(folder) ?? ctx.name));
}

/**
 * A session resumed, or picked up again, with the tools off, which the
 * database says got the app's instructions in an earlier start: they must not
 * tell it that it has the tools. Its service may only be starting.
 */
export async function takeAwayOldText(ctx: ToolsContext, session: ToolsSession, own: OpencodeOwn): Promise<void> {
  const link = linkFor(ctx, own.stateHome);
  const folder = realOrNull(ctx, session.projectPath);
  for (let waited = 0; folder && waited < TAKE_AWAY_FOR_MS; waited += TAKE_AWAY_EVERY_MS) {
    if (session.opencode !== own || own.tools || ctx.isClosed) return;
    if ((await link.service.discover()).ok) {
      const removed = await setText(ctx, link, { openCodeId: own.openCodeId, folder, text: null });
      if (!removed.ok) ctx.log.info(`[opencode] the instructions of ${own.openCodeId} were not taken away: ${removed.error}`);
      return;
    }
    await sleep(ctx, TAKE_AWAY_EVERY_MS);
  }
}

export function giveTools(ctx: ToolsContext, own: OpencodeOwn): void {
  own.tools = true;
  ctx.caller.track(own.openCodeId, own.key);
}

export function takeTools(ctx: ToolsContext, own: OpencodeOwn): void {
  // Written in this start (its record may not have been saved), or in an earlier one.
  const hasText = own.hasText || hasRecordedText(ctx, own.openCodeId);
  own.tools = false;
  own.hasText = false;
  if (!own.folders.length) return;
  if (hasText) void writeText(ctx, own, null);
  letGo(ctx, own);
}

interface OwnStart {
  stateHome?: string;
  launchFolder?: string | null;
  canHaveTools?: boolean;
  usesModel?: boolean;
  graph?: unknown;
}

export function makeOwn(ctx: ToolsContext, key: string, openCodeId: string, start: OwnStart = {}): OpencodeOwn {
  const { stateHome = ctx.defaultStateHome, launchFolder = null, canHaveTools = ctx.platform !== 'win32', usesModel = false, graph = null } = start;
  ctx.holders += 1;
  return {
    openCodeId,
    key,
    holder: `opencode-${ctx.holders}`,
    stateHome,
    folders: [],
    tools: false,
    hasText: false,
    launchFolder,
    canHaveTools,
    isMoving: false,
    isTooOld: false,
    ended: new AbortController(),
    usesModel,
    graph: canHaveTools ? graph : null,
    graphFolder: null,
  };
}

// --- The code graph (design 5d; opencode-graph.js) ---

/**
 * Its server for the session's folder, in the service of its state folder,
 * once. Resolves what ensure says. Never for a session that has ended, or
 * that another start of it has taken over: nothing would let the folder go.
 */
export function ensureGraph(ctx: ToolsContext, { session, own, link }: { session: ToolsSession; own: OpencodeOwn; link: Link }, folder: string): Promise<unknown> {
  if (!own.graph || own.graphFolder || ctx.isClosed || isOver(session, own)) return Promise.resolve('unavailable');
  own.graphFolder = folder;
  return link.graph.ensure(folder, own.graph);
}

/** After the start: without the script, picked up again, or a preparation that did not get to it. */
export function graphLater(ctx: ToolsContext, session: ToolsSession, own: OpencodeOwn): void {
  if (!own.graph || own.graphFolder || own.isTooOld || ctx.isClosed) return;
  void ensureGraph(ctx, { session, own, link: linkFor(ctx, own.stateHome) }, session.projectPath);
}

export function letGraphGo(ctx: ToolsContext, own: OpencodeOwn): void {
  if (own.graphFolder) ctx.links.get(own.stateHome)?.graph.release(own.graphFolder);
  own.graphFolder = null;
}
