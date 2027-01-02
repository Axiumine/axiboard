// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user writes into the PDF: marks, comments and replies, fields and pages. Each write tells the store, which the
// app is told by.
import type { Annotation, AnnotationDraft, AnnotationRef, FormFieldRef, PageRef, PdfRotation } from '@embedpdf/engine';
import { post } from '../page/channel';
import { refresh } from './document';
import type { Box, Point } from './geometry';
import type { FieldValue, Selection, Store } from './state';

const HIGHLIGHT = '#ffd400';
const INK = '#e0392b';
const NOTE_SIZE = 20;

const handleOf = (store: Store) => {
  const { handle } = store.get();
  if (!handle) throw new Error('The document is not open');
  return handle;
};

/** Add an annotation to a page; answers its object number. */
async function add(store: Store, page: PageRef, draft: AnnotationDraft): Promise<number> {
  const { annotation } = await handleOf(store).page(page).annotations.create(draft);
  await refresh(store);
  store.wrote('annotations', [page.objectNumber]);
  return annotation.ref.kind === 'objectNumber' ? annotation.ref.objectNumber : 0;
}

export function highlight(store: Store, { page, segments }: Selection, contents = ''): Promise<number> {
  return add(store, page, { subtype: 'highlight', quadPoints: segments.map((segment) => segment.quad), color: HIGHLIGHT, ...(contents && { contents }) });
}

export function ink(store: Store, page: PageRef, stroke: Point[]): Promise<number> {
  return add(store, page, { subtype: 'ink', inkList: [stroke], color: INK, strokeWidth: 2 });
}

export function freeText(store: Store, page: PageRef, box: Box, contents: string): Promise<number> {
  return add(store, page, { subtype: 'free-text', rect: box, contents, fontFamily: 'helvetica', fontSize: 12, fontColor: '#000000' });
}

export function note(store: Store, page: PageRef, at: Point): Promise<number> {
  return add(store, page, { subtype: 'text', rect: { ...at, width: NOTE_SIZE, height: NOTE_SIZE }, contents: '' });
}

export function reply(store: Store, to: Annotation, contents: string): Promise<number> {
  return add(store, to.page, { subtype: 'text', rect: { ...to.rect, width: NOTE_SIZE, height: NOTE_SIZE }, contents, reply: { to: to.ref, type: 'reply' } });
}

export async function setContents(store: Store, annotation: Annotation, contents: string): Promise<void> {
  if ((annotation.contents ?? '') === contents) return;
  await handleOf(store).page(annotation.page).annotations.update(annotation.ref, { contents });
  await refresh(store);
  store.wrote('annotations', [annotation.page.objectNumber]);
}

const same = (one: AnnotationRef, other: AnnotationRef): boolean => JSON.stringify(one) === JSON.stringify(other);

/** An annotation goes, with the replies to it. */
export async function remove(store: Store, annotation: Annotation): Promise<void> {
  const replies = store.get().annotations.filter((other) => other.reply && same(other.reply.to, annotation.ref));
  for (const one of [...replies, annotation]) await handleOf(store).page(one.page).annotations.delete(one.ref);
  await refresh(store);
  store.wrote('annotations', [annotation.page.objectNumber]);
}

export async function fill(store: Store, field: FormFieldRef, value: FieldValue): Promise<void> {
  await handleOf(store).forms.setValue(field, value);
  await refresh(store);
  store.wrote(
    'form',
    store.get().pages.map((page) => page.ref.objectNumber),
  );
}

export async function rotatePage(store: Store): Promise<void> {
  const page = store.get().pages[store.get().current];
  if (!page) return;
  await handleOf(store).pages.rotate([page.ref], ((page.rotation + 90) % 360) as PdfRotation);
  await refresh(store);
  store.wrote('pages');
}

export async function movePage(store: Store, by: 1 | -1): Promise<void> {
  const { pages, current } = store.get();
  const page = pages[current];
  const beside = pages[current + by];
  if (!page || !beside) return;
  await handleOf(store).pages.reorder([page.ref], by > 0 ? { after: beside.ref } : { before: beside.ref });
  store.set({ current: current + by });
  await refresh(store);
  store.wrote('pages');
}

export async function deletePage(store: Store): Promise<void> {
  const { pages, current } = store.get();
  const page = pages[current];
  // A PDF keeps at least one page.
  if (!page || pages.length < 2) return;
  await handleOf(store).pages.delete([page.ref]);
  await refresh(store);
  store.wrote('pages');
}

/** The current page as a file of its own, beside this one: the document does not change. */
export async function extractPage(store: Store, name: string): Promise<void> {
  const page = store.get().pages[store.get().current];
  if (!page) return;
  const bytes = await handleOf(store).pages.extract([page.ref]);
  const buffer = bytes.slice().buffer;
  post({ type: 'doc:new-file', name, bytes: buffer }, [buffer]);
}

/** Another file's pages after these. */
export async function mergePages(store: Store, bytes: Uint8Array): Promise<void> {
  await handleOf(store).pages.insert(bytes, 'end');
  await refresh(store);
  store.wrote('pages');
}
