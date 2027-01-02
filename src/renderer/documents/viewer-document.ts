// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A document with an editor in a viewer panel: its page, what is not saved of it, saving it and a change on disk.
import type { DocumentChange, DocumentToolbarItem } from '../../../shared/src/document-protocol';
import type { DocumentSaveAnswer } from '../../common/ipc/documents-api';
import { messageOf } from '../../common/unknown-values';
import { addLiveDocument, draftOf, dropDraft, keepDraft, removeLiveDocument, saveDraft, tellUnsaved } from './drafts';
import type { LiveDocument } from './drafts';
import type { DocumentNoticeState } from './DocumentParts';
import { DocumentHost } from './host';

/** How long after a change its bytes are taken into the draft. */
const DRAFT_DELAY_MS = 800;

/** The file as it was read. */
export interface DocumentRead {
  bytes: Uint8Array;
  version?: string | undefined;
}

/** What the document asks of the viewer panel that shows it. */
export interface DocumentPanel {
  toolbar: (items: DocumentToolbarItem[]) => void;
  notice: (notice: DocumentNoticeState | null) => void;
  changed: () => void;
  saved: () => void;
  /** The file as it is on disk now, or null when it cannot be read. */
  read: () => Promise<DocumentRead | null>;
  /** Show another file: a copy just written, or the original of one. */
  show: (filePath: string, notice: DocumentNoticeState | null) => Promise<void>;
  link: (url: string) => void;
  /** The editor could not read the file. */
  unreadable: (why: string) => void;
}

const DISK_NOTICE: DocumentNoticeState = {
  text: 'This file changed on disk while you were editing it.',
  actions: [
    { id: 'reload', label: 'Reload', title: 'Take the file as it is on disk; your changes are lost' },
    { id: 'keep', label: 'Keep mine', title: 'Keep your changes; saving writes them over the file' },
    { id: 'copy', label: 'Save mine as a copy' },
  ],
};

const fileName = (filePath: string): string => filePath.split(/[\\/]/).pop() ?? filePath;

export class ViewerDocument implements LiveDocument {
  readonly filePath: string;
  private readonly panel: DocumentPanel;
  private base: Uint8Array;
  private version: string | undefined;
  private theirs: DocumentRead | null = null;
  private host: DocumentHost | null = null;
  private pending = false;
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(panel: DocumentPanel, filePath: string, read: DocumentRead) {
    this.panel = panel;
    this.filePath = filePath;
    this.base = draftOf(filePath)?.base ?? read.bytes;
    this.version = draftOf(filePath)?.expectedVersion ?? read.version;
    const draft = draftOf(filePath);
    if (draft && draft.expectedVersion !== read.version) this.ask(read);
    addLiveDocument(this);
  }

  get changed(): boolean {
    return this.pending || !!draftOf(this.filePath);
  }

  /** The page's frame has loaded. */
  attach(frame: HTMLIFrameElement): void {
    this.host?.dispose();
    this.host = new DocumentHost(frame, {
      toolbar: (items) => this.panel.toolbar(items),
      changed: (changed) => this.heard(changed),
      newFile: (_name, bytes) => void this.beside(bytes),
      link: (url) => this.panel.link(url),
      saveKey: () => void this.save(),
      // What the engine said of it is not for the user.
      error: (reason) => this.panel.unreadable(reason),
    });
    this.load();
  }

  command(id: string): void {
    this.host?.command(id);
  }

  /** Take what the page holds into the draft. */
  async flush(): Promise<void> {
    clearTimeout(this.timer);
    if (!this.pending || !this.host) return;
    const { bytes, changes, password } = await this.host.bytes();
    // Undone, or thrown away, while the page was writing.
    if (!this.isPending()) return;
    const before = draftOf(this.filePath);
    const all = new Set<DocumentChange>([...(before?.changes ?? []), ...changes]);
    keepDraft({ filePath: this.filePath, name: fileName(this.filePath), bytes, base: this.base, expectedVersion: this.version, changes: [...all], password });
  }

  private isPending(): boolean {
    return this.pending;
  }

  async save(asCopy = false): Promise<void> {
    try {
      await this.flush();
      const draft = draftOf(this.filePath);
      if (draft) await this.answered(await saveDraft({ ...draft, expectedVersion: this.version }, asCopy), draft.bytes);
    } catch (err) {
      this.panel.notice({ text: `Axiboard could not save this file (${messageOf(err)}). Your changes are kept.`, actions: [] });
    }
  }

  discard(): void {
    clearTimeout(this.timer);
    this.pending = false;
    dropDraft(this.filePath);
  }

  /** The file changed on disk: read again with nothing to lose, asked about otherwise. */
  diskChanged(read: DocumentRead): void {
    if (read.version === this.version) return;
    if (this.changed) this.ask(read);
    else this.take(read);
  }

  /** The buttons of a notice. */
  act(action: string): void {
    const theirs = this.theirs;
    this.theirs = null;
    this.panel.notice(null);
    if (action === 'copy') void this.save(true);
    if (!theirs) return;
    if (action === 'reload') {
      this.discard();
      this.take(theirs);
    } else if (action === 'keep') this.version = theirs.version;
  }

  dispose(): void {
    clearTimeout(this.timer);
    this.host?.dispose();
    this.host = null;
    this.pending = false;
    removeLiveDocument(this);
  }

  private ask(read: DocumentRead): void {
    this.theirs = read;
    this.panel.notice(DISK_NOTICE);
  }

  private take(read: DocumentRead): void {
    this.base = read.bytes;
    this.version = read.version;
    this.panel.changed();
    this.load();
  }

  private load(): void {
    const draft = draftOf(this.filePath);
    this.host?.open({ name: fileName(this.filePath), bytes: draft?.bytes ?? this.base, password: draft?.password, changed: !!draft });
  }

  private heard(changed: boolean): void {
    this.pending = changed;
    clearTimeout(this.timer);
    if (!changed) dropDraft(this.filePath);
    else this.timer = setTimeout(() => void this.flush().catch(() => undefined), DRAFT_DELAY_MS);
    tellUnsaved();
    this.panel.changed();
  }

  private async beside(bytes: Uint8Array): Promise<void> {
    const answer = await window.api.saveDocumentBeside(this.filePath, bytes);
    if (answer.ok) this.panel.notice({ text: `The pages were saved as “${fileName(answer.path)}”, next to this file.`, actions: [] });
    else this.panel.notice({ text: answer.error, actions: [] });
  }

  private async answered(answer: DocumentSaveAnswer, written: Uint8Array): Promise<void> {
    if (!answer.ok) {
      const read = answer.code === 'CHANGED' ? await this.panel.read() : null;
      if (read) this.ask(read);
      else this.panel.notice({ text: `Axiboard could not save this file (${answer.error}). Your changes are kept.`, actions: [] });
      // The draft stays: nothing was written.
      return;
    }
    this.pending = false;
    this.panel.notice(null);
    if (answer.copied) await this.onCopy(answer.path, answer.losses);
    else {
      this.base = written;
      this.version = answer.version;
      this.host?.saved();
      this.panel.saved();
    }
    tellUnsaved();
    this.panel.changed();
  }

  /** A copy holds the changes: the original is shown as it is on disk again, and the work goes on in the copy. */
  private async onCopy(copy: string, losses: string[]): Promise<void> {
    const read = await this.panel.read();
    if (read) this.take(read);
    const why = losses.length ? ` ${losses.join('. ')}.` : '';
    await this.panel.show(copy, { text: `Saved as “${fileName(copy)}”, next to the original, which is unchanged. You are now working on the copy.${why}`, actions: [] });
  }
}
