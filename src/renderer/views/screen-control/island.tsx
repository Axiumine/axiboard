// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of screen-control.html (src/main/screen-control/frame-window.ts).
import { mountIsland } from '../../app/mount';
import { ControlFrame } from './ControlFrame';

export function installControlFrame(): void {
  const root = document.getElementById('screen-control');
  if (root) mountIsland(root, <ControlFrame />);
}
