// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview's side column's own functions (legacy renderSideCards): it draws the cards as one
// React root on the column (drawn again in place, draw.tsx), then lets views/knowledge fill the code graph's
// card, which is theirs to draw.
import { mountIsland } from '../../app/mount';
import { DrawContext } from './draw';
import { SideCards } from './SideCards';
import type { ShellProject } from './shell-state';
import { maybeMore } from './tabs-page';
import { own } from './tabs-calls';

/** The draws of the column, for what starts afresh at each (draw.tsx). */
let draws = 0;

export function renderSideCards(project: ShellProject, side: HTMLElement): void {
  draws += 1;
  mountIsland(side, <DrawContext.Provider value={draws}><SideCards project={project} side={side} /></DrawContext.Provider>, { sync: true });
  // The Code graph card, for projects with the graph on (views/knowledge/links.tsx).
  maybeMore.knRenderSideCard(project, side.querySelector<HTMLElement>('#ws-kn-card')).catch(() => { /* the card is a hint */ });
}

/**
 * The Added Files card's drop zone and Open button. They are the card's own React handlers now
 * (SideCards.tsx), bound as the card is drawn: this draws the column again, the name stays
 * published for the scripts that called it after drawing their own markup.
 */
export function bindAddedFilesCard(project: ShellProject, side: HTMLElement): void {
  if (!side.querySelector('#ws-added-files-drop')) return;
  own.renderSideCards(project, side);
}

/** The Recent Files card's rows and its All files button: likewise bound by the card itself; this draws the column again. */
export function bindRecentFilesCard(project: ShellProject, side: HTMLElement): void {
  if (!side.querySelector('#ws-recent-files')) return;
  own.renderSideCards(project, side);
}
