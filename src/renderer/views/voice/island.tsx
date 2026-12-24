// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// voice.html: the voice's panel in a window of its own (src/main/voice/window.ts).
// When the window has the keyboard it is in the field; Escape, or the keys that
// open the window, close it.
import { mountIsland } from '../../app/mount';
import { isShortcut, startShortcuts } from '../../app/shortcuts/bindings';
import { VoicePanel } from './VoicePanel';

const toField = (): void => { document.querySelector<HTMLElement>('.voice-say input')?.focus(); };

export function installVoiceWindow(): void {
  const root = document.getElementById('voice');
  if (!root) return;
  void startShortcuts();
  mountIsland(root, <VoicePanel />, { sync: true });
  toField();
  // It is opened again with its page as it was left.
  window.addEventListener('focus', () => { if (document.activeElement === document.body) toField(); });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' || isShortcut('voice', event)) window.close();
  });
}
