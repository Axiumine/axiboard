// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A live card of the Session Overview (overview.ts): made once, kept up to date, given back, and its menu.
import { createElement } from 'react';
import { present } from '../../../common/present';
import { mountIsland, unmountIsland } from '../../app/mount';
import { terminalRegistry } from '../../terminal/registry';
import { elementOf } from '../../ui/event-target';
import { paintSessionAgent } from '../agent-profiles/session-agent';
import { cliLabel } from '../chat/session-source';
import { OverviewCardFooter, OverviewCardHeader } from './OverviewParts';
import type { OverviewCardHeaderProps } from './OverviewParts';
import { OV_ICONS, currentLaunchIndex, knownSessions, openTerminals, outer, own, ovState, part, sessionTitle, vars } from './overview-state';
import type { OverviewMenuItem, OverviewSession, TerminalEntry } from './overview-types';
import type { OverviewCard, OverviewPrefs } from './session-overview-model';

/** A re-keyed session (Codex, a fork) keeps its entry and card under its new id. */
function rekeyCard(cardEl: HTMLElement, id: string): void {
  if (cardEl.dataset.sessionId === id) return;
  const oldId = String(cardEl.dataset.sessionId);
  if (outer.gridCards().get(oldId) === cardEl) outer.gridCards().delete(oldId);
  cardEl.dataset.sessionId = id;
  const improve = cardEl.querySelector<HTMLElement>('.grid-card-improve-btn');
  if (improve) improve.dataset.sessionId = id;
}

/** The session's terminal moves into its card. */
function adoptTerminal(entry: TerminalEntry, cardEl: HTMLElement, id: string): void {
  const container = entry.element;
  if (container.parentNode === cardEl) return;
  container.classList.remove('visible');
  container.classList.add('ov-mode');
  // Through TerminalRegistry, before the footer; the card's ResizeObserver and this fitAndScroll fit it.
  terminalRegistry.adopt(id, cardEl, { before: cardEl.querySelector('.grid-card-footer'), fit: false });
  ovState.entryByContainer.set(container, entry);
  ovState.resizeObserver?.observe(container);
  outer.fitAndScroll(entry);
}

/** The time a card shows: its sort's, else the session's `modified`. */
const shownTime = (sortTime: number, session: OverviewSession): Date => new Date(sortTime || (session.modified === undefined ? '' : session.modified));

export function ensureOverviewCard(card: OverviewCard<OverviewSession>, prefs: OverviewPrefs): HTMLElement {
  const entry = present(openTerminals().get(card.id), 'terminal of an open card');
  let cardEl = ovState.cards.get(entry);
  if (!cardEl) {
    cardEl = own.buildOverviewCard(entry);
    ovState.cards.set(entry, cardEl);
  }
  rekeyCard(cardEl, card.id);
  // In gridCards, the running dot, Stop, Improve and destroySession keep it up to date.
  outer.gridCards().set(card.id, cardEl);
  adoptTerminal(entry, cardEl, card.id);
  const session = card.session;
  own.fillOverviewCardHeader(cardEl, session, prefs);
  const footer = part(cardEl, '.grid-card-footer');
  present(footer.children[1], 'time span').textContent = outer.formatDate(shownTime(card.sortTime, session));
  return cardEl;
}

/** A card's name and chips: its folder, and its project unless the groups are projects or it reads as the folder. Closed cards too. */
export function fillOverviewCardHeader(cardEl: Element, session: OverviewSession, prefs: { group: { by: string } }): void {
  const name = part(cardEl, '.grid-card-name');
  name.textContent = sessionTitle(session);
  paintSessionAgent(present(name.parentElement, 'the line of the name'), name, session);
  outer.paintCardWindowButton(cardEl, session.sessionId);
  const folder = part(cardEl, '.ov-chip-folder');
  folder.textContent = own.overviewFolderOf(session).label;
  folder.title = session.projectPath || '';
  fillProjectChip(part(cardEl, '.ov-chip-project'), session, { folder: folder.textContent, byProject: prefs.group.by === 'project' });
  fillLaunchChip(part(cardEl, '.ov-chip-launch'), session);
  fillPlace(part(cardEl, '.ov-card-place'), session, folder.textContent);
}

