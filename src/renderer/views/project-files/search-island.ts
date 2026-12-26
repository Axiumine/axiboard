// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project Files search (legacy project-files-search.js, now search.ts): its document-wide shortcut (Cmd/Ctrl+Shift+F,
// H, E, capturing, as it listened). (The names the old file declared, which the tests still drive a page by, are
// testing/page-names/views/project-files/search-island.ts.)
import * as search from './search';
import { goToFile } from './go-to-file';
import { onQuickOpenShortcut, openQuickOpen } from './quick-open';
import { closeSwitcher, onSwitcherKeydown, onSwitcherKeyup } from './switcher';
import { registerKeys } from '../../app/keymap/keymap';
import { listenOnThisWindow } from '../sidebar/owner-document';

/** Calling it again changes nothing: a listener is added once. */
export function installProjectFilesSearch(): void {
  // Installed before the sidebar bridge: this window only, as before (one function, so a second call adds nothing).
  registerKeys({ id: 'files-search', target: 'document', phase: 'capture', windows: 'this', handler: search.onFilesSearchShortcut as (event: KeyboardEvent) => void });
  registerKeys({ id: 'files-quick-open', target: 'document', phase: 'capture', windows: 'this', handler: onQuickOpenShortcut });
  registerKeys({ id: 'files-switcher', target: 'document', phase: 'capture', windows: 'this', handler: onSwitcherKeydown });
  registerKeys({ id: 'files-switcher-pick', type: 'keyup', target: 'document', phase: 'capture', windows: 'this', handler: onSwitcherKeyup });
  listenOnThisWindow('window', 'blur', closeSwitcher);
  goToFile.run = openQuickOpen;
}
