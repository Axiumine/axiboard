// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The comments of the document at its side: who wrote each, when, the replies, and a box to write and to answer.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { Annotation, PageLayout } from '@embedpdf/engine';
import { remove, reply, setContents } from './edits';
import type { PdfState, Store } from './state';

const NOT_COMMENTS: ReadonlySet<string> = new Set(['widget', 'link', 'popup']);

const numberOf = (annotation: Annotation): number => (annotation.ref.kind === 'objectNumber' ? annotation.ref.objectNumber : 0);

const answers = (annotation: Annotation, to: Annotation): boolean => !!annotation.reply && JSON.stringify(annotation.reply.to) === JSON.stringify(to.ref);

const when = (date: string | null | undefined): string => (date ? new Date(date).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : '');

function Written({ annotation }: Readonly<{ annotation: Annotation }>): ReactElement {
  return (
    <header>
      <strong>{annotation.author ?? 'Unknown'}</strong>
      <time>{when(annotation.modifiedAt ?? annotation.createdAt)}</time>
    </header>
  );
}

function ReplyBox({ store, to }: Readonly<{ store: Store; to: Annotation }>): ReactElement {
  const [text, setText] = useState('');
  const send = (): void => {
    if (!text.trim()) return;
    void reply(store, to, text.trim()).then(() => setText(''));
  };
  return (
    <div className="pdf-reply-box">
      <input aria-label="Reply" placeholder="Reply…" value={text} onChange={(event) => setText(event.target.value)} onKeyDown={(event) => event.key === 'Enter' && send()} />
      <button type="button" onClick={send} disabled={!text.trim()}>
        Send
      </button>
    </div>
  );
}

function Body({ store, annotation, writing }: Readonly<{ store: Store; annotation: Annotation; writing: boolean }>): ReactElement | null {
  if (writing && store.get().rights.annotate) {
    return <textarea aria-label="Comment" placeholder="Write a comment…" autoFocus defaultValue={annotation.contents ?? ''} onBlur={(event) => void setContents(store, annotation, event.target.value)} />;
  }
  return annotation.contents ? <p>{annotation.contents}</p> : null;
}

const KINDS: Readonly<Record<string, string>> = { highlight: 'Highlight', ink: 'Drawing', 'free-text': 'Text', text: 'Comment', underline: 'Underline', strikeout: 'Struck out', squiggly: 'Underline', stamp: 'Stamp' };

function Thread({ store, annotation, state, page }: Readonly<{ store: Store; annotation: Annotation; state: PdfState; page: number }>): ReactElement {
  const open = state.writing === numberOf(annotation);
  const replies = state.annotations.filter((other) => answers(other, annotation));
  return (
    <article className={open ? 'pdf-thread on' : 'pdf-thread'} onClick={() => !open && store.set({ writing: numberOf(annotation), current: page })}>
      <Written annotation={annotation} />
      <small>
        {KINDS[annotation.subtype] ?? annotation.subtype} · page {page + 1}
      </small>
      <Body store={store} annotation={annotation} writing={open} />
      {replies.map((one) => (
        <div className="pdf-reply" key={numberOf(one)}>
          <Written annotation={one} />
          <p>{one.contents}</p>
        </div>
      ))}
      {open && state.rights.annotate ? (
        <>
          <ReplyBox store={store} to={annotation} />
          <button type="button" className="pdf-delete" onClick={() => void remove(store, annotation)}>
            Delete
          </button>
        </>
      ) : null}
    </article>
  );
}

const pageIndex = (pages: PageLayout[], annotation: Annotation): number => pages.findIndex((page) => page.ref.objectNumber === annotation.page.objectNumber);

export function Comments({ store, state }: Readonly<{ store: Store; state: PdfState }>): ReactElement {
  const threads = state.annotations
    .filter((annotation) => !NOT_COMMENTS.has(annotation.subtype) && !annotation.reply)
    .map((annotation) => ({ annotation, page: pageIndex(state.pages, annotation) }))
    .sort((a, b) => a.page - b.page);
  return (
    <aside className="pdf-comments" aria-label="Comments">
      {threads.length ? null : <p className="pdf-none">No comments in this document.</p>}
      {threads.map(({ annotation, page }) => (
        <Thread key={numberOf(annotation)} store={store} annotation={annotation} state={state} page={page} />
      ))}
    </aside>
  );
}
