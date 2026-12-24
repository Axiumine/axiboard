// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation in the pages that show sessions: the microphone in the terminal's
// header, for the session in front, and the words that found no place.
import { mountIsland } from '../../app/mount';
import { sessionInFront } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { appendToPageBody } from '../../ui/overlay-target';
import { DictateButton } from './DictateButton';
import { DictationNotice } from './DictationNotice';

function InFront() {
  const sessionId = useValue(sessionInFront);
  return sessionId === null ? null : <DictateButton sessionId={sessionId} className="dictate-in-bar" />;
}

/** Called by islands/index.tsx. */
export function installDictation(): void {
  const notice = document.createElement('div');
  appendToPageBody(notice);
  mountIsland(notice, <DictationNotice />);
  const controls = document.getElementById('terminal-header-controls');
  if (!controls) return;
  const button = document.createElement('span');
  // Its place among the others, in the bar of a project's sessions too (views/sessions-tab).
  button.id = 'dictate-control';
  controls.insertBefore(button, document.getElementById('terminal-stop-btn'));
  mountIsland(button, <InFront />);
}
