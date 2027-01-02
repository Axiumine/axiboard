// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Word page shows, and what the app is told of it: the file open, how it is looked at and what was changed.
import type { DocxEditorRef } from '@stll/folio-react';
import type { SelectionState } from '@stll/folio-core/prosemirror/selectionState';
import type { DocumentChange } from '../../../../shared/src/document-protocol';

export type ReviewView = 'all-markup' | 'final' | 'original';

export interface WordState {
  /** Counts the files opened: each gets an editor of its own. */
  opened: number;
  bytes: ArrayBuffer | null;
  author: string;
  /** The file asks for its changes to be tracked. */
  tracked: boolean;
  /** Where the reader was, kept when the same file is read again. */
  scrollTop: number;
  review: ReviewView;
  zoom: number;
  selection: SelectionState | null;
  /** The editor has laid the document out. */
  ready: boolean;
  /** The paragraph styles of the document. */
  styles: { value: string; label: string }[];
  history: { undo: boolean; redo: boolean };
  inTable: boolean;
  /** The comments are shown beside the page. */
  comments: boolean;
  /** The address of a link is being asked. */
  linking: boolean;
}

const START: WordState = { opened: 0, bytes: null, author: '', tracked: false, scrollTop: 0, review: 'all-markup', zoom: 1, selection: null, ready: false, styles: [], history: { undo: false, redo: false }, inTable: false, comments: false, linking: false };

export class Store {
  private value = START;
  private readonly listeners = new Set<() => void>();
  readonly changes = new Set<DocumentChange>();
  private edits = 0;
  private asked = 0;
  private written = 0;
  editor: DocxEditorRef | null = null;
  onChanged: (changed: boolean) => void = () => {};

  readonly get = (): WordState => this.value;

  readonly subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  set(patch: Partial<WordState>): void {
    this.value = { ...this.value, ...patch };
    for (const listener of this.listeners) listener();
  }

  /** A file to show: `changed` when its bytes are a draft that is not saved. */
  open(bytes: ArrayBuffer, author: string, tracked: boolean, changed: boolean): void {
    this.changes.clear();
    this.edits = changed ? 1 : 0;
    this.written = 0;
    this.set({ opened: this.value.opened + 1, bytes, author, tracked, selection: null, ready: false, linking: false });
  }

  edited(change: DocumentChange): void {
    this.changes.add(change);
    this.edits += 1;
    this.onChanged(true);
  }

  taking(): void {
    this.asked = this.edits;
  }

  saved(): void {
    this.written = this.asked;
    if (this.edits === this.written) this.changes.clear();
    this.onChanged(this.edits !== this.written);
  }
}
