// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the PDF page shows, in one object that React reads: every change makes a new one.
import type { Annotation, DocumentHandle, PageLayout, PageRef, PdfTextSegment, SearchMatch } from '@embedpdf/engine';
import type { DocumentChange } from '../../../../shared/src/document-protocol';

// The engine's types of forms, which it does not export by name.
export type FormSnapshot = Awaited<ReturnType<DocumentHandle['forms']['list']>>;
export type FieldValue = Parameters<DocumentHandle['forms']['setValue']>[1];
export type Widget = FormSnapshot['widgets'][number];

export type Tool = 'select' | 'highlight' | 'text' | 'draw' | 'comment';

export interface Selection {
  page: PageRef;
  text: string;
  segments: PdfTextSegment[];
}

export interface Find {
  query: string;
  matches: SearchMatch[];
  at: number;
}

export interface Rights {
  annotate: boolean;
  fill: boolean;
  assemble: boolean;
}

export interface PdfState {
  status: 'loading' | 'password' | 'ready' | 'failed';
  wrongPassword: boolean;
  handle: DocumentHandle | null;
  pages: PageLayout[];
  annotations: Annotation[];
  forms: FormSnapshot | null;
  signed: boolean;
  rights: Rights;
  /** 1 fits the page to the width. */
  zoom: number;
  current: number;
  tool: Tool;
  selection: Selection | null;
  /** The comment being written, by its object number. */
  writing: number | null;
  find: Find | null;
  comments: boolean;
  thumbnails: boolean;
  /** Counts the writes to each page, so its picture is drawn again. */
  versions: Readonly<Record<number, number>>;
}

const START: PdfState = {
  status: 'loading',
  wrongPassword: false,
  handle: null,
  pages: [],
  annotations: [],
  forms: null,
  signed: false,
  rights: { annotate: true, fill: true, assemble: true },
  zoom: 1,
  current: 0,
  tool: 'select',
  selection: null,
  writing: null,
  find: null,
  comments: false,
  thumbnails: true,
  versions: {},
};

export class Store {
  private value = START;
  private readonly listeners = new Set<() => void>();
  /** What was changed since the file: told to the app with the bytes. */
  readonly changes = new Set<DocumentChange>();
  private writes = 0;
  private asked = 0;
  private written = 0;
  /** Told when the document starts or stops differing from the file. */
  onChanged: (changed: boolean) => void = () => {};

  readonly get = (): PdfState => this.value;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(patch: Partial<PdfState>): void {
    this.value = { ...this.value, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** A new document: what was shown stays where it was (the page, the zoom, the panels). */
  reset(changed: boolean): void {
    this.changes.clear();
    this.writes = changed ? 1 : 0;
    this.written = 0;
    const { zoom, current, comments, thumbnails } = this.value;
    this.set({ ...START, zoom, current, comments, thumbnails });
  }

  /** A write was made to the document. */
  wrote(change: DocumentChange, pages: readonly number[] = []): void {
    this.changes.add(change);
    this.writes += 1;
    const versions = { ...this.value.versions };
    for (const page of pages) versions[page] = (versions[page] ?? 0) + 1;
    this.set({ versions });
    this.onChanged(true);
  }

  /** The bytes are being taken: what is written from now on is not in them. */
  taking(): void {
    this.asked = this.writes;
  }

  /** The bytes last taken are the file now. */
  saved(): void {
    this.written = this.asked;
    if (this.writes !== this.written) this.onChanged(true);
    else {
      this.changes.clear();
      this.onChanged(false);
    }
  }
}
