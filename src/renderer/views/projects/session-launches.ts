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
import { originWords } from '../../../../shared/src/session-origin';
import { linkOf } from '../../state/handoffs';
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
export function buildLaunchIndex(sessions: Iterable<PSession | null | undefined, unknown, unknown>): LaunchIndex {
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
    const kin = children.get(parent.sessionId) ?? [];
    kin.push(session);
    children.set(parent.sessionId, kin);
  }
  return { parentOf, childrenOf: (id) => children.get(id) || [] };
}

/** A session's title as its row shows it, cut to fit a chip. */
export function launchTitle(session: PSession): string {
  const title = cleanDisplayName(session.name || session.aiTitle || session.summary || session.firstPrompt) || 'New session';
  return cutTitle(title);
}

const cutTitle = (title: string): string => (title.length > LAUNCH_TITLE_MAX ? title.slice(0, LAUNCH_TITLE_MAX - 1) + '…' : title);

/** The chip of a session with its starter's name in it, and its own name in the squad. */
const startedChip = (starter: string, session: PSession): string => `↳ ${starter}` + (session.squadName ? ` · ${session.squadName}` : '');

/** How many sessions this one started; null for none. */
function startedCount(session: PSession, index: LaunchIndex): LaunchChip | null {
  const count = index.childrenOf(session.sessionId).length;
  return count ? { text: `⇢ ${count}`, title: `Started ${count} session${count === 1 ? '' : 's'}` } : null;
}

/**
 * What a session's chip says, { text, title }: who launched it (a session, or an
 * app outside Axiboard) and its name in the squad; else the session it continues; else how many it launched; else where
 * the user started it from, when not in the window; null otherwise.
 */
export function launchChip(session: PSession, index: LaunchIndex): LaunchChip | null {
  const parent = index.parentOf(session.sessionId);
  if (parent) {
    const title = launchTitle(parent);
    return { text: startedChip(title, session), title: `Launched by ${title}` };
  }
  if (session.launchedFrom) return { text: startedChip(cutTitle(session.launchedFrom), session), title: `Started from ${session.launchedFrom}, an app outside Axiboard` };
  const previous = linkOf(session.sessionId);
  if (previous) return { text: 'Continued', title: `Continued from ${previous.title}` };
  const started = startedCount(session, index);
  if (started) return started;
  const origin = originWords(session.origin);
  return origin && { text: `↳ ${origin.name}`, title: `Started ${origin.how}` };
}

const chipHtml = ({ text, title }: LaunchChip, kind: string): string => `<span class="pane-tag pane-tag--launch${kind}" title="${escapeAttr(title)}">${escapeHtml(text)}</span>`;

/** The chips of a session row (sidebar, drawer, track card): who started it, then how many it started; '' when there is nothing to say. */
export function launchChipHtml(session: PSession, index: LaunchIndex): string {
  const chip = launchChip(session, index);
  if (!chip) return '';
  const started = startedCount(session, index);
  if (!started) return chipHtml(chip, ' pane-tag--from');
  return (chip.text === started.text ? '' : chipHtml(chip, ' pane-tag--from')) + chipHtml(started, '');
}

/** The group of the sessions the user started from the phone, or by voice. */
function originGroup(origin: PSession['origin']): LaunchGroup | null {
  const words = originWords(origin);
  return words && { key: `user:${words.name}`, label: `Started ${words.how}` };
}

/**
 * The group of a session in "Launched by", { key, label }: a launcher that
 * nobody launched is in the group of the sessions it launched; the sessions of
 * a launcher that is in another group have one of their own, and so have those
 * of an app outside Axiboard, and those the user started from the phone or by voice; the others are together, `last`.
 */
export function launchGroupOf(session: PSession, index: LaunchIndex): LaunchGroup {
  if (session.launchedFrom) return { key: String(session.launchedBy), label: `Started from ${session.launchedFrom}` };
  const head = index.parentOf(session.sessionId) || (index.childrenOf(session.sessionId).length ? session : null);
  if (!head) return originGroup(session.origin) ?? { key: 'none', label: 'Not started by a session', last: true };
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
  launchMenuItems: (session: PSession, index: LaunchIndex, openSession: (session: PSession) => unknown) => LaunchMenuItem[];
  launchGroupOf: typeof launchGroupOf;
}

export function createSessionLaunches(env: LaunchesEnv): SessionLaunches {
  // Of every session the window knows, made once for what is drawn at once (a
  // sidebar, a drawer, the overview) and again for the next drawing.
  let launchIndexNow: LaunchIndex | null = null;
  function currentLaunchIndex(): LaunchIndex {
    if (!launchIndexNow) {
      launchIndexNow = buildLaunchIndex(env.sessionMap.values());
      void Promise.resolve().then(() => {
        launchIndexNow = null;
      });
    }
    return launchIndexNow;
  }

  /** The squad's story.md, written now, in a window of its own. */
  async function openSquadMessages(session: PSession): Promise<void> {
    const { file, error } = await window.api.getSquadStory(session.sessionId);
    if (file) env.openFileInWindow(file);
    else alertOnTarget(error);
  }

  /** The session this one continues, the latest link that is still listed. */
  const previousOf = (id: string): PSession | undefined =>
    (linkOf(id)?.from ?? [])
      .map((from) => env.sessionMap.get(from))
      .filter((found) => !!found)
      .at(-1);

  /** A session menu's items: open the one it continues, the session that launched it, those it launched, and its squad's messages. */
  function launchMenuItems(session: PSession, index: LaunchIndex, openSession: (session: PSession) => unknown): LaunchMenuItem[] {
    const items: LaunchMenuItem[] = [];
    const previous = previousOf(session.sessionId);
    if (previous) items.push({ label: 'Open previous session', hint: launchTitle(previous), onClick: () => openSession(previous) });
    const parent = index.parentOf(session.sessionId);
    if (parent) items.push({ label: 'Open launching session', hint: launchTitle(parent), onClick: () => openSession(parent) });
    const children = index.childrenOf(session.sessionId);
    if (children.length) {
      items.push({
        label: 'Launched sessions',
        submenu: children.map((child) => ({ label: launchTitle(child), hint: child.squadName || '', onClick: () => openSession(child) })),
      });
    }
    // Only a session of a squad has a name in it. Those of an app outside Axiboard have no messages.
    if (session.squadName && !session.launchedFrom) items.push({ label: 'Squad messages', onClick: () => openSquadMessages(session) });
    return items;
  }

  return { buildLaunchIndex, currentLaunchIndex, launchTitle, launchChip, launchChipHtml, openSquadMessages, launchMenuItems, launchGroupOf };
}
