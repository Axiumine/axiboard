// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What happens to the OpenCode sessions of the app after their start (opencode-tools.ts): picked up again,
// ended, re-keyed, moved, their settings and the code graph changed, and the app's quit.

import path from 'path';
import { removeLaunchFolder, removeLaunchFolders } from './opencode-launch';
import { linkFor, liveSessions, realOrNull, sessionWith, type OpencodeOwn, type ToolsContext, type ToolsSession } from './opencode-tools-context';
import { attach, attachLater, giveTools, graphLater, hasRecordedText, letGo, letGraphGo, makeOwn, takeAwayOldText, takeTools, writeText } from './opencode-tools-holds';

const MOVE_TIME_LIMIT_MS = 30_000;

/** Where the session's service was registered, as herdr-core kept it, else the default. */
function keptStateHome(ctx: ToolsContext, labels: Record<string, unknown>): string {
  const kept = typeof labels.opencodeState === 'string' ? labels.opencodeState : '';
  return path.isAbsolute(kept) ? kept : ctx.defaultStateHome;
}

/**
 * A session herdr-core kept running: its tools come back as its folder's
 * setting says, and the code graph's server (`graph`, as for a launch) is
 * made sure of again: the service may have lost it while the app was closed.
 */
export function adopted(ctx: ToolsContext, key: string, session: ToolsSession, { labels, graph }: { labels: Record<string, unknown>; graph: unknown }): void {
  const stateHome = keptStateHome(ctx, labels);
  const own = makeOwn(ctx, key, session.pendingLaunch?.tag || key, { stateHome, graph });
  ctx.stateHomes.set(own.openCodeId, stateHome);
  session.opencode = own;
  if (own.canHaveTools && ctx.settingsFor(session.projectPath).agentSessions) {
    giveTools(ctx, own);
    void attachLater(ctx, session, own);
  } else if (hasRecordedText(ctx, own.openCodeId)) {
    // It had them when the app quit: its text must not say that it still has.
    void takeAwayOldText(ctx, session, own);
  }
  graphLater(ctx, session, own);
}

/** It ended (or the app quits without herdr-core). What a newer process of it holds stays. */
export function exited(ctx: ToolsContext, session?: ToolsSession | null): void {
  const own = session?.opencode;
  if (!own) return;
  session.opencode = null;
  own.ended.abort();
  // A stop_session after its end finds it by the key it ended under.
  ctx.endedIds.set(own.key, own.openCodeId);
  letGo(ctx, own);
  letGraphGo(ctx, own);
  // Its id stays known: OpenCode may still make its calls, which are told that it is not open.
  removeLaunchFolder(own.launchFolder);
}

async function writeFirstText(ctx: ToolsContext, own: OpencodeOwn): Promise<void> {
  const name = linkFor(ctx, own.stateHome).host.serverName(String(own.folders.at(-1)));
  await writeText(ctx, own, await ctx.textFor(own, name));
}

/** A session's id changed (session-detected). A new one that has no text yet gets it now: OpenCode has it. */
export function rekey(ctx: ToolsContext, from: string, to: string): void {
  ctx.caller.rekey(from, to);
  const session = sessionWith(ctx, to);
  const own = session?.opencode;
  if (!own || own.key !== from) return;
  own.key = to;
  if (own.tools && !own.hasText && own.folders.length) void writeFirstText(ctx, own);
}

/** The settings changed somewhere: a session whose folder turned the tools on or off follows. */
export function settingsChanged(ctx: ToolsContext): void {
  for (const session of liveSessions(ctx)) {
    const own = session.opencode;
    const isOn = own.canHaveTools && !!ctx.settingsFor(session.projectPath).agentSessions;
    if (isOn === own.tools) continue;
    if (isOn) {
      giveTools(ctx, own);
      void attachLater(ctx, session, own);
    } else {
      takeTools(ctx, own);
    }
  }
}

