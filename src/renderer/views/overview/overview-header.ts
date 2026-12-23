// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's header (OverviewParts.tsx OverviewHeaderBar) drawn into the page (overview.ts), and what its button
// for all the sessions on screen does.
import { createElement } from 'react';
import { mountIsland } from '../../app/mount';
import { confirmOnTarget } from '../../ui/overlay-target';
import { popOutSession } from '../session-window/host';
import { OverviewHeaderBar } from './OverviewParts';
import type { OverviewHeaderProps } from './OverviewParts';

export type OverviewHeaderActions = Pick<OverviewHeaderProps, 'onPrev' | 'onNext' | 'onNew' | 'onPopOut'>;
type HeaderState = Omit<OverviewHeaderProps, keyof OverviewHeaderActions>;

/** The page's header as the classic script's markup made it, before the first render. */
export const EMPTY_HEADER: HeaderState = {
  count: '', chips: [], pagerHidden: true, pageLabel: '', prevDisabled: false, nextDisabled: false, newHidden: true, popOutHidden: true, titleHidden: false,
};

/** Draws OverviewHeaderBar into `header` (before its callers read the DOM: synchronously). */
export function paintOverviewHeader(header: HTMLElement, state: HeaderState, actions: OverviewHeaderActions): void {
  mountIsland(header, createElement(OverviewHeaderBar, { ...state, ...actions }), { sync: true });
}

/** More windows than this at once are asked about first. */
const ASK_OVER = 6;

/** Each of these sessions in a window of its own; one that has its window already comes forward. */
export function popOutAll(ids: string[]): void {
  if (ids.length > ASK_OVER && !confirmOnTarget(`Open ${ids.length} sessions, each in a window of its own?`)) return;
  for (const id of ids) popOutSession(id);
}
