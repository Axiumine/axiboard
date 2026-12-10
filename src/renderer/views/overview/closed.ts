// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Session Overview: the cards of closed sessions ---
// With "Include closed" on, or while a search is on, the Session Overview
// (overview.ts) shows closed sessions too, as light cards with no terminal,
// drawn here. session-overview-model.ts says which ones, in which order and
// which are held back.
//
// A closed card has a grey dot, the session's name, its folder, project and
// CLI chips, its last message, how many messages it has and when it was last
// active, and two buttons: Resume, which opens the session inside the page,
// where its card turns live in the same place, and ⋯, the session's menu. A card
// standing for several closed sessions of one conversation (one slug) lists the
// earlier ones under "+n earlier", each of which resumes that session. A group
// whose closed cards were cut down to the limits ends with a "+ N older" card,
// which shows them all (overviewExpanded, kept until the app quits, never saved).
//
// Closed cards are never in gridCards: the code that keeps the live cards up to
// date (running dot, Stop, destroySession) never finds them. The keys reach them
// (Cmd/Ctrl+Arrows, Cmd/Ctrl+Shift+[ ]): one takes the keyboard focus, and Enter
// resumes it.
//
// The last message comes from window.api.getSessionPreviews, asked only for the
// cards in view (an IntersectionObserver), a batch at a time, and kept until the
// session's `modified` changes. An empty text means the index has not read the
// session yet: the card shows no preview and asks again a while later. A call
// that fails is logged and counts the same, so it is retried at that pace too.
//
// This was the classic script session-overview-closed.js (R18b).
// Its names are page globals only in the tests' worlds (testing/page-names/views/overview/closed.ts);
// it registered nothing at load.
// overview.ts calls drawOverviewClosedCard and pruneOverviewClosedCards while it
// draws, overviewClosedCardOf and focusOverviewClosedCard for the keys,
// unmountOverviewClosedCards when the page closes, and reads overviewExpanded,
// all through typeof guards.
//
// The cards are React (ClosedParts.tsx): the card's own `div.ov-card.closed` and
// a group's `button.ov-older-card` are the elements this file makes, one React
// root on each (mountIsland, sync: callers read the DOM right after a draw), so
// a closed card's children stay its header and its preview, and the "+ N older"
// card stays the button the list holds. What the elements themselves listen to
// (a card's focusin, Enter and right click, the "+ N older" click) is attached to
// them here, as overview.ts does on its cards and group headers: a React root's
// container has no props. Every button inside is JSX. What the page writes into a
// card (fillOverviewCardHeader: name, folder, project and launch chips) is drawn
// empty by React and never one of its props; what this file owns (the CLI chip,
// the preview, the count, the time, "+n earlier", Resume off) is, and the card is
// rendered again, at once, when one changes (a preview that arrives, Resume
// under way). The view of each card is kept in ovClosedViews.
//
// What it used as page globals it imports (R23d, R23g): the overview's state and
// functions, the model, the shell's, the context menu, the icons and the project
// helpers' sessionTitle. openSession runs its chain (the session window and the
// sidebar's reveal replace it, see openSessionNow). The calls between this
// module's own functions go through `own` at call time, so one that a test
// replaced is the one that runs.
// Nothing here runs before the page opens.
import { openSession } from '../../app/shell/open-session';
import { createElement } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { sessionEventTime } from '../../app/shell/activity';
import { sessionMap } from '../../app/shell/state';
import { showContextMenu } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { formatDate } from '../../ui/utils';
import { projectHelpers } from '../projects/helpers-island';
import { sessionMenuItems } from '../projects/menus-items';
import { fillOverviewCardHeader, isSessionOverviewOpen, overviewAdopt, ovState, refreshSessionOverview } from './overview';
import { overviewLeaveOutItems } from './panel';
import { overviewCliOf } from './session-overview-model';
import { ClosedCard, OlderCard } from './ClosedParts';
import type { ClosedCardProps } from './ClosedParts';

// ---- Types ----

/** A closed session as the card knows it (the fields it reads). */
interface ClosedSession {
  sessionId: string;
  modified?: string;
  archived?: boolean;
  messageCount?: number;
  [key: string]: unknown;
}

/** A closed card of the model: the card of a session, or of the earlier ones of its slug too. */
interface ClosedModelCard {
  id: string;
  kind?: undefined;
  session: ClosedSession;
  sortTime?: number;
  earlier?: number;
  earlierIds?: string[];
}

