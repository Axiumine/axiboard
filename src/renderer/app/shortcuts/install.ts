// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's shortcuts in a window of index.html (islands/index.tsx): their keys
// run their commands (run.ts), wherever the focus is, in a terminal too
// (terminal-manager.ts leaves them to the page). The main process, which hears
// the new untitled file's itself, asks here where the user is, and for the
// commands it runs for them (asked-commands.ts).
import { registerKeys } from '../keymap/keymap';
import { currentFolder, placeInFront } from '../nav/current-place';
import { runAsked } from './asked-commands';
import { commandOf, DIALOGS, startShortcuts } from './bindings';
import { RUN } from './run';
import type { CommandId } from '../../../common/shortcuts/commands';
import { openCommandPalette } from '../../views/project-files/quick-open';

/** What the keys of a command run here, besides run.ts's: the command palette. */
const HERE: Partial<Record<CommandId, () => unknown>> = { 'command-palette': openCommandPalette };

/**
 * Once the page is parsed, after the shell's start (app/shell/install.ts): the keys'
 * one listener is made with the first binding, and it hears the detached
 * sidebar's window only when the sidebar's bridge is there by then.
 */
export function installShortcuts(): void {
  document.addEventListener('DOMContentLoaded', startKeys, { once: true });
}

function startKeys(): void {
  registerKeys({ id: 'app-shortcuts', target: 'document', phase: 'bubble', windows: 'both', handler: (event) => {
    const command = commandOf(event);
    const run = command && (RUN[command] ?? HERE[command]);
    if (!run) return false;
    event.preventDefault();
    if (!event.repeat && !document.querySelector(DIALOGS)) run();
    return true;
  } });
  window.api.onPlaceFolderAsked((id) => { window.api.answerPlaceFolder(id, currentFolder(), placeInFront()); });
  window.api.onAppCommandAsked((id, command) => { void runAsked(command).then((isDone) => { window.api.answerAppCommand(id, isDone); }); });
  void startShortcuts();
}
