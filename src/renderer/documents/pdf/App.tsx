// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The PDF page: thumbnails, pages, comments, search and the password.
import { useState, useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { Comments } from './Comments';
import type { PdfFile } from './document';
import { mergePages } from './edits';
import { FindBar } from './FindBar';
import { Pages, Thumbnails } from './Pages';
import type { Store } from './state';

function Password({ file, wrong }: Readonly<{ file: PdfFile; wrong: boolean }>): ReactElement {
  const [password, setPassword] = useState('');
  return (
    <div className="pdf-message">
      <h2>This PDF is protected by a password</h2>
      {wrong ? <p role="alert">That password is not the right one.</p> : null}
      {/* No form: the sandbox does not let one be sent. */}
      <input type="password" aria-label="Password" autoFocus value={password} onChange={(event) => setPassword(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && void file.unlock(password)} />
      <button type="button" onClick={() => void file.unlock(password)}>
        Open
      </button>
    </div>
  );
}

async function merge(store: Store, input: HTMLInputElement): Promise<void> {
  const chosen = input.files?.[0];
  input.value = '';
  if (chosen) await mergePages(store, new Uint8Array(await chosen.arrayBuffer()));
}

export function App({ store, file }: Readonly<{ store: Store; file: PdfFile }>): ReactElement | null {
  const state = useSyncExternalStore(store.subscribe, store.get);
  if (state.status === 'password') return <Password file={file} wrong={state.wrongPassword} />;
  if (state.status === 'failed') return <p className="pdf-message">This file can’t be read. It may be damaged. The file has not been touched.</p>;
  if (state.status === 'loading') return <p className="pdf-message">Loading…</p>;
  return (
    <>
      {state.signed ? <p className="pdf-signed">This document is signed. A change is added after the signature, and readers will say the document was changed since it was signed.</p> : null}
      <FindBar store={store} state={state} />
      <div className="pdf-body">
        {state.thumbnails ? <Thumbnails store={store} state={state} /> : null}
        <Pages store={store} state={state} />
        {state.comments ? <Comments store={store} state={state} /> : null}
      </div>
      <input id="merge" type="file" accept="application/pdf,.pdf" hidden onChange={(event) => void merge(store, event.target)} />
    </>
  );
}