/** A group's "+ N older" card. */
interface OlderModelCard {
  kind: 'older';
  groupKey: string;
  count: number;
}

type DrawnModelCard = ClosedModelCard | OlderModelCard;

interface ClosedPrefs {
  group: { by: string };
}

interface MenuItem {
  label?: string;
  hint?: string;
  icon?: string;
  sep?: boolean;
  splitItem?: boolean;
  onClick?: () => unknown;
  [key: string]: unknown;
}

/** A card while drawn: its element and the model's card. */
interface DrawnClosed {
  el: HTMLElement;
  card: ClosedModelCard;
}

/** What getSessionPreviews said for a session: the text, for which `modified`, and when. */
interface KeptPreview {
  modified: string | undefined;
  text: string;
  at: number;
}
type Previews = Map<string, KeptPreview>;

interface ClosedState {
  cards: Map<string, DrawnClosed>;
  olderCards: Map<string, HTMLButtonElement>;
  previews: Previews;
  asking: Set<string>;
  queue: Map<string, string | undefined>;
  inView: Set<string>;
  resuming: Set<string>;
  observer: IntersectionObserver | null;
  timer: ReturnType<typeof setTimeout> | 0;
}

/** The session's title (the project helpers' sessionTitle, read when called). */
const sessionTitle = (session: ClosedSession): string => (projectHelpers().sessionTitle as (session: ClosedSession) => string)(session);
/** openSession runs its chain (open-session.ts's hook, with the sidebar's reveal at its base). */
const openSessionNow = (session: ClosedSession): unknown => openSession(session as unknown as Parameters<typeof openSession>[0]);

// ---- Constants and state ----

export const OVC_PREVIEW_BATCH = 40; // ids per getSessionPreviews call
export const OVC_PREVIEW_DELAY_MS = 60; // cards coming into view together go in one batch
export const OVC_EMPTY_RETRY_MS = 60000; // a session the index has not read yet is asked again after this

// The groups showing every closed card ("+ N older"), by key. Not saved.
export const overviewExpanded = new Set<string>();

export const ovClosed: ClosedState = {
  cards: new Map(), // session id -> { el, card }: its closed card while drawn, and the model's card
  olderCards: new Map(), // group key -> its "+ N older" card while drawn
  previews: new Map(), // session id -> { modified, text, at }: what getSessionPreviews said
  asking: new Set(), // ids asked for and not answered yet
  queue: new Map(), // id -> modified: cards in view waiting for the next batch
  inView: new Set(), // ids of the closed cards on screen (the observer says)
  resuming: new Set(), // ids whose Resume is under way
  observer: null, // IntersectionObserver over the closed cards, while the page is open
  timer: 0,
};

/** What a drawn closed card shows now: the props of its React root (the card's element -> its view). */
const ovClosedViews = new WeakMap<HTMLElement, ClosedCardProps>();

// ---- Labels ----

export function overviewOlderLabel(count: number): string {
  return `+ ${count} older`;
}

export function overviewEarlierLabel(count: number | undefined): string {
  return `+${count} earlier`;
}

export function overviewMessagesLabel(count: number): string {
  return `${count} message${count === 1 ? '' : 's'}`;
}

// ---- Previews ----

/** The last message to show on a session's card, or null: none known, none yet, or kept from before its `modified` changed. */
export function closedPreviewText(previews: Previews, session: ClosedSession): string | null {
  const kept = previews.get(session.sessionId);
  return kept && kept.modified === session.modified && kept.text ? kept.text : null;
}

/** Whether to ask for a session's preview: none kept for its `modified`, or "none yet" said long enough ago. */
export function closedPreviewWanted(previews: Previews, session: ClosedSession, now: number): boolean {
  const kept = previews.get(session.sessionId);
  if (!kept || kept.modified !== session.modified) return true;
  return !kept.text && now - kept.at >= OVC_EMPTY_RETRY_MS;
}

/**
 * Keep what getSessionPreviews said for the sessions asked (`asked`: { id,
 * modified }). No text, or an empty one, is "no preview yet" (the index has
 * not read the session): kept as that, with the time, so it is asked again later.
 */
export function keepClosedPreviews(
  previews: Previews,
  asked: { id: string; modified: string | undefined }[],
  answer: Record<string, unknown> | null | undefined,
  now: number,
): void {
  for (const { id, modified } of asked) {
    const raw = answer ? answer[id] : undefined;
    const text = answer && typeof raw === 'string' ? raw : '';
    previews.set(id, { modified, text, at: now });
  }
}

