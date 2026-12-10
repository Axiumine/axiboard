// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions that other sessions started (legacy session-launches.js, session-control.js).
// A row carries `launchedBy`, the id of the session that started it, and `squadName`, its
// name in their squad. From them: the chip of a row, the menu items that open the session on
// the other end or the squad's messages, and the groups of "Launched by" in the overview and
// the drawers. A session whose launcher is not listed counts as started by none.
//
// The pure functions are plain exports. currentLaunchIndex (made once for what is drawn at
// once) and "Squad messages" read the page, so they come from createSessionLaunches over a
// LaunchesEnv, looked up when used (never when the module loads).
import { cleanDisplayName, escapeAttr, escapeHtml } from '../../ui/utils';
import type { LaunchChip, LaunchGroup, LaunchIndex, LaunchMenuItem, PSession } from './types';
import { alertOnTarget } from '../../ui/overlay-target';

export const LAUNCH_TITLE_MAX = 40;

/** What launches reads from the page. */
export interface LaunchesEnv {
  /** The shell (app/shell/state.ts): every session the window knows. */
  readonly sessionMap: Map<string, PSession>;
  /** files-view.js: opens a file in a window of its own. */
  openFileInWindow(file: string): unknown;
}

/** Who launched whom among `sessions` (any iterable): { parentOf(id) -> session | null, childrenOf(id) -> session[] }. */
export function buildLaunchIndex(sessions: Iterable<PSession>): LaunchIndex {
  const byId = new Map<string, PSession>();
  for (const session of sessions) if (session?.sessionId) byId.set(session.sessionId, session);
  const parentOf = (id: string): PSession | null => {
    const launcher = byId.get(id)?.launchedBy;
    return (launcher && launcher !== id && byId.get(launcher)) || null;
  };
  const children = new Map<string, PSession[]>();
  for (const session of byId.values()) {
    const parent = parentOf(session.sessionId);
    if (!parent) continue;
    if (!children.has(parent.sessionId)) children.set(parent.sessionId, []);
    children.get(parent.sessionId)!.push(session);
  }
  return { parentOf, childrenOf: (id) => children.get(id) || [] };
}

/** A session's title as its row shows it, cut to fit a chip. */
export function launchTitle(session: PSession): string {
  const title = cleanDisplayName(session.name || session.aiTitle || session.summary || session.firstPrompt) || 'New session';
  return title.length > LAUNCH_TITLE_MAX ? title.slice(0, LAUNCH_TITLE_MAX - 1) + '…' : title;
}

/**
 * What a session's chip says, { text, title }: who launched it and its name in
 * the squad, or how many it launched when nobody launched it; null otherwise.
 */
export function launchChip(session: PSession, index: LaunchIndex): LaunchChip | null {
  const parent = index.parentOf(session.sessionId);
  if (parent) {
    const title = launchTitle(parent);
    return { text: `↳ ${title}` + (session.squadName ? ` · ${session.squadName}` : ''), title: `Launched by ${title}` };
  }
  const count = index.childrenOf(session.sessionId).length;
  if (!count) return null;
  return { text: `⇢ ${count}`, title: `Started ${count} session${count === 1 ? '' : 's'}` };
}

/** The chip of a session row (sidebar, drawer, track card); '' when it has nothing to say. */
export function launchChipHtml(session: PSession, index: LaunchIndex): string {
  const chip = launchChip(session, index);
  return chip ? `<span class="pane-tag pane-tag--launch" title="${escapeAttr(chip.title)}">${escapeHtml(chip.text)}</span>` : '';
}

/**
 * The group of a session in "Launched by", { key, label }: a launcher that
 * nobody launched is in the group of the sessions it launched; the sessions of
 * a launcher that is in another group have one of their own; the others are
 * together, `last`.
 */
export function launchGroupOf(session: PSession, index: LaunchIndex): LaunchGroup {
  const head = index.parentOf(session.sessionId) || (index.childrenOf(session.sessionId).length ? session : null);
  if (!head) return { key: 'none', label: 'Not started by a session', last: true };
  const title = launchTitle(head);
  return { key: head.sessionId, label: index.parentOf(head.sessionId) ? `Started by ${title}` : `${title} and the sessions it started` };
}

export interface SessionLaunches {
  buildLaunchIndex: typeof buildLaunchIndex;
  currentLaunchIndex(): LaunchIndex;
  launchTitle: typeof launchTitle;
  launchChip: typeof launchChip;
  launchChipHtml: typeof launchChipHtml;
  openSquadMessages(session: PSession): Promise<void>;
  launchMenuItems(session: PSession, index: LaunchIndex, openSession: (session: PSession) => unknown): LaunchMenuItem[];
  launchGroupOf: typeof launchGroupOf;
}

export function createSessionLaunches(env: LaunchesEnv): SessionLaunches {
  // Of every session the window knows, made once for what is drawn at once (a
  // sidebar, a drawer, the overview) and again for the next drawing.
  let launchIndexNow: LaunchIndex | null = null;
  function currentLaunchIndex(): LaunchIndex {
    if (!launchIndexNow) {
      launchIndexNow = buildLaunchIndex(env.sessionMap.values());
      Promise.resolve().then(() => { launchIndexNow = null; });
    }
    return launchIndexNow;
  }

  /** The squad's story.md, written now, in a window of its own. */
  async function openSquadMessages(session: PSession): Promise<void> {
    const { file, error } = await window.api.getSquadStory(session.sessionId) as { file?: string; error?: string };
    if (file) env.openFileInWindow(file);
    else alertOnTarget(error);
  }

  /** A session menu's items: open the session that launched it, those it launched, and its squad's messages. */
  function launchMenuItems(session: PSession, index: LaunchIndex, openSession: (session: PSession) => unknown): LaunchMenuItem[] {
    const items: LaunchMenuItem[] = [];
    const parent = index.parentOf(session.sessionId);
    if (parent) items.push({ label: 'Open launching session', hint: launchTitle(parent), onClick: () => openSession(parent) });
    const children = index.childrenOf(session.sessionId);
    if (children.length) {
      items.push({
        label: 'Launched sessions',
        submenu: children.map((child) => ({ label: launchTitle(child), hint: child.squadName || '', onClick: () => openSession(child) })),
      });
    }
    // Only a session of a squad has a name in it.
    if (session.squadName) items.push({ label: 'Squad messages', onClick: () => openSquadMessages(session) });
    return items;
  }

  return { buildLaunchIndex, currentLaunchIndex, launchTitle, launchChip, launchChipHtml, openSquadMessages, launchMenuItems, launchGroupOf };
}
