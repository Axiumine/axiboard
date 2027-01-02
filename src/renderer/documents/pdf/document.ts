// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opening the PDF the app gave, and reading it again after a write.
import type { DocumentHandle } from '@embedpdf/engine';
import { post } from '../page/channel';
import { openPdf } from './engine';
import type { Store } from './state';

/** The annotations, the fields and the pages as they are now. */
export async function refresh(store: Store): Promise<void> {
  const { handle } = store.get();
  if (!handle) return;
  const [{ pages }, { annotations }, forms] = await Promise.all([handle.pages.list(), handle.annotations.list(), handle.forms.list()]);
  store.set({ pages, annotations, forms, current: Math.min(store.get().current, pages.length - 1) });
}

async function ready(store: Store, handle: DocumentHandle): Promise<void> {
  const flags = handle.security.state.permissions.flags;
  const { signatures } = await handle.signatures.list();
  store.set({
    handle,
    signed: signatures.some((signature) => signature.signed),
    rights: { annotate: flags?.modifyAnnotations ?? true, fill: flags?.fillForms ?? true, assemble: flags?.assemble ?? true },
  });
  await refresh(store);
  store.set({ status: 'ready' });
}

const failed = (store: Store, err: unknown): void => {
  store.set({ status: 'failed' });
  post({ type: 'doc:error', reason: 'damaged', message: err instanceof Error ? err.message : String(err) });
};

export class PdfFile {
  private handle: DocumentHandle | null = null;
  private readonly store: Store;
  password: string | undefined;

  constructor(store: Store) {
    this.store = store;
  }

  async open(bytes: Uint8Array, author: string, password: string | undefined): Promise<void> {
    try {
      await this.handle?.close();
      this.handle = await openPdf(bytes, author);
      if (!this.handle.security.state.access.required) {
        await ready(this.store, this.handle);
        return;
      }
      if (password) await this.unlock(password);
      else this.askPassword(false);
    } catch (err) {
      failed(this.store, err);
    }
  }

  async unlock(password: string): Promise<void> {
    if (!this.handle) return;
    try {
      await this.handle.security.unlock({ password });
    } catch {
      this.askPassword(true);
      return;
    }
    this.password = password;
    await ready(this.store, this.handle).catch((err: unknown) => failed(this.store, err));
  }

  /** The file as it would be written: the changes appended to what was read. */
  async bytes(): Promise<Uint8Array> {
    if (!this.handle) throw new Error('The document is not open');
    this.store.taking();
    return this.handle.download({ mode: 'incremental' });
  }

  private askPassword(wrong: boolean): void {
    this.store.set({ status: 'password', wrongPassword: wrong });
    post({ type: 'doc:password-needed' });
  }
}
