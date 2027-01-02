// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The app's end of the protocol of a document's page (shared/src/document-protocol.ts): one DocumentHost per frame.
import { documentMessage } from '../../../shared/src/document-protocol';
import type { DocumentChange, DocumentHostMessage, DocumentPageMessage, DocumentToolbarItem } from '../../../shared/src/document-protocol';

/** The bytes of a document as the page would write them now. */
export interface DocumentBytes {
  bytes: Uint8Array;
  changes: DocumentChange[];
  password?: string | undefined;
}

export interface DocumentHostEvents {
  toolbar: (items: DocumentToolbarItem[]) => void;
  changed: (changed: boolean) => void;
  newFile: (name: string, bytes: Uint8Array) => void;
  link: (url: string) => void;
  saveKey: () => void;
  error: (reason: string, message: string) => void;
}

/** What opens the page: the file as read, and whether it already holds changes that are not saved. */
export interface DocumentInit {
  name: string;
  bytes: Uint8Array;
  password?: string | undefined;
  changed?: boolean;
}

interface Waiting {
  resolve: (bytes: DocumentBytes) => void;
  reject: (error: Error) => void;
}

export class DocumentHost {
  private readonly frame: HTMLIFrameElement;
  private readonly events: DocumentHostEvents;
  private readonly view: Window;
  private readonly waiting = new Map<number, Waiting>();
  private asked = 0;
  private readonly hear = (event: MessageEvent<unknown>): void => {
    // Only this frame is heard: its origin is opaque, there is nothing else to compare.
    if (event.source !== this.frame.contentWindow) return;
    const message = documentMessage(event.data);
    if (message) this.take(message);
  };

  constructor(frame: HTMLIFrameElement, events: DocumentHostEvents) {
    this.frame = frame;
    this.events = events;
    this.view = frame.ownerDocument.defaultView ?? window;
    this.view.addEventListener('message', this.hear);
  }

  /** Once the frame has loaded: the page gets a copy of the bytes. */
  open({ name, bytes, password, changed = false }: DocumentInit): void {
    const copy = bytes.slice().buffer;
    this.send({ type: 'doc:open', name, bytes: copy, lang: navigator.language, author: 'You', changed, ...(password && { password }) }, [copy]);
  }

  /** The document as the page would write it now. */
  bytes(): Promise<DocumentBytes> {
    const id = ++this.asked;
    return new Promise((resolve, reject) => {
      this.waiting.set(id, { resolve, reject });
      this.send({ type: 'doc:save', id });
    });
  }

  command(command: string): void {
    this.send({ type: 'doc:command', command });
  }

  /** The bytes given last are the file now. */
  saved(): void {
    this.send({ type: 'doc:saved' });
  }

  dispose(): void {
    this.view.removeEventListener('message', this.hear);
    for (const { reject } of this.waiting.values()) reject(new Error('The document was closed'));
    this.waiting.clear();
  }

  private send(message: DocumentHostMessage, transfer: Transferable[] = []): void {
    // The sandbox has an opaque origin, so postMessage needs '*': to this exact frame only.
    // nosemgrep: javascript.browser.security.wildcard-postmessage-configuration.wildcard-postmessage-configuration -- an opaque origin has no other target
    this.frame.contentWindow?.postMessage(message, '*', transfer); // eslint-disable-line sonarjs/post-message -- the sandboxed frame has an opaque origin, which no other target reaches
  }

  private answer(id: number, settle: (waiting: Waiting) => void): void {
    const waiting = this.waiting.get(id);
    this.waiting.delete(id);
    if (waiting) settle(waiting);
  }

  private take(message: DocumentPageMessage): void {
    if (message.type === 'doc:bytes') this.answer(message.id, (w) => w.resolve({ bytes: new Uint8Array(message.bytes), changes: message.changes, password: message.password }));
    else if (message.type === 'doc:bytes-failed') this.answer(message.id, (w) => w.reject(new Error(message.message)));
    else this.tell(message);
  }

  private tell(message: Exclude<DocumentPageMessage, { type: 'doc:bytes' | 'doc:bytes-failed' }>): void {
    const { events } = this;
    if (message.type === 'doc:toolbar') events.toolbar(message.items);
    else if (message.type === 'doc:changed') events.changed(message.changed);
    else if (message.type === 'doc:new-file') events.newFile(message.name, new Uint8Array(message.bytes));
    else if (message.type === 'doc:link') events.link(message.url);
    else if (message.type === 'doc:save-key') events.saveKey();
    else if (message.type === 'doc:error') events.error(message.reason, message.message);
  }
}