/** The line under the title: the project (the folder on a project's own page, or for a session of none), and the CLI when not Claude. */
function fillPlace(place: HTMLElement, session: OverviewSession, folder: string): void {
  const project = vars.scope ? null : own.overviewProjectOf(session);
  const cli = session.runtime && session.runtime !== 'claude' ? ` · ${cliLabel(session)}` : '';
  place.textContent = `${project?.name || folder}${cli}`;
  place.title = session.projectPath || '';
}

function fillProjectChip(chip: HTMLElement, session: OverviewSession, { folder, byProject }: { folder: string; byProject: boolean }): void {
  const project = own.overviewProjectOf(session);
  chip.textContent = project?.name || '';
  // Not on a project's own page, nor when the groups are projects or it reads as the folder.
  chip.hidden = !project || !!vars.scope || byProject || project.name === folder;
}

/** Who launched it, or how many it launched (session-launches.js). */
function fillLaunchChip(launch: HTMLElement, session: OverviewSession): void {
  const chip = outer.launchChip(session, currentLaunchIndex());
  launch.textContent = chip?.text || '';
  launch.title = chip?.title || '';
  launch.hidden = !chip;
}

/** The React roots of the card's header and footer go with it (the terminal is no child of either); a stand-in may have no children. */
function unmountParts(card: { children?: HTMLCollection }): void {
  for (const child of [...(card.children ?? [])]) {
    if (child.classList.contains('grid-card-header')) paintSessionAgent(child, null, null);
    if (child.classList.contains('grid-card-header') || child.classList.contains('grid-card-footer')) unmountIsland(child, { sync: true });
  }
}

/** Back to #terminals, out of view: no ov-mode, no visible. */
export function releaseOverviewCard(entry: TerminalEntry, card: HTMLElement): void {
  const container = entry.element;
  ovState.resizeObserver?.unobserve(container);
  ovState.entryByContainer.delete(container);
  if (container.parentNode === card) {
    container.classList.remove('ov-mode', 'visible');
    terminalRegistry.giveBack(container, card, { to: outer.el('terminalsEl') });
  }
  const id = String(card.dataset.sessionId);
  if (outer.gridCards().get(id) === card) outer.gridCards().delete(id);
  unmountParts(card);
  card.remove();
  if (ovState.maximized === entry) ovState.maximized = null;
}

/** The session of a card's entry as it is when a button is pressed. */
interface Held {
  idOf: () => string;
  sessionOf: () => OverviewSession;
}

/** What the header's buttons do. */
function headerHandlers({ idOf, sessionOf }: Held): Pick<OverviewCardHeaderProps, 'onCommands' | 'onImprove' | 'onPopOut' | 'onSplit' | 'onMaximize' | 'onStop' | 'onMore'> {
  return {
    onCommands: (button) => {
      if (outer.commandPaletteOpenAt(button)) {
        outer.closeCommandPalette();
        return;
      }
      own.selectOverviewCard(idOf());
      outer.openCommandPalette({ anchor: button });
    },
    onImprove: (button) => {
      own.selectOverviewCard(idOf());
      outer.openPromptImprover({ anchor: button });
    },
    onPopOut: () => {
      outer.popOutSession(idOf());
    },
    onSplit: () => {
      outer.dockInOverview(idOf());
    },
    onMaximize: () => {
      own.toggleOverviewMaximize(idOf());
    },
    onStop: () => {
      void outer.confirmAndStopSession(idOf());
    },
    onMore: (button) => {
      outer.showContextMenu(own.overviewCardMenuItems(sessionOf()), { anchor: button });
    },
  };
}

/** The header's buttons, drawn once into `header`. */
function mountHeader(header: HTMLElement, held: Held): void {
  const session = held.sessionOf();
  // The session's Commands palette (command-catalog-view.js) and the prompt improver.
  const hasCommands = outer.sessionHasCommandCatalog(session);
  const hasImprove = outer.promptImproverMade() && session.type !== 'terminal';
  mountIsland(
    header,
    createElement(OverviewCardHeader, {
      sessionId: held.idOf(),
      icons: { split: OV_ICONS.split, maximize: OV_ICONS.maximize, stop: OV_ICONS.stop, more: outer.PICONS.dots(12) },
      commandsIcon: hasCommands ? outer.ICONS.commands(12) : null,
      improve: hasImprove ? { icon: outer.ICONS.sparkle(12), visible: outer.sessionCanImprove(session) } : null,
      running: outer.app.activePtyIds.has(held.idOf()),
      popOutHidden: false,
      splitHidden: false,
      popOutIcon: outer.ICONS.popOut(12),
      ...headerHandlers(held),
    }),
    { sync: true },
  );
}

