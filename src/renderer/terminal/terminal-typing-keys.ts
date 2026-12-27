// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The keys the terminal types for itself, after the app's own: newlines, copy and paste, and Space.
import type { Terminal } from '@xterm/xterm';
import { isMac } from './platform';
import { copyPasteKey } from './terminal-clipboard';
import { shouldSendSpaceDirectly } from './terminal-input';

// Shift+Enter → kitty protocol (CSI 13;2u) so Claude Code treats it as newline, not submit.
function isShiftEnter(e: KeyboardEvent): boolean {
  return e.key === 'Enter' && e.shiftKey && !e.ctrlKey && !e.altKey && !e.metaKey;
}

// Ctrl+Enter → newline on Windows/Linux (matches PowerShell convention).
// Send the same Shift+Enter kitty sequence that Claude Code recognizes as newline.
function isCtrlEnter(e: KeyboardEvent): boolean {
  return !isMac() && e.key === 'Enter' && e.ctrlKey && !e.shiftKey && !e.altKey && !e.metaKey;
}

/** What xterm's key handler answers for a key the app's own shortcuts left alone: false when it must not type it. */
export function typingKey(e: KeyboardEvent, terminal: Terminal, getSessionId: () => string): boolean {
  if (isShiftEnter(e) || isCtrlEnter(e)) {
    if (e.type === 'keydown') {
      window.api.sendInput(getSessionId(), '\x1b[13;2u');
    }
    return false;
  }

  // On Windows/Linux, xterm would type Ctrl+V as 0x16 and Ctrl+Shift+C as the interrupt: copy and paste are the app's.
  const copyPaste = copyPasteKey(e, terminal);
  if (copyPaste !== null) return copyPaste;

  // Space → send directly on keydown (including key-repeat) to ensure reliable
  // delivery to the PTY. xterm.js's evaluateKeyboardEvent does not handle plain
  // Space in keydown (keyCode 32 < 48 threshold) and instead relies on the
  // deprecated 'keypress' event, which Electron/Chromium may not fire reliably
  // for key-repeat events. This fixes Claude Code's "Hold Space to record"
  // push-to-talk voice feature, which depends on rapid key-repeat characters
  // arriving at stdin to detect a held key.
  // Skips IME composition (isImeComposing): during Korean/Japanese/Chinese
  // composition, Space commits the pending syllable, so it must fall through
  // to xterm's composition helper instead of being sent raw.
  if (shouldSendSpaceDirectly(e)) {
    if (e.type === 'keydown') {
      e.preventDefault();
      window.api.sendInput(getSessionId(), ' ');
    }
    return false;
  }

  return true;
}

/** The capture-phase keydown that keeps the browser from putting a newline in xterm's textarea. */
export function guardNewlineKeys(container: HTMLElement): void {
  const textarea = container.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea');
  if (!textarea) return;
  textarea.addEventListener(
    'keydown',
    (e) => {
      if (e.key === 'Enter' && (e.shiftKey || (!isMac() && e.ctrlKey)) && !e.altKey && !e.metaKey) {
        e.preventDefault();
      }
    },
    { capture: true },
  );
}