/** Ask for a closed card's preview with the next batch, unless one is kept or already asked for. */
export function wantClosedPreview(session: ClosedSession): void {
  const id = session.sessionId;
  if (ovClosed.asking.has(id) || !own.closedPreviewWanted(ovClosed.previews, session, Date.now())) return;
  ovClosed.queue.set(id, session.modified);
  if (!ovClosed.timer) ovClosed.timer = setTimeout(own.flushClosedPreviews, OVC_PREVIEW_DELAY_MS);
}

/** Ask getSessionPreviews for the queued sessions, OVC_PREVIEW_BATCH at a time, and fill their cards as each batch comes back. */
export async function flushClosedPreviews(): Promise<void> {
  ovClosed.timer = 0;
  const asked = [...ovClosed.queue].map(([id, modified]) => ({ id, modified }));
  ovClosed.queue.clear();
  const api = typeof window !== 'undefined' ? window.api : null;
  if (asked.length === 0 || typeof api?.getSessionPreviews !== 'function') return;
  for (const { id } of asked) ovClosed.asking.add(id);
  for (let i = 0; i < asked.length; i += OVC_PREVIEW_BATCH) {
    const batch = asked.slice(i, i + OVC_PREVIEW_BATCH);
    let answer: Record<string, unknown> | null = null;
    try {
      answer = (await api.getSessionPreviews(batch.map(item => item.id))) as Record<string, unknown> | null;
    } catch (err) {
      // Kept as "none yet": asked again after OVC_EMPTY_RETRY_MS, when the card is in view.
      console.warn('[overview] Could not read session previews:', err);
    }
    own.keepClosedPreviews(ovClosed.previews, batch, answer, Date.now());
    for (const { id } of batch) {
      ovClosed.asking.delete(id);
      const drawn = ovClosed.cards.get(id);
      if (drawn) own.fillClosedPreview(drawn.el, drawn.card.session);
    }
  }
}

/** The card shows the session's kept preview, or none: its view changes and it is rendered again. */
export function fillClosedPreview(el: HTMLElement, session: ClosedSession): void {
  const view = ovClosedViews.get(el);
  if (!view) return;
  view.preview = own.closedPreviewText(ovClosed.previews, session) || '';
  paintClosedCard(el);
}

export function onClosedCardsSeen(entries: IntersectionObserverEntry[]): void {
  for (const entry of entries) {
    const id = (entry.target as HTMLElement).dataset.sessionId as string;
    if (!entry.isIntersecting) { ovClosed.inView.delete(id); continue; }
    ovClosed.inView.add(id);
    const drawn = ovClosed.cards.get(id);
    if (drawn) own.wantClosedPreview(drawn.card.session);
  }
}

// ---- Drawing ----

/** Render the card's view into its element. */
function paintClosedCard(el: HTMLElement): void {
  const view = ovClosedViews.get(el);
  if (view) mountIsland(el, createElement(ClosedCard, view), { sync: true });
}

/** The element of a closed card, or of a group's "+ N older" card (`kind: 'older'`), up to date. */
export function drawOverviewClosedCard(card: DrawnModelCard, prefs: ClosedPrefs): HTMLElement {
  if (card.kind === 'older') return own.drawOverviewOlderCard(card);
  let drawn = ovClosed.cards.get(card.id);
  if (!drawn) {
    drawn = { el: own.buildOverviewClosedCard(card.id), card };
    ovClosed.cards.set(card.id, drawn);
    if (typeof IntersectionObserver === 'function') {
      ovClosed.observer ||= new IntersectionObserver(own.onClosedCardsSeen);
      ovClosed.observer.observe(drawn.el);
    }
  }
  drawn.card = card;
  const { el } = drawn;
  const session = card.session;
  el.classList.toggle('archived', !!session.archived);
  const view = ovClosedViews.get(el) as ClosedCardProps;
  view.cli = (SessionViewModel.CLI_LABELS as Record<string, string | undefined>)[overviewCliOf(session)] || '';
  view.cliHidden = prefs.group.by === 'cli';
  view.preview = own.closedPreviewText(ovClosed.previews, session) || '';
  view.count = (session.messageCount as number) > 0 ? own.overviewMessagesLabel(session.messageCount as number) : '';
  view.time = formatDate(new Date(card.sortTime || Date.parse(session.modified as string)));
  view.earlierHidden = !((card.earlier as number) > 0);
  view.earlier = own.overviewEarlierLabel(card.earlier);
  view.resumeDisabled = ovClosed.resuming.has(card.id);
  paintClosedCard(el);
  // The page writes the card's name and chips into the header React drew.
  fillOverviewCardHeader(el, session as never, prefs as never);
  // In view already (a render after its `modified` changed): ask again.
  if (ovClosed.inView.has(card.id)) own.wantClosedPreview(session);
  return el;
}

