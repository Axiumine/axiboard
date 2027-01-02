// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's end of the protocol (shared/src/document-protocol.ts), for every editor of documents: it hears the app, answers
// it and keeps the theme. A document's page has no window.api and no network: this is all it talks with.
import type { DocumentChange, DocumentHostMessage, DocumentPageMessage } from '../../../../shared/src/document-protocol';

export interface DocumentEditor {
  open(message: Extract<DocumentHostMessage, { type: 'doc:open' }>): void;
  /** The document as it would be written now. */
  save(): Promise<{ bytes: Uint8Array; changes: DocumentChange[]; password?: string | undefined }>;
  command(command: string): void;
  saved(): void;
}

export function post(message: DocumentPageMessage, transfer: Transferable[] = []): void {
  // The app's pages are file:// ones, or the phone's web view: there is no origin to name.
  // nosemgrep: javascript.browser.security.wildcard-postmessage-configuration.wildcard-postmessage-configuration -- the parent has no origin to target
  window.parent.postMessage(message, '*', transfer); // eslint-disable-line sonarjs/post-message -- the parent has an opaque or file origin
}

async function answerSave(editor: DocumentEditor, id: number): Promise<void> {
  try {
    const { bytes, changes, password } = await editor.save();
    const buffer = bytes.slice().buffer;
    post({ type: 'doc:bytes', id, bytes: buffer, changes, ...(password && { password }) }, [buffer]);
  } catch (err) {
    post({ type: 'doc:bytes-failed', id, message: err instanceof Error ? err.message : String(err) });
  }
}

/** The app theme: the values of the sheets' variables ('' for the app's own look), set over palette.css. */
function applyTheme(vars: string): void {
  let style = document.getElementById('app-theme');
  if (!style) {
    style = document.createElement('style');
    style.id = 'app-theme';
    document.head.appendChild(style);
  }
  style.textContent = vars && `:root {\n${vars}\n}`;
}

/** Hear the app for `editor`. Cmd/Ctrl+S inside the page is told to the app, which saves. */
export function connect(editor: DocumentEditor): void {
  // eslint-disable-next-line sonarjs/post-message -- only the parent's window is heard (event.source)
  window.addEventListener('message', (event: MessageEvent<DocumentHostMessage | { type: 'axiboard-theme'; vars?: unknown } | null>) => {
    const data = event.data;
    if (event.source !== window.parent || !data) return;
    if (data.type === 'axiboard-theme') applyTheme(typeof data.vars === 'string' ? data.vars : '');
    else if (data.type === 'doc:open') editor.open(data);
    else if (data.type === 'doc:save') void answerSave(editor, data.id);
    else if (data.type === 'doc:command') editor.command(data.command);
    else editor.saved();
  });
  window.addEventListener('keydown', (event) => {
    if (!(event.metaKey || event.ctrlKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 's') return;
    event.preventDefault();
    post({ type: 'doc:save-key' });
  });
}
