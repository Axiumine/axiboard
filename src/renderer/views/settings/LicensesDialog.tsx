// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The licences of the app and of what it ships (licenses-dialog.js): the list
// on the left, the text of the one picked on the right. Settings (About &
// licenses) and the app menu (Licenses…) open it. Their text is only ever
// shown as text.
import * as React from 'react';
import { OverlayPortal } from '../../ui/overlay-target';
import { activeElementInPage, listenOnBothWindows } from '../sidebar/owner-document';
import type { LicenseDocument } from '../../../common/ipc/settings-answers';
import { htmlElement } from '../../ui/html-element';

type Doc = LicenseDocument;
const api = () => window.api;

type Snap = { open: false } | { open: true; documents: Doc[]; version: string; picked: string | null; text: string; seq: number };

/** The dialog's state; `open()` is openLicensesDialog. */
export class LicensesStore {
  snap: Snap = { open: false };
  private opened = false;
  private opener: Partial<Pick<HTMLElement, 'focus'>> | null | undefined = null;
  private readonly listeners = new Set<() => void>();
  subscribe = (l: () => void) => {
    this.listeners.add(l);
    return () => {
      this.listeners.delete(l);
    };
  };
  get = () => this.snap;
  private set(next: Snap) {
    this.snap = next;
    for (const l of [...this.listeners]) l();
  }
  // Stops the Escape listener (on this document and the sidebar window's), while open.
  private stopKeys: (() => void) | null = null;
  private readonly onKey = (e: KeyboardEvent) => {
    if (e.key !== 'Escape') return;
    e.preventDefault();
    e.stopPropagation();
    this.close();
  };

  open = async (): Promise<void> => {
    if (this.opened) return;
    this.opened = true;
    this.opener = htmlElement(activeElementInPage());
    let documents: Doc[];
    let version: string;
    try {
      [documents, version] = await Promise.all([api().licenseDocuments.list(), api().getAppVersion()]);
    } catch {
      this.opened = false;
      return;
    }
    this.stopKeys?.();
    this.stopKeys = listenOnBothWindows('document', 'keydown', this.onKey, { capture: true });
    this.set({ open: true, documents, version, picked: null, text: '', seq: 0 });
    const first = documents.find((doc) => doc.kind === 'text');
    if (first) void this.pick(first);
  };

  private show(text: string) {
    if (this.snap.open) this.set({ ...this.snap, text, seq: this.snap.seq + 1 });
  }

  async pick(doc: Doc): Promise<void> {
    if (doc.kind === 'page') {
      const result = await api().licenseDocuments.open(doc.id);
      if (result.error) this.show(result.error);
      return;
    }
    if (this.snap.open) this.set({ ...this.snap, picked: doc.id });
    const result = await api().licenseDocuments.read(doc.id);
    if (this.snap.open && this.snap.picked === doc.id) this.show(result.error || result.text || '');
  }

  close = (): void => {
    this.set({ open: false });
    this.stopKeys?.();
    this.stopKeys = null;
    this.opened = false;
    // What had the focus may be nothing that can take it back.
    if (this.opener?.focus) this.opener.focus();
  };
}

export function LicensesDialog({ store }: Readonly<{ store: LicensesStore }>): React.ReactElement | null {
  const snap = React.useSyncExternalStore(store.subscribe, store.get);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const textRef = React.useRef<HTMLPreElement>(null);
  const isOpen = snap.open;
  React.useLayoutEffect(() => {
    if (isOpen) closeRef.current?.focus();
  }, [isOpen]);
  React.useLayoutEffect(() => {
    if (textRef.current) textRef.current.scrollTop = 0;
  }, [snap]);
  if (!snap.open) return null;
  return (
    <OverlayPortal kind="dialog">
      <div className="new-session-overlay" data-react-owned="">
        <div className="licenses-dialog" role="dialog" aria-modal="true" aria-label="Licenses">
          <div className="licenses-head">
            <h3 className="licenses-title">Licenses</h3>
            <span className="licenses-version">{`Axiboard v${snap.version}`}</span>
            <button className="settings-check-updates-btn licenses-close" type="button" ref={closeRef} onClick={store.close}>
              Close
            </button>
          </div>
          <div className="licenses-body">
            <div className="licenses-list">
              {snap.documents.map((doc) => (
                <button
                  key={doc.id}
                  className="licenses-item"
                  type="button"
                  aria-current={snap.picked === doc.id}
                  title={doc.kind === 'page' ? 'Opens outside the app' : undefined}
                  onClick={() => {
                    void store.pick(doc);
                  }}
                >
                  {doc.kind === 'page' ? `${doc.title} ↗` : doc.title}
                </button>
              ))}
            </div>
            <pre className="licenses-text" tabIndex={0} ref={textRef}>
              {snap.text}
            </pre>
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