export function buildOverviewClosedCard(id: string): HTMLElement {
  const latest = (): ClosedModelCard | undefined => ovClosed.cards.get(id)?.card;
  const sessionOf = (): ClosedSession | undefined => sessionMap().get(id) || latest()?.session;

  const el = document.createElement('div');
  el.className = 'grid-card ov-card closed';
  el.dataset.sessionId = id;
  el.tabIndex = -1;

  // The buttons are JSX (ClosedParts.tsx); a menu hangs from the button that opened it.
  ovClosedViews.set(el, {
    cli: '',
    cliHidden: false,
    preview: '',
    count: '',
    time: '',
    earlier: '',
    earlierHidden: true,
    resumeDisabled: false,
    playIcon: PICONS.play(10),
    moreIcon: PICONS.dots(12),
    onResume: () => own.resumeOverviewSession(id),
    onMore: anchor => showContextMenu(own.overviewClosedMenuItems(sessionOf()), { anchor }),
    onEarlier: anchor => showContextMenu(own.overviewEarlierMenuItems(latest()), { anchor }),
  });
  paintClosedCard(el);

  // The card takes the keys when clicked; a live card's stops looking focused.
  el.addEventListener('focusin', () => {
    for (const card of ovState.cards.values()) card.classList.remove('focused');
  });
  el.addEventListener('keydown', e => {
    if (e.key !== 'Enter' || e.target !== el) return;
    e.preventDefault();
    own.resumeOverviewSession(id);
  });
  el.addEventListener('contextmenu', e => {
    e.preventDefault();
    showContextMenu(own.overviewClosedMenuItems(sessionOf()), { x: e.clientX, y: e.clientY });
  });
  return el;
}

export function drawOverviewOlderCard(card: OlderModelCard): HTMLButtonElement {
  let el = ovClosed.olderCards.get(card.groupKey);
  if (!el) {
    el = document.createElement('button');
    el.type = 'button';
    el.className = 'ov-older-card';
    el.title = 'Show the older closed sessions of this group';
    el.addEventListener('click', () => own.expandOverviewGroup(card.groupKey));
    ovClosed.olderCards.set(card.groupKey, el);
  }
  mountIsland(el, createElement(OlderCard, { label: own.overviewOlderLabel(card.count) }), { sync: true });
  return el;
}

/** "+ N older": the group shows all its closed cards from now on. */
export function expandOverviewGroup(key: string): void {
  overviewExpanded.add(key);
  refreshSessionOverview();
}

/** After a render: the cards it did not draw (`used` holds the ones it did) go, and stop being watched. */
export function pruneOverviewClosedCards(used: Set<HTMLElement>): void {
  for (const [id, drawn] of [...ovClosed.cards]) {
    if (used.has(drawn.el)) continue;
    ovClosed.observer?.unobserve(drawn.el);
    ovClosed.inView.delete(id);
    unmountIsland(drawn.el, { sync: true });
    drawn.el.remove();
    ovClosed.cards.delete(id);
  }
  for (const [key, el] of [...ovClosed.olderCards]) {
    if (used.has(el)) continue;
    unmountIsland(el, { sync: true });
    el.remove();
    ovClosed.olderCards.delete(key);
  }
}

/** The page closed: nothing is watched or waited for. The previews stay. */
export function unmountOverviewClosedCards(): void {
  ovClosed.observer?.disconnect();
  ovClosed.observer = null;
  clearTimeout(ovClosed.timer || undefined);
  ovClosed.timer = 0;
  ovClosed.queue.clear();
  ovClosed.inView.clear();
  // The React roots go with the cards (the page's root takes the elements away).
  for (const { el } of ovClosed.cards.values()) unmountIsland(el, { sync: true });
  for (const el of ovClosed.olderCards.values()) unmountIsland(el, { sync: true });
  ovClosed.cards.clear();
  ovClosed.olderCards.clear();
}

