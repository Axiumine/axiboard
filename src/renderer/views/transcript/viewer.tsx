// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The message history viewer (jsonl-viewer.js): the panel that shows a
// session's transcript, opened by "View messages" (showJsonlViewer) and by a
// stopped session (stopped-session). Typed controller over the page's elements
// (the shell's: jsonlViewer, jsonlViewerTitle, jsonlViewerSessionId, jsonlViewerBody,
// through app/shell/state.ts); the entries are drawn by Transcript.tsx. What it
// called by name it imports (R23); the tests replace its own drawing steps
// through viewerSeams.
import type { TranscriptReply } from '../../../common/ipc/p3-answers';
import { messageIn } from '../../../common/unknown-values';
import { mountIsland, unmountIsland } from '../../app/mount';
import { setActiveSession } from '../../app/shell/core';
import { app, el } from '../../app/shell/state';
import { elementOf } from '../../ui/event-target';
import { hideAllViewers } from '../plans/controller';
import { onMessagesShown } from '../project-page/routing';
import { leaveTaskLogView } from '../task-runner/task-runner';
import { createMessageSearch } from './message-search';
import type { MessageSearch } from './message-search';
import { getJsonlSearch, setJsonlSearch } from './jsonl-search';
import { describeEntries } from './entries';
import type { JsonlEntry } from './entries';
import { Transcript } from './Transcript';
import { findCall } from './wanted-call';
import type { WantedCall } from './wanted-call';
import { stoppedPanel } from '../stopped-session/stopped-seam';
import { queryAllInPage, queryInPage } from '../sidebar/owner-document';

export { getJsonlSearch } from './jsonl-search';

/** The part of a session row the viewer reads. */
export interface TranscriptSession {
  sessionId: string;
  name?: string | null;
  aiTitle?: string | null;
  summary?: string | null;
  [key: string]: unknown;
}

/**
 * Test seam: stand-ins for the viewer's own steps (a test's world sets them; null in the app, where the page globals
 * of the same names were these functions, or, for setJsonlBodyMessage, none).
 */
export const viewerSeams: {
  setBodyMessage: ((text: string) => void) | null;
  createSearch: ((viewer: HTMLElement, body: HTMLElement) => MessageSearch) | null;
  renderEntries: ((entries: JsonlEntry[], toolId?: string) => void) | null;
} = { setBodyMessage: null, createSearch: null, renderEntries: null };
let viewRequest = 0;
/** While a call is kept in view: ended by the user's own scrolling, or by another conversation. */
let keeping: AbortController | null = null;

/** A fresh viewer: no search, no request (the page has just loaded, or a test starts over). */
export function resetTranscript(): void {
  setJsonlSearch(null);
  viewRequest = 0;
}

/** The viewer's body, with nothing of React left in it. */
function emptyBody(): void {
  unmountIsland(el('jsonlViewerBody'), { sync: true });
  el('jsonlViewerBody').replaceChildren();
}

/** A line in the viewer's body in place of the entries (loading, nothing found, an error); a page stand-in (setJsonlBodyMessage) is the one used. */
export function setBodyMessage(text: string): void {
  (viewerSeams.setBodyMessage ?? drawBodyMessage)(text);
}

function drawBodyMessage(text: string): void {
  emptyBody();
  mountIsland(el('jsonlViewerBody'), <div className="plans-empty">{text}</div>, { sync: true });
}

/** What the viewer says of a reply that is an error. */
export function showLoadError(error: string): void {
  setBodyMessage('Error loading messages: ' + error);
}

/** Whether the key is the platform's find shortcut. */
function isFindShortcut(event: KeyboardEvent): boolean {
  const mod = /Mac|iPhone|iPad/.test(navigator.platform) ? event.metaKey : event.ctrlKey;
  return mod && !event.altKey && !event.shiftKey && event.key.toLowerCase() === 'f';
}

/** Whether the key is for an editor beside the messages (the session's side panel), which keeps its own find. */
function forEditorBeside(event: KeyboardEvent): boolean {
  const target = elementOf(event.target);
  return !!(target && typeof target.closest === 'function' && target.closest('.cm-editor, .viewer-toolbar, .viewer-panel-editor, .terminal-search-bar') && !el('jsonlViewer').contains(target));
}

