// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The groups and their cards put on the Session Overview (overview.ts) by each render, without moving what stays.
import { createElement } from 'react';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { present } from '../../../common/present';
import { mountIsland, unmountIsland } from '../../app/mount';
import { activeElementInPage } from '../sidebar/owner-document';
import { OverviewGroupHeader } from './OverviewParts';
import { isFocusable, outer, own, ovState, part } from './overview-state';
import type { DrawnCard, ShownGroup } from './overview-types';
import type { OverviewPrefs } from './session-overview-model';

type MovableParent = Element & { moveBefore?: (node: Node, ref: Node | null) => void };

/** How the groups are drawn. */
interface Drawing {
  grouped: boolean;
  carousels: boolean;
  prefs: OverviewPrefs;
}

/** The layout's classes on `.ov-cards`. */
function cardsClass({ grouped, carousels, prefs }: Drawing): string {
  const mode = prefs.layout.mode;
  // Layouts that scroll across lay their groups side by side, as Down carousels do.
  const across = carousels ? prefs.group.axis === 'down' : (mode === 'grid-across' || mode === 'columns');
  const fit = prefs.group.fit ? 'ov-fit' : 'ov-scroll';
  return [
    'ov-cards', `ov-layout-${mode}`,
    grouped ? 'ov-grouped' : '',
    carousels ? `ov-carousels ov-axis-${prefs.group.axis} ${fit}` : '',
    across ? 'ov-flow-across' : 'ov-flow-down',
  ].filter(Boolean).join(' ');
}

/** The child at `i` of the children as they are now; none past the last. */
const childAt = (parent: { children: Partial<Record<number, Element>> }, i: number): Element | null => parent.children[i] ?? null;

/** `els` as the children of `parent`, in order; the ones that left go first, so the ones that stay are not moved past them. */
function arrange(parent: Element, els: HTMLElement[]): void {
  const kept = new Set<Element>(els);
  for (const child of [...parent.children]) if (!kept.has(child)) child.remove();
  els.forEach((cardEl, i) => {
    if (childAt(parent, i) !== cardEl) own.placeOverviewNode(parent, cardEl, childAt(parent, i));
  });
}

const drawCard = (card: DrawnCard, prefs: OverviewPrefs): HTMLElement =>
  (card.live ? own.ensureOverviewCard(card, prefs) : outer.drawOverviewClosedCard(card, prefs));

/** The group's element with its cards in it, which are added to `used`. */
function drawGroup({ group, cards, collapsed }: ShownGroup, { grouped, prefs }: Drawing, used: Set<HTMLElement>): HTMLElement {
  const groupEl = own.ensureOverviewGroup(group, { grouped, collapsed });
  const list = part(groupEl, '.ov-group-cards');
  const els = cards.map(card => drawCard(card, prefs));
  // A resumed session's live card takes its closed card's place.
  arrange(list, els);
  for (const cardEl of els) used.add(cardEl);
  ovState.cardsObserver?.observe(list, { childList: true });
  return groupEl;
}

/** A group gone off the page takes its header's React root with it. */
function forgetGoneGroups(): void {
  for (const [key, groupEl] of ovState.groupEls) {
    if (groupEl.isConnected) continue;
    const gone = groupEl.querySelector('.ov-group-header');
    if (gone) unmountIsland(gone, { sync: true });
    ovState.groupEls.delete(key);
  }
}

/** What the page says when it shows no session. */
function emptyText(): string {
  // A search shows closed sessions too.
  const searching = !!outer.getOverviewSearch();
  const applied = own.overviewAppliedPrefs();
  const closedToo = SessionViewModel.includesClosed(applied) || searching;
  if (searching) return 'No session matches the search.';
  if (outer.overviewFiltersActive(applied)) {
    const open = closedToo ? '' : 'open ';
    return `No ${open}session matches the filters.`;
  }
  return closedToo ? 'No sessions.' : 'No open sessions.';
}

/** Cards not drawn now give their terminal back to #terminals. */
function releaseUnused(used: Set<HTMLElement>): void {
  for (const [entry, card] of [...ovState.cards]) {
    if (used.has(card)) continue;
    own.releaseOverviewCard(entry, card);
    ovState.cards.delete(entry);
  }
  outer.pruneOverviewClosedCards(used);
  if (ovState.maximized && !ovState.cards.has(ovState.maximized)) ovState.maximized = null;
}

/** Where moveBefore is missing, a moved card lost the keys: they go back to it, if it is still on the page. */
function giveKeysBack(cardsEl: HTMLElement, focused: Element | null): void {
  if (isFocusable(focused) && cardsEl.contains(focused) && activeElementInPage() !== focused) focused.focus({ preventScroll: true });
}

export function drawOverviewCards(shown: ShownGroup[], drawing: Drawing): void {
  const cardsEl = present(ovState.cardsEl, 'cards area');
  cardsEl.className = cardsClass(drawing);

  // What has the keys: a card's terminal (or a closed card) keeps them through the moves below.
  const focused = activeElementInPage();
  const hadFocus = !!focused && focused !== cardsEl && cardsEl.contains(focused);
  const used = new Set<HTMLElement>();
  // Groups in order. The ones gone off the page go first, as cards do: the
  // groups after them are not moved.
  arrange(cardsEl, shown.map(item => drawGroup(item, drawing, used)));
  forgetGoneGroups();
  if (shown.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ov-empty';
    empty.textContent = emptyText();
    cardsEl.appendChild(empty);
  }
  releaseUnused(used);
  if (hadFocus) giveKeysBack(cardsEl, focused);
  const current = own.overviewCurrentCard();
  for (const card of ovState.cards.values()) card.classList.toggle('focused', card === current);
}

/**
 * Puts `node` before `ref` in `parent`. A node already on the page moves with
 * moveBefore, which keeps the keyboard focus inside it; insertBefore blurs it,
 * and what the user types into a card's terminal would go nowhere.
 */
export function placeOverviewNode(parent: Element, node: Element, ref: Element | null): void {
  const movable = parent as MovableParent;
  if (typeof movable.moveBefore === 'function' && node.isConnected && parent.isConnected) {
    try {
      movable.moveBefore(node, ref);
      return;
    } catch {
      // Not movable that way (another document, say): insertBefore does it.
    }
  }
  parent.insertBefore(node, ref);
}

/** The card around an element; a test's stand-in may be no element. */
const closestCard = (element: Partial<Pick<Element, 'closest'>> | null): HTMLElement | null =>
  element?.closest?.<HTMLElement>('.ov-card') ?? null;

/** The card the keys move from: the one holding the keyboard focus (a closed card can), else the session in focus's. */
export function overviewCurrentCard(): HTMLElement | undefined {
  const held = closestCard(activeElementInPage());
  if (held && ovState.root?.contains(held)) return held;
  return outer.gridCards().get(String(outer.app.activeSessionId));
}

/** A group header's arrow, name and count: OverviewGroupHeader rendered into the header element. */
export function paintOverviewGroupHeader(header: HTMLElement, name: string, count: string): void {
  mountIsland(header, createElement(OverviewGroupHeader, { name, count }), { sync: true });
}

export function toggleOverviewGroup(key: string): void {
  const collapsed = own.ensureOverviewPrefs().group.collapsed;
  own.setOverviewPrefs({ group: { collapsed: collapsed.includes(key) ? collapsed.filter(k => k !== key) : [...collapsed, key] } });
}
