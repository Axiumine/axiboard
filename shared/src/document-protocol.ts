// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an editor of documents and the app that shows it say to each other, by postMessage. The editor is a page of its
// own, sandboxed, with no network and no window.api: bytes go in and out, Axiboard draws the toolbar from what the page
// lists, and saving is the app's. One protocol for every format, and for the phone, which hosts the same pages.

/** One button of the toolbar, as the page lists it. Buttons of another `group` are set apart by a line. */
interface DocumentToolbarItem {
  id: string;
  title: string;
  group: number;
  /** A name the host knows (document-icons.ts); with none, `text` is shown. */
  icon?: string;
  text?: string;
  /** Present for a button that stays down while its tool is on. */
  pressed?: boolean;
  disabled?: boolean;
  /** A list to choose from instead of a button, and what is chosen in it. Its command is `id:value`. */
  options?: { value: string; label: string }[];
  value?: string;
}

/** What the user did to a document, as the check of losses takes it: the words are the format's own. */
// `content` is the text of a document; `comments`, `review` (a change accepted or rejected) and `links` say what of it the
// user may have taken away.
type DocumentChange = 'annotations' | 'form' | 'pages' | 'content' | 'comments' | 'review' | 'links';

type DocumentHostMessage =
  | { type: 'doc:open'; name: string; bytes: ArrayBuffer; lang: string; author: string; password?: string; changed?: boolean }
  | { type: 'doc:save'; id: number }
  | { type: 'doc:command'; command: string }
  /** The bytes of the last save are the file now. */
  | { type: 'doc:saved' };

type DocumentPageMessage =
  | { type: 'doc:toolbar'; items: DocumentToolbarItem[] }
  | { type: 'doc:changed'; changed: boolean }
  | { type: 'doc:bytes'; id: number; bytes: ArrayBuffer; changes: DocumentChange[]; password?: string }
  | { type: 'doc:bytes-failed'; id: number; message: string }
  /** A file the page made beside this one (pages taken out), to be written as a new one. */
  | { type: 'doc:new-file'; name: string; bytes: ArrayBuffer }
  | { type: 'doc:link'; url: string }
  /** Cmd/Ctrl+S pressed inside the page. */
  | { type: 'doc:save-key' }
  | { type: 'doc:password-needed' }
  | { type: 'doc:error'; reason: 'damaged' | 'unsupported' | 'failed'; message: string };

const PAGE_TYPES: ReadonlySet<string> = new Set(['doc:toolbar', 'doc:changed', 'doc:bytes', 'doc:bytes-failed', 'doc:new-file', 'doc:link', 'doc:save-key', 'doc:password-needed', 'doc:error']);

/** The message of a page in what a window heard, or null: a document's page is not trusted with anything else. */
function documentMessage(data: unknown): DocumentPageMessage | null {
  if (typeof data !== 'object' || data === null) return null;
  const type = (data as { type?: unknown }).type;
  return typeof type === 'string' && PAGE_TYPES.has(type) ? (data as DocumentPageMessage) : null;
}

export type { DocumentToolbarItem, DocumentChange, DocumentHostMessage, DocumentPageMessage };
export { documentMessage };
