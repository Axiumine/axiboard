// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Word editor's page (document-word.html): sandboxed, with no network and no window.api. It is built apart into one
// classic script and its styles (npm run bundle:word), which hold the fonts and the WebAssembly too.
import { createRoot } from 'react-dom/client';
import { initializeDocxProjection } from '@stll/docx-core/projection';
import { getShaper } from '@stll/folio-core/shaping/shaper';
import '@stll/folio-react/editor.css';
import '@stll/folio-react/standalone.css';
import { connect, post } from '../page/channel';
import { App } from './App';
import { runCommand } from './commands';
import { toolbarOf } from './toolbar';
import { Store } from './store';
import { isTracked } from './tracked';
// The packages export no path to their .wasm, which this page carries inside its bundle.
// eslint-disable-next-line sonarjs/no-internal-api-use -- see above
import shaper from '../../../../node_modules/@stll/folio-core/dist/generated/text_shaper_bg.wasm';
// The declaration beside this one says how the module is instantiated, not that the build gives its bytes.
// @ts-expect-error -- see above
import kernel from '../../../../node_modules/@stll/docx-core/src/generated/docx_kernel_bg.wasm'; // eslint-disable-line sonarjs/no-internal-api-use -- see above

// The editor would ask for its WebAssembly by address, and the page has no network: it is given the bytes first.
const ready = Promise.all([initializeDocxProjection({ wasm: kernel as unknown as Uint8Array<ArrayBuffer> }), getShaper({ wasm: shaper })]);

const store = new Store();
store.onChanged = (changed) => post({ type: 'doc:changed', changed });

/** The toolbar is sent when a button changes. */
let sent = '';
store.subscribe(() => {
  const items = toolbarOf(store.get());
  const drawn = JSON.stringify(items);
  if (drawn === sent) return;
  sent = drawn;
  post({ type: 'doc:toolbar', items });
});

connect({
  open: (message) => {
    sent = '';
    void ready.then(
      () => store.open(message.bytes, message.author, isTracked(message.bytes), !!message.changed),
      (err: unknown) => post({ type: 'doc:error', reason: 'failed', message: String(err) }),
    );
  },
  save: async () => {
    store.taking();
    const written = await store.editor?.save();
    if (!written) throw new Error('The editor could not write the document');
    return { bytes: new Uint8Array(written), changes: [...store.changes] };
  },
  command: (command) => runCommand(store, command),
  saved: () => store.saved(),
});

const root = document.getElementById('root');
if (root) createRoot(root).render(<App store={store} />);
