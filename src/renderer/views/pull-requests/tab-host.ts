// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the modules split out of tab.tsx take from it, and from the modules that
// import it back (the detail, the page's globals): tab.tsx gives it when it
// loads, so those modules import neither and no import cycle grows.
import { present } from '../../../common/present';
import type { prChangeBaseDialog, prFindPr, prTypingIn, prdState } from './detail';
import type { pageDeps } from './page-deps';
import type { listDeps, prActiveBody, prPaint, prRowMenuItems, prSetNotice } from './tab';
import type { PrTabCtl } from './tab-ctl';
import type { Pr, PrTabState, Project } from './tab-model';
import type { prPaintList, prRepaint, prRepaintDetail, prRepaintItem, prToggle } from './tab-paint';

export type TabHost = {
  /** The page's seams (page-deps.ts). */
  readonly page: typeof pageDeps;
  activeBody: typeof prActiveBody;
  /** The controller of the tab drawn into `body`, if there is one. */
  controller: (body: HTMLElement | null | undefined) => PrTabCtl | null;
  /** The controller of a project's tab, if it was drawn. */
  projectController: (projectId: string) => PrTabCtl | undefined;
  changeBase: typeof prChangeBaseDialog;
  detailState: typeof prdState;
  findPr: typeof prFindPr;
  typingIn: typeof prTypingIn;
  /** Paint the open row `item` of a pull request again. */
  redraw: (at: { project: Project; state: PrTabState; repoPath: string }, item: HTMLElement, pr: Pr) => void;
  listDeps: typeof listDeps;
  rowMenuItems: typeof prRowMenuItems;
  setNotice: typeof prSetNotice;
  paint: typeof prPaint;
  paintList: typeof prPaintList;
  repaint: typeof prRepaint;
  repaintDetail: typeof prRepaintDetail;
  repaintItem: typeof prRepaintItem;
  toggle: typeof prToggle;
};

let bound: TabHost | null = null;

export function bindTabHost(value: TabHost): void {
  bound = value;
}

export const host = (): TabHost => present(bound, 'the Pull Requests tab');