/** Find in the messages: the platform's shortcut, while the viewer shows (and not inside an editor beside it). */
export function onJsonlFindKey(event: KeyboardEvent): void {
  if (!isFindShortcut(event) || !el('jsonlViewer').getClientRects().length) return;
  if (forEditorBeside(event)) return;
  event.preventDefault();
  event.stopImmediatePropagation();
  // A factory the page replaced (a test) is the one used.
  const create = viewerSeams.createSearch ?? createMessageSearch;
  const search = getJsonlSearch() ?? create(el('jsonlViewer'), el('jsonlViewerBody'));
  setJsonlSearch(search);
  search.open();
}

/** Bring up the viewer for a session, with nothing in it yet; returns the request for isJsonlViewCurrent. */
export function openJsonlViewer(session: TranscriptSession): number {
  getJsonlSearch()?.close(false);
  keeping?.abort();
  const request = ++viewRequest;
  stoppedPanel.hideStoppedSession();
  leaveTaskLogView();
  // Viewing a transcript is another way of navigating to a session. Keep the
  // sidebar highlight and persisted selection in sync even though the action
  // button stops the session row's normal click handler.
  queryAllInPage('.session-item.active').forEach((el) => el.classList.remove('active'));
  const item = queryInPage(`.session-item[data-session-id="${session.sessionId}"]`);
  if (item) item.classList.add('active');
  setActiveSession(session.sessionId);

  hideAllViewers();
  el('placeholder').style.display = 'none';
  el('terminalArea').style.display = 'none';
  el('jsonlViewer').style.display = 'flex';

  el('jsonlViewerTitle').textContent = session.name || session.aiTitle || session.summary || session.sessionId;
  el('jsonlViewerSessionId').textContent = session.sessionId;
  setBodyMessage('Loading messages…');
  onMessagesShown(session);
  return request;
}

/** Whether the viewer still shows what `request` opened: a slow transcript must not reopen it or replace a newer selection. */
export function isJsonlViewCurrent(request: number, session: { sessionId: string }): boolean {
  return request === viewRequest && app.activeSessionId === session.sessionId && el('jsonlViewer').style.display !== 'none';
}

/** Brings a call into view, again as the pictures of the conversation load and push it away. */
function keepInView(found: Element): void {
  const body = el('jsonlViewerBody');
  const { signal } = (keeping = new AbortController());
  const show = (): void => {
    found.scrollIntoView({ block: 'center' });
  };
  body.addEventListener('load', show, { capture: true, signal });
  for (const type of ['wheel', 'pointerdown', 'keydown']) body.addEventListener(type, () => keeping?.abort(), { signal, passive: true });
  show();
}

/** Whose conversation the viewer shows. */
let shownSession: string | null = null;

/** The whole conversation ("View messages"), at its end or at one of its calls. A stopped session's last messages: stopped-session. */
export async function showJsonlViewer(session: TranscriptSession, call?: WantedCall): Promise<void> {
  const request = openJsonlViewer(session);
  shownSession = session.sessionId;

  let result: TranscriptReply | { error: string | undefined; entries?: never };
  try {
    result = await window.api.readSessionJsonl(session.sessionId);
  } catch (error) {
    result = { error: messageIn(error) };
  }
  if (!isJsonlViewCurrent(request, session)) return;

  if (result.error) {
    showLoadError(result.error);
    getJsonlSearch()?.refresh();
    return;
  }

  const entries = result.entries || [];
  renderEntries(entries, call && findCall(entries, call));

  // The call that was asked for, else the bottom, so the most recent messages are visible
  const found = call && el('jsonlViewerBody').querySelector('.jsonl-tool-found');
  if (found) keepInView(found);
  else el('jsonlViewerBody').scrollTop = el('jsonlViewerBody').scrollHeight;
  getJsonlSearch()?.refresh();
}

/** renderJsonlEntries as the page has it now (a wrapper or a stand-in is the one used). */
export function renderEntries(entries: JsonlEntry[], toolId?: string): void {
  (viewerSeams.renderEntries ?? renderJsonlEntries)(entries, toolId);
}

/** Draw the entries in the viewer, in place of what it shows; the call `toolId` is marked. */
export function renderJsonlEntries(rawEntries: JsonlEntry[], toolId?: string): void {
  emptyBody();
  const views = describeEntries(rawEntries, toolId);
  if (views.length === 0) {
    setBodyMessage('No messages found in this session.');
    return;
  }
  mountIsland(el('jsonlViewerBody'), <Transcript entries={views} sessionId={shownSession} />, { sync: true });
}
