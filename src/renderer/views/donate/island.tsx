// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The donation box's island in index.html: the box under the projects list in
// #donate-bar, and buildDonateBox(), the box without its X that the Settings
// put at their end (they import it). Mounted when the page has loaded, as donate-box.js ran at
// the end of the body (after project-window.js and session-window.js set
// PROJECT_WINDOW and SESSION_WINDOW).
import * as React from 'react';
import { mountIsland } from '../../app/mount';
import { byIdInPage } from '../sidebar/owner-document';
import { DonateBar, DonateBoxContent } from './DonateBox';

/** The box as its own element (div.donate-box), its React root on itself. */
export function buildDonateBox({ closable = false }: { closable?: boolean } = {}): HTMLElement {
  const box = document.createElement('div');
  box.className = 'donate-box';
  mountIsland(box, <DonateBoxContent closable={closable} />, { sync: true });
  return box;
}

export function installDonateIsland(): void {
  const mount = () => {
    const bar = byIdInPage('donate-bar');
    if (bar) mountIsland(bar, <DonateBar bar={bar} />, { sync: true });
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mount, { once: true });
  else mount();
}