// ---- Keys ----

/** A closed session's card on the page, or null. */
export function overviewClosedCardOf(id: string): HTMLElement | null {
  const el = ovClosed.cards.get(id)?.el;
  return el && ovState.root?.contains(el) ? el : null;
}

/** Give a closed card the keyboard focus. */
export function focusOverviewClosedCard(id: string): boolean {
  const el = own.overviewClosedCardOf(id);
  if (!el) return false;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  return true;
}

// ---- Resume and menus ----

/** Resume is on or off on a card: its view changes and it is rendered again. */
function paintResume(id: string): void {
  const el = ovClosed.cards.get(id)?.el;
  const view = el && ovClosedViews.get(el);
  if (!el || !view) return;
  view.resumeDisabled = ovClosed.resuming.has(id);
  paintClosedCard(el);
}

/**
 * Open a closed session inside the page: adopted, its showSession focuses its
 * card here instead of leaving, and its live card takes the closed card's place.
 */
export function resumeOverviewSession(id: string): void {
  const session = sessionMap().get(id) || ovClosed.cards.get(id)?.card.session;
  if (!session || !isSessionOverviewOpen() || ovClosed.resuming.has(id)) return;
  ovClosed.resuming.add(id);
  paintResume(id);
  overviewAdopt(id);
  Promise.resolve()
    .then(() => openSessionNow(session))
    .catch(err => console.warn(`[overview] Could not resume the session ${id}:`, err))
    .finally(() => {
      // Shown by now if it opened; not opened (an archived one left archived), it must not stay adopted.
      ovState.adopted.delete(id);
      ovClosed.resuming.delete(id);
      paintResume(id);
    });
}

/**
 * The menu of a closed card (⋯ and right click): Resume, then the session's
 * own but its splits, and during a search "Leave out of this search", which
 * leaves out the earlier sessions the card stands for too.
 */
export function overviewClosedMenuItems(session: ClosedSession | undefined): MenuItem[] {
  const id = session?.sessionId;
  if (!id) return [];
  const earlierIds = ovClosed.cards.get(id)?.card.earlierIds || [];
  return [
    { label: 'Resume', icon: PICONS.play(13), onClick: () => own.resumeOverviewSession(id) },
    { sep: true },
    // A closed card cannot be docked beside the cards (dock.ts).
    ...(sessionMenuItems(session as never) as unknown as MenuItem[]).filter(item => !item.splitItem),
    ...(overviewLeaveOutItems([id, ...earlierIds]) as unknown as MenuItem[]),
  ];
}

/** "+n earlier": the other closed sessions of the card's slug, newest first, each resumed here. */
export function overviewEarlierMenuItems(card: ClosedModelCard | undefined): MenuItem[] {
  return (card?.earlierIds || [])
    .map(id => sessionMap().get(id))
    .filter((session): session is ClosedSession => !!session)
    .map(session => ({
      label: sessionTitle(session),
      hint: formatDate(new Date(sessionEventTime(session))),
      icon: PICONS.play(13),
      onClick: () => own.resumeOverviewSession(session.sessionId),
    }));
}

// ---- The page globals of the tests' worlds (testing/page-names) ----

/** Every function the classic script declared, as the page global it was. */
const functions = {
  overviewOlderLabel, overviewEarlierLabel, overviewMessagesLabel, closedPreviewText, closedPreviewWanted,
  keepClosedPreviews, wantClosedPreview, flushClosedPreviews, fillClosedPreview, onClosedCardsSeen,
  drawOverviewClosedCard, buildOverviewClosedCard, drawOverviewOlderCard, expandOverviewGroup,
  pruneOverviewClosedCards, unmountOverviewClosedCards, overviewClosedCardOf, focusOverviewClosedCard,
  resumeOverviewSession, overviewClosedMenuItems, overviewEarlierMenuItems,
};

type ClosedPage = typeof functions;

/** The functions the calls between them go through: a test's world replaces one by assigning its name (testing/page-names). */
const own: ClosedPage = { ...functions };

/** The constants and the state the classic script declared. */
const constants = {
  OVC_PREVIEW_BATCH, OVC_PREVIEW_DELAY_MS, OVC_EMPTY_RETRY_MS, overviewExpanded, ovClosed,
};

/** What the tests' page names publish (testing/page-names/views/overview): the functions, the table the calls between them go through, and the constants. */
export const overviewClosedPage = { functions, calls: own, constants };