/** A session in another folder now (OpenCode's database says so): the new folder first, then the old one goes. */
async function move(ctx: ToolsContext, session: ToolsSession, own: OpencodeOwn, directory: string): Promise<void> {
  own.isMoving = true;
  const link = linkFor(ctx, own.stateHome);
  const before = [...own.folders];
  const folder = attach(ctx, own, link, directory);
  if (folder) {
    await new Promise<void>((resolve) => {
      const timer = ctx.timers.setTimeout(resolve, MOVE_TIME_LIMIT_MS);
      void link.host.ready(folder).then(() => {
        ctx.timers.clearTimeout(timer);
        resolve();
      });
    });
  }
  own.isMoving = false;
  if (session.opencode !== own || !own.tools || !folder) return;
  for (const old of before) link.host.release(old, own.holder);
  own.folders = own.folders.filter((kept) => !before.includes(kept));
}

/** The folder OpenCode says the session is in now; null when it cannot be told. */
function folderNow(ctx: ToolsContext, own: OpencodeOwn): string | null | undefined {
  try {
    return ctx.harness().sessionFolder(own.openCodeId);
  } catch {
    return null;
  }
}

export function checkMoves(ctx: ToolsContext): void {
  for (const session of liveSessions(ctx)) {
    const own = session.opencode;
    if (!own.tools || own.isMoving || !own.folders.length) continue;
    const directory = folderNow(ctx, own);
    const real = directory && realOrNull(ctx, directory);
    if (directory && real && !own.folders.includes(real)) void move(ctx, session, own, directory);
  }
}

/** At the start of the app: the launch folders of earlier runs, not those of this one's launches. */
export function removeOldLaunches(ctx: ToolsContext): void {
  const kept = new Set(liveSessions(ctx).map((session) => session.opencode.launchFolder));
  removeLaunchFolders(ctx.launchDir, (folder) => !kept.has(folder));
}

const realsOf = (ctx: ToolsContext, list: string[]): string[] => list.map((folder) => realOrNull(ctx, folder) ?? folder);

/** Whether a folder is one of `reals` or inside one of them. */
function within(reals: string[]): (folder: string) => boolean {
  const holds = (real: string, folder: string): boolean => folder === real || folder.startsWith(real.endsWith(path.sep) ? real : real + path.sep);
  return (folder) => reals.some((real) => holds(real, folder));
}

/** The sessions in a folder that `isGone` forget the graph: the folder they had it in is added to `gone`. */
function forgetGraph(ctx: ToolsContext, isGone: (folder: string) => boolean, gone: Set<string>): void {
  for (const session of liveSessions(ctx)) {
    const own = session.opencode;
    if (!own.graph) continue;
    const at = own.graphFolder ?? session.projectPath;
    const real = realOrNull(ctx, at) ?? at;
    if (!isGone(real)) continue;
    if (own.graphFolder) gone.add(real);
    own.graph = null;
    own.graphFolder = null;
  }
}

/**
 * The code graph turned off for these folders (knowledge.js): it is taken
 * away there, and from the sessions in them, also those still being
 * prepared, where this run added it to the same service and OpenCode's
 * configuration has no CBM (opencode-graph.js). Not inside `kept`, the
 * folders of another project with the graph on: their sessions share the
 * server. The sessions run on.
 */
export function graphOff(ctx: ToolsContext, folders: string[], kept: string[] = []): void {
  const [isOff, isKept] = [within(realsOf(ctx, folders)), within(realsOf(ctx, kept))];
  const isGone = (folder: string): boolean => isOff(folder) && !isKept(folder);
  const gone = new Set(realsOf(ctx, folders).filter(isGone));
  forgetGraph(ctx, isGone, gone);
  for (const link of ctx.links.values()) for (const folder of gone) link.graph.remove(folder);
}

/** The app quits: every connection closes, and the graphs stop. herdr-core's sessions get both back at the next start. */
export function close(ctx: ToolsContext): void {
  ctx.isClosed = true;
  for (const link of ctx.links.values()) {
    link.host.close();
    link.graph.close();
  }
}
