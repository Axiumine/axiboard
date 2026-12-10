// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message viewer's installation (R15), run by the islands bundle of index.html in place of message-search.js and
// jsonl-viewer.js: its state starts clean and the find shortcut they bound when they loaded is bound. (The names those
// scripts declared, as page globals, are the tests': testing/page-names/views/transcript/install.ts.)
import { onJsonlFindKey, resetTranscript } from './viewer';
import { registerKeys } from '../../app/keymap/keymap';

/** The documents the find shortcut is bound on, so that installing twice binds it once. */
const bound = new WeakSet<Document>();

/** Reset the viewer, then bind the find shortcut message-search.js and jsonl-viewer.js bound when they loaded. */
export function installTranscript(): void {
  resetTranscript();
  if (!bound.has(document)) {
    bound.add(document);
    // Installed before the sidebar bridge: this window only, as before.
    registerKeys({ id: 'transcript-find', target: 'document', phase: 'capture', windows: 'this', handler: onJsonlFindKey as (event: KeyboardEvent) => void });
  }
}
