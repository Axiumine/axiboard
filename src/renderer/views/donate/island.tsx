// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// buildDonateBox(): the donation box the Settings put at the end of their Application tab (they import it).
import { mountIsland } from '../../app/mount';
import { DonateBoxContent } from './DonateBox';

/** The box as its own element (div.donate-box), its React root on itself. */
export function buildDonateBox(): HTMLElement {
  const box = document.createElement('div');
  box.className = 'donate-box';
  mountIsland(box, <DonateBoxContent />, { sync: true });
  return box;
}
