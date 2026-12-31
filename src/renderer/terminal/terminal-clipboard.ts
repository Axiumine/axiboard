// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Copy and paste in a terminal on Windows and Linux: the keys xterm would turn into
// control characters (Ctrl+C is 0x03, Ctrl+V is 0x16, and Ctrl+Shift+C is 0x03 too)
// are read here, and the right-click menu of the terminal (Copy, Paste, Ask an agent on a selection, Select All).
import type { Terminal } from '@xterm/xterm';
import type { MenuEntry } from '../ui/menu-model';
import { canAsk } from '../views/agent-profiles/ask-dialog';
import { askMenuItem } from '../views/agent-profiles/ask-menu';
import { showContextMenu } from '../ui/context-menu';
import { isMac } from './platform';

type CopyKeyEvent = Pick<KeyboardEvent, 'key' | 'type' | 'ctrlKey' | 'shiftKey' | 'altKey' | 'metaKey'>;
type CopyTerminal = Pick<Terminal, 'hasSelection' | 'getSelection'>;

/**
 * What the key handler does with Ctrl+C, Ctrl+V, Ctrl+Shift+C and Ctrl+Shift+V off the Mac:
 * false blocks xterm's key pipeline, null leaves the key to the handler's other rules.
 * Ctrl+V and Ctrl+Shift+V are left to the paste of the Edit menu. Ctrl+Shift+C copies the
 * selection and never interrupts the program; Ctrl+C copies one only when there is one,
 * and otherwise reaches xterm as the interrupt it is.
 */
export function copyPasteKey(e: CopyKeyEvent, terminal: CopyTerminal): false | null {
  if (isMac() || !e.ctrlKey || e.altKey || e.metaKey) return null;
  const key = e.key.toLowerCase();
  if (key === 'v') return false;
  return key === 'c' ? copyKey(e, terminal) : null;
}

function copyKey(e: CopyKeyEvent, terminal: CopyTerminal): false | null {
  const selected = terminal.hasSelection();
  if (!e.shiftKey && !selected) return null;
  if (selected && e.type === 'keydown') void window.api.writeClipboard(terminal.getSelection());
  return false;
}

/** Pastes the clipboard into the terminal. Where the browser will not read it, Ctrl+Shift+V still pastes. */
async function pasteInto(terminal: Terminal): Promise<void> {
  try {
    const text = await navigator.clipboard.readText();
    if (text) terminal.paste(text);
  } catch {
    // Not allowed or not focused: nothing to paste.
  }
}

/** Ask an agent about the selected text, with its own separator; nothing without a selection. */
function askEntries(terminal: Terminal, sessionId: string): MenuEntry[] {
  if (!canAsk() || !terminal.hasSelection()) return [];
  return [askMenuItem({ selection: terminal.getSelection(), fromSessionId: sessionId }), { sep: true }];
}

/**
 * Right-click opens Copy, Paste and Select All. A program that asked for the mouse
 * (a full-screen TUI) keeps the plain right-click; Shift+right-click opens the menu there,
 * as Shift+drag selects there.
 */
export function attachTerminalMenu(terminal: Terminal, container: HTMLElement, getSessionId: () => string): void {
  container.addEventListener('contextmenu', (e: MouseEvent) => {
    if (terminal.modes.mouseTrackingMode !== 'none' && !e.shiftKey) return;
    e.preventDefault();
    const mac = isMac();
    showContextMenu(
      [
        {
          label: 'Copy',
          hint: mac ? '⌘C' : 'Ctrl+Shift+C',
          disabled: !terminal.hasSelection(),
          onClick: () => {
            void window.api.writeClipboard(terminal.getSelection());
            terminal.focus();
          },
        },
        {
          label: 'Paste',
          hint: mac ? '⌘V' : 'Ctrl+Shift+V',
          onClick: () => {
            terminal.focus();
            void pasteInto(terminal);
          },
        },
        { sep: true },
        ...askEntries(terminal, getSessionId()),
        {
          label: 'Select All',
          onClick: () => {
            terminal.selectAll();
            terminal.focus();
          },
        },
      ],
      { x: e.clientX, y: e.clientY },
    );
  });
}
