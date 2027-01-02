// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Word page: folio's editor, which shows comments and tracked changes, without its own toolbar (the app draws it).
import { useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { DocxEditor } from '@stll/folio-react';
import * as Messages from '@stll/folio-react/messages/en';
import { IntlProvider } from 'use-intl';
import { post } from '../page/channel';
import type { Store } from './store';

const messages = Messages.default;

export function App({ store }: Readonly<{ store: Store }>): ReactElement | null {
  const state = useSyncExternalStore(store.subscribe, store.get);
  if (!state.bytes) return <p className="word-message">Loading…</p>;
  return (
    <IntlProvider locale="en" messages={messages}>
      {state.tracked ? <p className="word-tracked">Changes to this document are tracked: what you write is shown as a suggestion.</p> : null}
      <div className="word-editor">
        <DocxEditor
          key={state.opened}
          ref={(editor) => {
            store.editor = editor;
          }}
          accessibleName="Document"
          documentBuffer={state.bytes}
          author={state.author}
          mode={state.tracked ? 'suggesting' : 'editing'}
          reviewDisplayMode={state.review}
          showToolbar={false}
          showZoomControl={false}
          showReviewControls={false}
          showPrintButton={false}
          initialScrollTop={state.scrollTop}
          onScrollTopChange={(scrollTop) => {
            store.get().scrollTop = scrollTop;
          }}
          onChange={() => store.edited('content')}
          onCommentSubmitted={() => store.edited('comments')}
          onSelectionChange={(selection) => store.set({ selection })}
          onExternalLink={(link) => {
            post({ type: 'doc:link', url: link.href });
            return 'handled';
          }}
          onError={(error) => post({ type: 'doc:error', reason: 'unsupported', message: error.message })}
        />
      </div>
    </IntlProvider>
  );
}
