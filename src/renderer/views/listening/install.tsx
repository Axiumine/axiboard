// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Dictation in the app's pages. In all of them: the microphone on the field the
// user is in, and the words that found no place. In those that show sessions:
// the microphone in the terminal's header too, for the session in front.
import { mountIsland } from '../../app/mount';
import { sessionInFront } from '../../state/claude-accounts';
import { useValue } from '../../state/useStore';
import { DictateButton } from './DictateButton';
import { knowSessions, TERMINAL_MICROPHONE } from './dictation-target';
import { installFloatingDictation } from './install-floating';
import { mainWindowSessions } from './main-window-sessions';

function InFront() {
  const sessionId = useValue(sessionInFront);
  return sessionId === null ? null : <DictateButton sessionId={sessionId} className="dictate-in-bar" />;
}

/** Called by islands/index.tsx. */
export function installDictation(): void {
  knowSessions(mainWindowSessions);
  installFloatingDictation();
  const controls = document.getElementById('terminal-header-controls');
  if (!controls) return;
  const button = document.createElement('span');
  // Its place among the others, in the bar of a project's sessions too (views/sessions-tab).
  button.id = TERMINAL_MICROPHONE;
  controls.insertBefore(button, document.getElementById('terminal-stop-btn'));
  mountIsland(button, <InFront />);
}
