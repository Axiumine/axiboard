// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The ⋯ menu of a session row of the Sessions tab: its own items, then who launched it and whom it
// launched (session-launches). Looked up when the button is pressed, from the page's state.
import type { SidebarSession } from '../types';
import { env } from './env';
import type { MenuItem } from './env';
import { isSessionRunning } from './model';
import { laterMenuItems } from '../later-menu';
import { pullRequestMenuItems } from '../pull-request-menu';

/** What the menu asks of the row it is for. */
export interface MoreMenuTarget {
  /** The ⋯ button: the menu opens beside it, and Move to project anchors there. */
  anchor: Element;
  /** Turn the row's summary into the rename input. */
  rename(): void;
}

export function sessionMoreMenuItems(session: SidebarSession, { anchor, rename }: MoreMenuTarget): MenuItem[] {
  const menuItems: MenuItem[] = [
    { label: 'Rename session', onClick: () => rename() },
    { label: 'Copy session ID', onClick: () => window.api.writeClipboard(session.sessionId) },
  ];
  if (session.type !== 'terminal') {
    menuItems.push(
      { label: 'View messages', onClick: () => env.showJsonlViewer(session) },
      { label: 'Continue in…', onClick: () => env.showContinueDialog(session) },
      { label: 'Move to project…', onClick: () => env.showMovePopover(session, anchor) },
    );
    if (!isSessionRunning(session.sessionId)) {
      menuItems.unshift({ label: 'Resume with config…', onClick: () => env.showResumeSessionDialog(session) });
    }
  }
  menuItems.push(...pullRequestMenuItems(session), ...laterMenuItems(session, isSessionRunning(session.sessionId)));
  if (env.isDismissibleSession?.(session.sessionId)) {
    menuItems.push({ label: 'Dismiss session', onClick: () => env.dismissSession(session.sessionId) });
  }
  // Who launched it, and whom it launched (session-launches.js).
  menuItems.push(...env.launchMenuItems(session, env.currentLaunchIndex(), env.selectSession));
  return menuItems;
}
