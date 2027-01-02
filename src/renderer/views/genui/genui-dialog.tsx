// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Generative UI dialog: the interface an agent showed through the MCP tool
// show_ui, rendered over the app. The terminal prints only its link
// (axiboard-ui://<id>); a click on it (terminal/genui-links.ts) and the Chat's
// card open it here. Given a source it renders that at once; given an id alone
// it loads the saved record. A @ToAssistant action is typed into the session
// the dialog was opened from, falling back to the session that made the record.
import * as React from 'react';
import { GenUiView } from '../../genui/GenUiView';
import { OverlayPortal } from '../../ui/overlay-target';
import { activeElementInPage, listenOnBothWindows } from '../sidebar/owner-document';
import { askInDialog, sendChecked } from '../chat/prompt-waiting';
import type { GenUiRecord } from '../../../common/genui-types';
import { openGenUiDialog, setGenUiOpener } from './open';
import type { OpenGenUiOptions } from './open';
import { narrowed } from '../../../common/narrow';
import { fieldsIn } from '../../../common/unknown-values';

export { openGenUiDialog };
export type { OpenGenUiOptions };

type GenUiApi = { getGenUi(id: string): Promise<GenUiRecord | null>; writeClipboard(text: string): unknown };
const api = (): GenUiApi => window.api;

type Snap =
  | { open: false }
  | {
      open: true;
      title: string;
      status: 'loading' | 'ready' | 'missing';
      source: string;
      sessionId: string | null;
      copied: boolean;
      /** Bumped at each open: a view of another interface starts afresh. */
      seq: number;
    };

type OpenSnap = Extract<Snap, { open: true }>;

const isOpenSnap = (snap: unknown): snap is OpenSnap => fieldsIn(snap).open === true;

/** The dialog's state; `open()` is openGenUiDialog. */
export class GenUiStore {
  snap: Snap = { open: false };
  private seq = 0;
  private opener: (Element & { focus?(): void }) | null = null;
  private copyTimer: number | null = null;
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

  open = (opts: OpenGenUiOptions): void => {
    const seq = ++this.seq;
    if (!this.snap.open) {
      this.opener = activeElementInPage();
      this.stopKeys?.();
      this.stopKeys = listenOnBothWindows('document', 'keydown', this.onKey, { capture: true });
    }
    const title = opts.title ?? '';
    if (typeof opts.source === 'string') {
      this.set({ open: true, title: title || 'Interface', status: 'ready', source: opts.source, sessionId: opts.sessionId, copied: false, seq });
      return;
    }
    const id = opts.id;
    if (!id) {
      this.set({ open: true, title: title || 'Interface', status: 'missing', source: '', sessionId: opts.sessionId, copied: false, seq });
      return;
    }
    this.set({ open: true, title, status: 'loading', source: '', sessionId: opts.sessionId, copied: false, seq });
    void this.load(id, opts, seq);
  };

  private async load(id: string, opts: OpenGenUiOptions, seq: number): Promise<void> {
    let record: GenUiRecord | null;
    try {
      record = await api().getGenUi(id);
    } catch {
      record = null;
    }
    if (seq !== this.seq || !this.snap.open) return;
    if (!record) {
      this.set({ ...this.snap, status: 'missing', title: opts.title || 'Interface' });
      return;
    }
    this.set({
      ...this.snap,
      status: 'ready',
      title: opts.title || record.title,
      source: record.source,
      sessionId: opts.sessionId || record.sessionId || null,
    });
  }

  /** Types an action's message into the session. */
  send = (text: string): void => {
    const sessionId = this.snap.open ? this.snap.sessionId : null;
    if (!sessionId || !text) return;
    // This dialog is over the session's Chat, where the question would be.
    void sendChecked(sessionId, text, askInDialog).catch(() => {});
  };

  copy = async (): Promise<void> => {
    if (!this.snap.open || this.snap.status !== 'ready') return;
    try {
      await api().writeClipboard(this.snap.source);
    } catch {
      return;
    }
    if (!this.isShown()) return;
    this.set({ ...this.snap, copied: true });
    if (this.copyTimer !== null) window.clearTimeout(this.copyTimer);
    this.copyTimer = window.setTimeout(() => {
      this.copyTimer = null;
      // close() clears this timer, so the dialog is open here.
      this.set({ ...narrowed(this.snap, isOpenSnap, 'an open dialog'), copied: false });
    }, 1500);
  };

  /** Whether the dialog is open now: asked through a call, as it may close while the clipboard is written. */
  private isShown(): boolean {
    return this.snap.open;
  }

  close = (): void => {
    this.seq++;
    this.set({ open: false });
    this.stopKeys?.();
    this.stopKeys = null;
    if (this.copyTimer !== null) {
      window.clearTimeout(this.copyTimer);
      this.copyTimer = null;
    }
    const opener = this.opener;
    this.opener = null;
    if (opener && opener.focus) opener.focus();
  };
}

/** The one dialog of the page (its host is mounted by views/genui/island.tsx). */
export const genUiStore = new GenUiStore();

// What open.ts's openGenUiDialog calls, once this module is loaded (the page's islands load it).
setGenUiOpener((opts) => genUiStore.open(opts));

export function GenUiDialog({ store = genUiStore }: Readonly<{ store?: GenUiStore }>): React.ReactElement | null {
  const snap = React.useSyncExternalStore(store.subscribe, store.get);
  const closeRef = React.useRef<HTMLButtonElement>(null);
  const isOpen = snap.open;
  React.useLayoutEffect(() => {
    if (isOpen) closeRef.current?.focus();
  }, [isOpen]);
  if (!snap.open) return null;
  return (
    <OverlayPortal kind="dialog">
      <div
        className="genui-overlay"
        data-react-owned=""
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) store.close();
        }}
      >
        <div className="genui-dialog" role="dialog" aria-modal="true" aria-label={snap.title || 'Interface'}>
          <div className="genui-head">
            <h3 className="genui-title">{snap.title}</h3>
            <button
              className="settings-check-updates-btn genui-copy"
              type="button"
              disabled={snap.status !== 'ready'}
              onClick={() => {
                void store.copy();
              }}
            >
              {snap.copied ? 'Copied' : 'Copy source'}
            </button>
            <button className="settings-check-updates-btn genui-close" type="button" ref={closeRef} onClick={store.close}>
              Close
            </button>
          </div>
          <div className="genui-body">
            {snap.status === 'loading' && <p className="genui-note">Loading…</p>}
            {snap.status === 'missing' && <p className="genui-note">This interface is no longer available.</p>}
            {snap.status === 'ready' && <GenUiView key={snap.seq} source={snap.source} onSend={store.send} />}
          </div>
        </div>
      </div>
    </OverlayPortal>
  );
}