const onButton = (e: Event): boolean => !!present(elementOf(e.target), 'press target').closest('button');

function openMenu(e: MouseEvent, sessionOf: () => OverviewSession): void {
  e.preventDefault();
  outer.showContextMenu(own.overviewCardMenuItems(sessionOf()), { x: e.clientX, y: e.clientY });
}

/** What the mouse and the focus do on a card. */
function bindCard(card: HTMLElement, header: HTMLElement, footer: HTMLElement, { idOf, sessionOf }: Held): void {
  // A click on the header or footer focuses the session; keep the terminal's focus over the click's.
  const focusOnPress = (e: MouseEvent): void => {
    if (e.button !== 0 || onButton(e)) return;
    e.preventDefault();
    own.selectOverviewCard(idOf());
  };
  header.addEventListener('mousedown', focusOnPress);
  footer.addEventListener('mousedown', focusOnPress);
  header.addEventListener('dblclick', (e) => {
    if (!onButton(e)) own.openSessionNormally(idOf());
  });
  header.addEventListener('contextmenu', (e) => {
    openMenu(e, sessionOf);
  });
  // Typing into a card's terminal makes it the session in focus.
  card.addEventListener('focusin', (e) => {
    if (elementOf(e.target)?.classList.contains('xterm-helper-textarea') && outer.app.activeSessionId !== idOf()) {
      own.selectOverviewCard(idOf(), { focusTerminal: false });
    }
  });
}

const div = (className: string): HTMLDivElement => {
  const element = document.createElement('div');
  element.className = className;
  return element;
};

/**
 * A card with the grid view's classes and buttons (grid-view.ts wrapInGridCard),
 * so the code that updates those finds it, and the overview's own: Open in new
 * window and Split (shown once their tasks provide them), Maximize and ⋯. The
 * header's and the footer's elements are OverviewParts.tsx's, drawn once.
 */
export function buildOverviewCard(entry: TerminalEntry): HTMLElement {
  const idOf = (): string => entry.session.sessionId;
  const held: Held = { idOf, sessionOf: () => knownSessions().get(idOf()) || entry.session };

  const card = div('grid-card ov-card');
  card.dataset.sessionId = idOf();
  const header = div('grid-card-header ov-card-header');
  const footer = div('grid-card-footer');
  mountHeader(header, held);
  mountIsland(footer, createElement(OverviewCardFooter, { sessionId: idOf }), { sync: true });
  card.append(header, footer);
  bindCard(card, header, footer, held);
  return card;
}

const pageItems = (id: string): OverviewMenuItem[] => [
  {
    label: vars.scope ? 'Show in Split' : 'Open in project',
    icon: OV_ICONS.openInProject,
    onClick: () => {
      own.openSessionNormally(id);
    },
  },
  {
    label: 'Maximize',
    icon: OV_ICONS.maximize,
    onClick: () => {
      own.toggleOverviewMaximize(id);
    },
  },
];

/**
 * The menu of a card (right click on its header, and ⋯), and of a docked
 * session's pane (with Remove from split); during a search a card's ends with
 * "Leave out of this search" (a docked session is no result). The Session
 * tab's splits are not the page's: its own take their place (a card's Split
 * docks it, dock.ts). Open in new window, or Show window and Bring back, are
 * session-window-host.js's.
 */
export function overviewCardMenuItems(session: OverviewSession | null | undefined): OverviewMenuItem[] {
  const id = session?.sessionId;
  if (!session || !id) return [];
  const dockItems: OverviewMenuItem[] = outer.overviewDockMenuItems(session);
  const docked = dockItems.length > 0;
  return [...pageItems(id), ...outer.sessionWindowMenuItems(session), ...dockItems, { sep: true }, ...outer.overviewSplitMenuItems(session), ...outer.sessionMenuItems(session).filter((item: OverviewMenuItem) => !item.splitItem), ...(!docked ? outer.overviewLeaveOutItems([id]) : [])];
}
