// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Word page: folio's editor, which shows comments and tracked changes, without its own toolbar (the app draws it).
import { useSyncExternalStore } from 'react';
import type { ReactElement } from 'react';
import { DocxEditor } from '@stll/folio-react';
import * as Messages from '@stll/folio-react/messages/en';
import { IntlProvider } from 'use-intl';
import { isInTable } from '@stll/folio-core/prosemirror';
import { post } from '../page/channel';
import { link } from './commands';
import type { Store, WordState } from './store';

const messages = Messages.default;

const SETTLE_MS = 300;
const plain = [{ value: '', label: 'Normal text' }];

function stylesOf(store: Store): WordState['styles'] {
  const styles = store.editor?.getDocument()?.package.styles?.styles ?? [];
  const found = styles.filter((style) => style.type === 'paragraph' && !style.hidden && !style.semiHidden).map((style) => ({ value: style.styleId, label: style.name ?? style.styleId }));
  return found.length ? found : plain;
}

/** Comments are to be seen: a document that has some opens with them, in a narrow window too, where they lie over the page. */
function showComments(store: Store): void {
  // Once the editor has settled, so that its own opening of them is not turned back.
  setTimeout(() => {
    if (store.editor?.getCommentAnchors().length && !store.get().comments) store.editor.setCommentsPanelOpen(true);
  }, SETTLE_MS);
}

/** What the toolbar shows, looked at after the selection or the text changed. */
function look(store: Store): void {
  const editor = store.editor?.getEditorRef();
  const view = editor?.getView();
  if (!editor || !view) return;
  store.set({
    ready: true,
    history: { undo: editor.canUndo(), redo: editor.canRedo() },
    inTable: isInTable(view.state),
    ...(!store.get().styles.length && { styles: stylesOf(store) }),
  });
}

const edited = (store: Store): void => {
  store.edited('content');
  look(store);
};

/** The address of a link: a page in a sandbox has no prompt of its own. */
function LinkBar({ store }: Readonly<{ store: Store }>): ReactElement {
  return (
    <div className="word-link">
      <input
        aria-label="Address of the link"
        placeholder="https://… (empty removes the link)"
        autoFocus
        onKeyDown={(event) => {
          if (event.key === 'Enter') link(store, event.currentTarget.value.trim());
          if (event.key === 'Escape') store.set({ linking: false });
        }}
      />
    </div>
  );
}

export function App({ store }: Readonly<{ store: Store }>): ReactElement | null {
  const state = useSyncExternalStore(store.subscribe, store.get);
  if (!state.bytes) return <p className="word-message">Loading…</p>;
  return (
    <IntlProvider locale="en" messages={messages}>
      {state.tracked ? <p className="word-tracked">Changes to this document are tracked: what you write is shown as a suggestion.</p> : null}
      {state.linking ? <LinkBar store={store} /> : null}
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
          onChange={() => edited(store)}
          onPagesChange={() => {
            if (store.get().ready) return;
            look(store);
            showComments(store);
          }}
          onCommentsPanelOpenChange={(comments) => store.set({ comments })}
          onCommentSubmitted={() => store.edited('comments')}
          onSelectionChange={(selection) => {
            store.set({ selection });
            look(store);
          }}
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
