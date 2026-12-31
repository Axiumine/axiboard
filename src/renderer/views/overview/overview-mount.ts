// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Session Overview (overview.ts) makes when it opens, and undoes when it closes.
//
// The page's elements the header, the group headers and a card's header
// and footer are drawn by OverviewParts.tsx (one React root on each element this
// file makes); the body, the cards, the groups' card lists and everything the
// dock, the closed cards, the hand tool and the group buttons add stay
// imperative.
import { unmountIsland } from '../../app/mount';
import { elementOf } from '../../ui/event-target';
import { EMPTY_HEADER, paintOverviewHeader } from './overview-header';
import { headerActions } from './overview-data';
import { OV_REFRESH_MS, outer, own, ovState, panel, vars } from './overview-state';

/** A project's Cards: its header, tabs and the tab's bar stay; the cards take the place of the terminal area's own content (tiles.css, .sessions-cards). */
function takeArea(inProject: boolean): void {
  if (inProject) {
    outer.el('terminalArea').classList.add('sessions-cards');
    outer.el('terminalArea').style.display = '';
    const jsonl = jsonlViewer();
    if (jsonl) jsonl.style.display = 'none';
  } else {
    // Reaches closeSessionOverview('page') through hideViewerPanels: ignored while mounting.
    outer.hideAllViewers();
    outer.el('terminalArea').style.display = 'none';
  }
  outer.el('placeholder').style.display = 'none';
}

/** The conversation viewer, which a page may not have. */
const jsonlViewer = (): HTMLElement | null => outer.el('jsonlViewer');

const div = (className: string): HTMLDivElement => {
  const element = document.createElement('div');
  element.className = className;
  return element;
};

/** The page's elements, in the main area or under the project's header. */
export function buildPage(inProject: boolean): { root: HTMLElement; body: HTMLElement; cardsEl: HTMLElement } {
  takeArea(inProject);
  const root = document.createElement('div');
  root.id = 'session-overview';
  const header = div('ov-header');
  const body = div('ov-body');
  const cardsEl = div('ov-cards');
  body.appendChild(cardsEl);
  root.append(header, body);
  // Every session's page has its filters and its View menu on top; a project's Cards have them in the tab's bar.
  const filters = inProject ? null : div('ov-filterbar');
  if (filters) header.after(filters);
  vars.filters = filters;
  vars.header = header;
  // The header's title, count, chips, pager and New session (OverviewParts.tsx): drawn again by every render.
  paintOverviewHeader(header, EMPTY_HEADER, headerActions);
  root.classList.toggle('ov-in-project', inProject);
  (inProject ? outer.el('terminalArea') : outer.pageElement('main')).appendChild(root);
  ovState.root = root;
  ovState.cardsEl = cardsEl;
  if (filters) panel().showOverviewPanelIn?.(filters);
  return { root, body, cardsEl };
}

/** The page's size sets the cards' size; a card's size sets its terminal's. */
function onResize(records: ResizeObserverEntry[]): void {
  const cards: Element | null = ovState.cardsEl;
  for (const record of records) {
    if (record.target === cards) {
      own.layoutSessionOverview();
      continue;
    }
    const entry = ovState.entryByContainer.get(record.target);
    if (entry && record.contentRect.width > 0 && record.contentRect.height > 0) outer.fitAndScroll(entry);
  }
}

const isCard = (node: Node): boolean => !!elementOf(node)?.classList.contains('ov-card');

/** New terminals get a card; a card whose session closed (destroySession) leaves its place; sizes are followed. */
export function watchPage(cardsEl: HTMLElement): void {
  ovState.terminalsObserver = new MutationObserver((records) => {
    if (own.noteNewTerminals(records)) own.refreshSessionOverview();
  });
  ovState.terminalsObserver.observe(outer.el('terminalsEl'), { childList: true });
  ovState.cardsObserver = new MutationObserver((records) => {
    if (records.some((r) => [...r.removedNodes].some(isCard))) own.scheduleOverviewRefresh();
  });
  ovState.resizeObserver = new ResizeObserver(onResize);
  ovState.resizeObserver.observe(cardsEl);
}

/** Draws the page, on the page that holds the session in focus, which gets the keys. */
function drawFocused(): void {
  own.renderSessionOverview();
  // The page that holds the session in focus.
  const page = ovState.pageOf.get(String(outer.app.activeSessionId));
  if (page !== undefined && page !== ovState.page) {
    ovState.page = page;
    own.renderSessionOverview();
  }
  const focusId = outer.app.activeSessionId;
  if (focusId && own.overviewHolderOf(focusId)?.isConnected) {
    requestAnimationFrame(() => {
      if (own.isSessionOverviewOpen() && outer.app.activeSessionId === focusId) own.selectOverviewCard(focusId);
    });
  }
}

/** The times move on, the keys are listened to, and the page is drawn. */
export function startPage(): void {
  ovState.timer = setInterval(() => own.refreshSessionOverview(), OV_REFRESH_MS);
  vars.stopKeys?.();
  vars.stopKeys = outer.listenOnBothWindows('window', 'keydown', own.onOverviewKeydown, { capture: true });
  drawFocused();
}

/** Nothing watches, listens or waits any more. */
export function stopPage(): void {
  vars.stopKeys?.();
  vars.stopKeys = null;
  clearInterval(ovState.timer ?? undefined);
  ovState.timer = null;
  cancelAnimationFrame(ovState.frame);
  ovState.frame = 0;
  ovState.terminalsObserver?.disconnect();
  ovState.cardsObserver?.disconnect();
  ovState.resizeObserver?.disconnect();
  ovState.terminalsObserver = ovState.cardsObserver = ovState.resizeObserver = null;
}

/** The header's and the groups' React roots go with their elements. */
function unmountRoots(): void {
  if (vars.header) unmountIsland(vars.header, { sync: true });
  vars.header = null;
  if (vars.filters) {
    panel().hideOverviewPanelIn?.(vars.filters);
    unmountIsland(vars.filters, { sync: true });
  }
  vars.filters = null;
  for (const groupEl of ovState.groupEls.values()) {
    const groupHeader = groupEl.querySelector('.ov-group-header');
    if (groupHeader) unmountIsland(groupHeader, { sync: true });
  }
}

/** The page's elements and what it remembered of this opening, once its cards are released. */
export function dropPage(): void {
  ovState.cards.clear();
  unmountRoots();
  ovState.groupEls.clear();
  ovState.entryByContainer.clear();
  ovState.root?.remove();
  ovState.root = ovState.cardsEl = null;
  ovState.maximized = null;
  // Covered for now, the page still waits for what was started or resumed from it.
  if (!ovState.covered) {
    ovState.adopted.clear();
    ovState.bornHere = new WeakSet();
  }
  ovState.newIds.clear();
  ovState.layout = null;
  ovState.results = null;
  outer.el('terminalArea').classList.remove('sessions-cards');
}
