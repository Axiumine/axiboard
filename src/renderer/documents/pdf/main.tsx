// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The PDF editor's page (document-pdf.html): sandboxed, with no network and no window.api. It is built apart into one classic
// script (npm run bundle:documents), which holds the engine too.
import { createRoot } from 'react-dom/client';
import { connect, post } from '../page/channel';
import { App } from './App';
import { PdfFile } from './document';
import { Store } from './state';
import { runCommand, toolbarOf } from './toolbar';

const store = new Store();
const file = new PdfFile(store);
let name = 'document.pdf';
let sent = '';

/** The toolbar is sent when a button changes. */
function sendToolbar(): void {
  const items = toolbarOf(store.get());
  const drawn = JSON.stringify(items);
  if (drawn === sent) return;
  sent = drawn;
  post({ type: 'doc:toolbar', items });
}

function copySelection(event: KeyboardEvent): void {
  const { selection } = store.get();
  if (!selection?.text || !(event.metaKey || event.ctrlKey) || event.key !== 'c') return;
  event.preventDefault();
  void navigator.clipboard.writeText(selection.text);
}

store.onChanged = (changed) => post({ type: 'doc:changed', changed });
store.subscribe(sendToolbar);
window.addEventListener('keydown', copySelection);

connect({
  open: (message) => {
    name = message.name;
    sent = '';
    store.reset(!!message.changed);
    void file.open(new Uint8Array(message.bytes), message.author, message.password);
  },
  save: async () => {
    const bytes = await file.bytes();
    return { bytes, changes: [...store.changes], password: file.password };
  },
  command: (command) => runCommand(store, command, name),
  saved: () => store.saved(),
});

const root = document.getElementById('root');
if (root) createRoot(root).render(<App store={store} file={file} />);
