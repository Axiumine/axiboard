// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Closing tabs, with the desktop's questions: a file with unsaved changes asks Save, Don't Save or Cancel; closing all
// says first how many have them.
import { basename } from 'node:path';
import type { Link } from '../../link/link';
import type { Dialogs } from '../../ui/contract';
import { withLf } from '../../ui/line-endings';
import { plainText } from '../../ui/plain-text';
import { openDocument } from './document';
import type { EditorHandle } from './editor';
import { readDraft, type Draft } from './editor-drafts';
import { saveDraft } from './editor-save';
import { refOf, type Tab } from './editor-tabs';
import { saveAs } from './editor-untitled';
import { UNREAD_VERSION } from './use-editor';

export interface Closing {
  readonly link: Link;
  readonly dialogs: Dialogs;
  /** The editor of a tab that was shown; undefined for one not read yet. */
  readonly handle: (path: string) => EditorHandle | undefined;
  readonly isDirty: (tab: Tab) => boolean;
  /** Takes the tabs away. */
  readonly remove: (paths: ReadonlySet<string>) => void;
}

/** The text kept written to its file; asks when the file changed since it began. */
async function writeKept(host: { link: Link; dialogs: Dialogs }, tab: Tab, draft: Draft): Promise<boolean> {
  if (tab.untitled) return (await saveAs(host, tab.path, draft.content)) !== null;
  const ref = refOf(tab);
  const now = await openDocument(host.link, ref).catch(() => null);
  const text = now?.kind === 'text' ? now : null;
  const version = text && withLf(text.content) === withLf(draft.base) ? text.version : UNREAD_VERSION;
  return (await saveDraft(host, ref, { content: draft.content, version, missing: now === null, eolChosen: draft.eolChosen === true })).kind === 'saved';
}

/** Saves what is kept for a file no editor shows. */
async function saveKept(host: { link: Link; dialogs: Dialogs }, tab: Tab): Promise<boolean> {
  const draft = await readDraft(host.link, tab.path);
  if (!draft) return true;
  if (!(await writeKept(host, tab, draft))) return false;
  await host.link.computer('draft-remove', tab.path, { content: draft.content });
  return true;
}

/** Lets the text kept for a file no editor shows go. */
async function dropKept(link: Link, path: string): Promise<void> {
  const draft = await readDraft(link, path);
  await link.computer('draft-remove', path, { content: draft?.base });
}

/** The tab's text written: an untitled one closes once written, so its tab is not made the new file's. */
async function saveTab(closing: Closing, tab: Tab): Promise<boolean> {
  const handle = closing.handle(tab.path);
  if (!handle) return saveKept(closing, tab);
  if (!tab.untitled) return handle.save();
  if ((await saveAs(closing, tab.path, handle.content())) === null) return false;
  handle.discard();
  return true;
}

const CHOICES = [
  { id: 'save', title: 'Save' },
  { id: 'discard', title: "Don't Save", detail: "Your changes will be lost if you don't save them." },
  { id: 'cancel', title: 'Cancel' },
];

/** Whether the tab may go: after Save / Don't Save / Cancel when it has unsaved changes. */
async function mayClose(closing: Closing, tab: Tab): Promise<boolean> {
  if (!closing.isDirty(tab)) return true;
  const choice = await closing.dialogs.pick({ title: `Do you want to save the changes you made to ${plainText(basename(tab.path))}?`, choices: CHOICES, initial: 'save' });
  if (choice === 'save') return saveTab(closing, tab);
  if (choice !== 'discard') return false;
  const handle = closing.handle(tab.path);
  if (handle) handle.discard();
  else await dropKept(closing.link, tab.path);
  return true;
}

/** Closes several, those with unsaved changes first: Cancel stops, and the rest stay. */
export async function closeTabs(closing: Closing, targets: readonly Tab[]): Promise<void> {
  const ordered = [...targets.filter((tab) => closing.isDirty(tab)), ...targets.filter((tab) => !closing.isDirty(tab))];
  for (const tab of ordered) {
    if (!(await mayClose(closing, tab))) return;
    closing.remove(new Set([tab.path]));
  }
}

function unsavedDetail(unsaved: number): string {
  if (!unsaved) return 'No tab has unsaved changes.';
  return `${unsaved} ${unsaved === 1 ? 'tab has' : 'tabs have'} unsaved changes. You are asked about each: Save, Don't Save or Cancel.`;
}

/** Every tab, pinned ones too, after a question that says how many have unsaved changes. */
export async function closeAllTabs(closing: Closing, tabs: readonly Tab[]): Promise<void> {
  const title = tabs.length === 1 ? 'Close the open tab?' : `Close all ${tabs.length} tabs?`;
  const yes = await closing.dialogs.confirm({ title, text: unsavedDetail(tabs.filter((tab) => closing.isDirty(tab)).length), yes: 'Close All' });
  if (yes) await closeTabs(closing, tabs);
}
