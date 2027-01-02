// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that is not running: its messages, and Resume (stopped-session.js).
// A click on a session (selectSession) opens its terminal when it runs. When it
// is stopped or archived nothing starts: the message viewer (views/transcript)
// shows its last messages, with a bar under them to resume it, resume it with
// options or fork it, as the phone's session page does. "View messages" is the
// same viewer with the whole conversation, and without the bar.
//
// At the top of the messages, with more before them, a button floats over the
// bar, where there is room to slide up from it: a click loads 10, and held and
// slid up it goes through the choices (earlier-messages.js, shared with the phone).
//
// Typed controller over the markup of index.html (#stopped-session and its
// buttons), which it only shows, hides and fills. It imports (R23) what it
// called by name: earlierChoices, earlierChoiceAt, earlierLabel
// (earlier-messages), unarchiveSession, clearNotifications and the app's state
// (app/shell), showResumeSessionDialog (dialogs), forkSessionInPlace
// (projects), cliCanFork (utils) and openSession (its chain: a project window
// wraps it, the sidebar's reveal is at its base).
import type { OtherCli } from '../../../../shared/src/other-cli';
import { earlierChoiceAt, earlierChoices as sharedEarlierChoices, earlierLabel } from '../../../../shared/src/earlier-messages';
import { clearNotifications } from '../../app/shell/activity';
import { replaceable } from '../../app/shell/replaceable';
import { openSession, unarchiveSession } from '../../app/shell/open-session';
import { app, el, openSessions, sessionMap } from '../../app/shell/state';
import { showSession } from '../../terminal/terminal-manager';
import { cliCanFork } from '../../ui/utils';
import { showResumeSessionDialog } from '../dialogs/dialogs';
import type { LaunchSession } from '../dialogs/session-launch';
import { isOverviewUnsaved, leaveOverview } from '../overview/edit/leave';
import { forkSessionInPlace } from '../projects/menus-items';
import type { JsonlEntry } from '../transcript/entries';
import { getJsonlSearch, isJsonlViewCurrent, openJsonlViewer, renderEntries, setBodyMessage } from '../transcript/viewer';
import { keepPlace, stayAtEnd } from '../transcript/keep-place';
import type { TranscriptSession } from '../transcript/viewer';
import type { SessionReadAnswer } from '../../../common/ipc/types';
import { present } from '../../../common/present';
import { messageIn, saidBy } from '../../../common/unknown-values';

export interface StoppedSession extends TranscriptSession {
  type?: string;
  archived?: number | boolean;
  runtime?: string;
  /** The CLI the user added that this terminal runs. */
  otherCli?: OtherCli;
}

/** The entries of a first look, as on the phone (useTranscript.ts). */
const STOPPED_FIRST_ENTRIES = 500;
/** This close to the top of the messages, the button shows. */
const STOPPED_TOP_PX = 120;

interface Press {
  from: number;
  up: number;
  count: number | null;
}

interface StoppedView {
  session: StoppedSession;
  request: number;
  entries: JsonlEntry[];
  before: number;
  earlier: number;
  choice: number;
  press: Press | null;
  loading: boolean;
  resuming: boolean;
  running: boolean;
  error: string;
}

interface OpenResult {
  error?: string;
}
/** A transcript read that failed, as an answer: with the message of the failure, when it has one. */
function readFailure(err: unknown): SessionReadAnswer {
  const error = messageIn(err);
  return error === undefined ? {} : { error };
}

// Every member of an entry is optional, so any value can be read as one (a string holds none); a null line cannot.
const isEntry = (value: unknown): value is JsonlEntry => value !== null && value !== undefined;
type ResumeOptions = Record<string, unknown>;

/** What the viewer shows, or null when it shows no stopped session. A new one for each: what is still on its way for an older one is dropped. */
let stoppedView: StoppedView | null = null;
/** The sessions last shown this way, so a project's Session tab can bring one back. */
let stoppedShown = new Set<string>();
let sessionSelection = 0;
let stoppedBound = false;

/** Start over: nothing shown, nothing bound (a new page, or a test). */
export function resetStoppedSession(): void {
  stoppedView = null;
  stoppedShown = new Set();
  sessionSelection = 0;
  stoppedBound = false;
}

const stoppedEl = (id: string): HTMLElement => present(document.getElementById(id), id);
const button = (id: string): HTMLButtonElement => present(document.querySelector<HTMLButtonElement>(`#${id}`), id);
// The dialog reads projectPath too, which a session of the lists has: a method takes this view's narrower shape.
const resumeDialog: { show(session: StoppedSession, resume: typeof resumeStoppedSession): unknown } = {
  show: (session: LaunchSession, resume) => showResumeSessionDialog(session, resume),
};

// ---- What a click does ----

/** Whether a session runs: its terminal is here, or main says so (it may have none here yet, and activePtyIds can be seconds old). */
export async function isSessionLive(sessionId: string): Promise<boolean> {
  const entry = openSessions.get(sessionId) as { closed?: boolean } | undefined;
  if (entry && !entry.closed) return true;
  try {
    return (await window.api.getActiveSessions()).includes(sessionId);
  } catch (err) {
    console.warn('[sessions] Could not ask which sessions run:', err);
    return app.activePtyIds.has(sessionId);
  }
}

/** A CLI the user added that ended by itself: its terminal is here still, with the reason. */
const hasEndedCli = (session: StoppedSession): boolean => !!session.otherCli && !!(openSessions.get(session.sessionId) as { closed?: boolean } | undefined)?.closed;

/** selectSession itself, without the wrappers. */
async function selectSessionNow(session: StoppedSession): Promise<void> {
  if (isOverviewUnsaved() && !(await leaveOverview())) return;
  const selection = ++sessionSelection;
  // It has no messages to show: its terminal stays as it is, and the click starts nothing, as for the known CLIs.
  if (hasEndedCli(session)) {
    showSession(session.sessionId);
    return;
  }
  const opens = session.type === 'terminal' || (!session.archived && (await isSessionLive(session.sessionId)));
  // Another one was picked while main answered.
  if (selection !== sessionSelection) return;
  if (opens) {
    stoppedShown.delete(session.sessionId);
    await openSession(session);
  } else {
    await showStoppedSession(session);
  }
}

type SelectSessionFn = (session: StoppedSession) => Promise<void>;

// A project window sends every pick to the main window (project-window.ts wraps the chain, as
// project-window.js replaced the page global): callers go through the chain.
const selectSessionChain = replaceable<SelectSessionFn>(selectSessionNow);

/**
 * A session was picked (its row, a search result, its notification): a running
 * one opens, a stopped or archived one shows its messages and does not start.
 * A plain terminal has none, and opens; one whose CLI ended is shown as it is. Goes through the wrappers (wrapSelectSession).
 */
export function selectSession(session: StoppedSession): Promise<void> {
  return selectSessionChain.call(session);
}

/** From now on every selectSession goes through `wrap(current)`. */
export function wrapSelectSession(wrap: (current: SelectSessionFn) => SelectSessionFn): void {
  selectSessionChain.wrap(wrap);
}

/** Whether a session was last shown by its messages, and has not run since. */
export function stoppedSessionShown(sessionId: string): boolean {
  const entry = openSessions.get(sessionId) as { closed?: boolean } | undefined;
  return stoppedShown.has(sessionId) && (!entry || !!entry.closed);
}

// ---- The panel ----

export async function showStoppedSession(session: StoppedSession): Promise<void> {
  bindStoppedSession();
  const request = openJsonlViewer(session);
  const view: StoppedView = {
    session,
    request,
    entries: [],
    before: 0,
    earlier: 0,
    choice: 0,
    press: null,
    loading: false,
    resuming: false,
    running: false,
    error: '',
  };
  stoppedView = view;
  stoppedShown.add(session.sessionId);
  clearNotifications(session.sessionId);
  paintStoppedSession();

  let answer: SessionReadAnswer | null | undefined;
  try {
    answer = await window.api.readSessionEnd(session.sessionId, STOPPED_FIRST_ENTRIES);
  } catch (err) {
    answer = readFailure(err);
  }
  if (isStoppedViewCurrent(view)) await showEnd(view, present(answer, 'answer of the transcript'));
}

/** The last messages, as soon as they are read. */
async function showEnd(view: StoppedView, result: SessionReadAnswer): Promise<void> {
  // One that never wrote its transcript has no messages; it can still be resumed.
  if (result.error && result.error !== 'Session not found in cache') {
    setBodyMessage('Error loading messages: ' + result.error);
    getJsonlSearch()?.refresh();
    return;
  }
  view.entries = (result.entries || []).filter(isEntry);
  view.before = result.before || 0;
  view.earlier = result.earlier || 0;
  renderEntries(view.entries);
  stayAtEnd(el('jsonlViewerBody'));
  getJsonlSearch()?.refresh();
  paintStoppedSession();
  if (!result.error && result.before === undefined) await findPlace(view, result);
}

/** How many messages come before the ones on screen: it is counted once they are there, as it can take the whole file. */
async function findPlace(view: StoppedView, { cursor, shown, messages }: SessionReadAnswer): Promise<void> {
  const place = await window.api.readSessionPlace(view.session.sessionId, cursor, shown, messages).catch(readFailure);
  if (!isStoppedViewCurrent(view) || !place || place.error) return;
  view.before = place.before || 0;
  view.earlier = place.earlier || 0;
  paintStoppedSession();
}

function isStoppedViewCurrent(view: StoppedView): boolean {
  return view === stoppedView && isJsonlViewCurrent(view.request, view.session);
}

/** The viewer is about to show something else (openJsonlViewer). */
export function hideStoppedSession(): void {
  stoppedView = null;
  paintStoppedSession();
}

/** Which sessions run was read again (app/shell/running.ts): one started elsewhere, the phone say, can be opened. */
export function syncStoppedSession(): void {
  if (!stoppedView) return;
  stoppedView.running = app.activePtyIds.has(stoppedView.session.sessionId);
  paintStoppedSession();
}

/** The session as the lists have it now (renamed, taken out of the archive). */
function stoppedSessionNow(): StoppedSession {
  const view = present(stoppedView, 'stopped session');
  return (sessionMap().get(view.session.sessionId) as StoppedSession | undefined) || view.session;
}

/** What the panel says of a stopped session, and what its resume button does. */
function stoppedWords(session: StoppedSession, view: StoppedView): { state: string; resume: string } {
  if (session.archived) return { state: 'Archived', resume: 'Unarchive & resume' };
  return view.running ? { state: 'Open', resume: 'Open' } : { state: 'Closed', resume: 'Resume' };
}

function paintStoppedSession(): void {
  stoppedEl('stopped-session').hidden = !stoppedView;
  paintLoadEarlier();
  if (!stoppedView) return;
  const { running, resuming, error } = stoppedView;
  const session = stoppedSessionNow();
  const archived = !!session.archived;
  const words = stoppedWords(session, stoppedView);
  stoppedEl('stopped-state').textContent = words.state;
  stoppedEl('stopped-error').textContent = error;
  const resume = button('stopped-resume');
  resume.textContent = words.resume;
  resume.disabled = resuming;
  const options = button('stopped-options');
  options.hidden = running && !archived;
  options.disabled = resuming;
  const fork = button('stopped-fork');
  fork.hidden = !cliCanFork(session.runtime);
  fork.disabled = resuming;
}

/** Start the session, out of the archive first: the button said so, so nothing is asked. */
export async function resumeStoppedSession(session: StoppedSession, options?: ResumeOptions): Promise<void> {
  const view = stoppedView;
  if (!view || view.resuming) return;
  view.resuming = true;
  view.error = '';
  paintStoppedSession();
  try {
    if (session.archived && !(await unarchiveSession(session))) return;
    // Ends with showSession, which takes the viewer's place. A failure stays here, and is said here.
    const result = (await openSession(session, options, { showFailure: false })) as OpenResult | undefined;
    if (result?.error) view.error = result.error;
    else stoppedShown.delete(session.sessionId);
  } catch (err) {
    console.warn(`[sessions] Could not resume the session ${session.sessionId}:`, err);
    view.error = saidBy(err);
  } finally {
    view.resuming = false;
    if (view === stoppedView) paintStoppedSession();
  }
}

// ---- Earlier messages ----

/** Put the `count` messages before the ones shown above them; what is on screen stays where it is. */
export async function loadEarlierMessages(count: number): Promise<void> {
  const view = stoppedView;
  if (!view || view.loading || !view.earlier) return;
  view.loading = true;
  view.error = '';
  paintStoppedSession();
  let answer: SessionReadAnswer | null | undefined;
  try {
    answer = await window.api.readSessionBefore(view.session.sessionId, view.before, count);
  } catch (err) {
    answer = readFailure(err);
  }
  view.loading = false;
  if (!isStoppedViewCurrent(view)) return;
  const result = present(answer, 'answer of the transcript');
  if (result.error) {
    view.error = result.error;
  } else {
    view.entries = [...present(result.entries, 'earlier entries').filter(isEntry), ...view.entries];
    view.before = Number(result.before);
    view.earlier = Number(result.earlier);
    view.choice = 0;
    // All of them again: a tool call now above may have its result further down.
    const keep = keepPlace(el('jsonlViewerBody'));
    renderEntries(view.entries);
    keep();
    getJsonlSearch()?.refresh();
  }
  paintStoppedSession();
}

const earlierChoices = (earlier: number): number[] => sharedEarlierChoices(earlier);

/** The view whose button that loads earlier messages is on screen: null when there is none. */
function earlierOffered(): StoppedView | null {
  const view = stoppedView;
  const offered = !!view && view.earlier > 0 && (view.loading || !!view.press || el('jsonlViewerBody').scrollTop < STOPPED_TOP_PX);
  return offered ? view : null;
}

/** What that button says: of the `count` messages it would load, null while a press would load none. */
function earlierText(view: StoppedView, count: number | null): string {
  if (view.loading) return 'Loading…';
  return count === null ? 'Release to cancel' : earlierLabel(count);
}

function paintLoadEarlier(): void {
  const view = earlierOffered();
  stoppedEl('load-earlier').hidden = !view;
  const bubble = stoppedEl('load-earlier-bubble');
  bubble.hidden = !view?.press;
  if (!view) return;
  const { press } = view;
  const choices = earlierChoices(view.earlier);
  const count = press ? press.count : present(choices[Math.min(view.choice, choices.length - 1)], 'choice of earlier messages');
  button('load-earlier-btn').disabled = view.loading;
  stoppedEl('load-earlier-label').textContent = earlierText(view, count);
  if (!press) return;
  bubble.textContent = count === null ? '×' : String(count);
  bubble.style.transform = `translate(-50%, ${Math.min(0, -press.up)}px)`;
}

function bindStoppedSession(): void {
  if (stoppedBound) return;
  stoppedBound = true;
  stoppedEl('stopped-resume').addEventListener('click', () => {
    if (stoppedView) void resumeStoppedSession(stoppedSessionNow());
  });
  stoppedEl('stopped-options').addEventListener('click', () => {
    if (stoppedView) resumeDialog.show(stoppedSessionNow(), resumeStoppedSession);
  });
  stoppedEl('stopped-fork').addEventListener('click', () => {
    if (stoppedView) forkSessionInPlace(stoppedSessionNow());
  });
  el('jsonlViewerBody').addEventListener('scroll', paintLoadEarlier);
  bindLoadEarlier(stoppedEl('load-earlier-btn'));
}

function endPress(): void {
  if (!stoppedView?.press) return;
  stoppedView.press = null;
  paintLoadEarlier();
}

/** The arrows choose how many earlier messages to load; Escape lets go of a press. */
function onEarlierKey(event: KeyboardEvent): void {
  if (!stoppedView) return;
  if (event.key === 'Escape' && stoppedView.press) {
    endPress();
  } else if (event.key === 'ArrowUp' || event.key === 'ArrowDown') {
    const last = earlierChoices(stoppedView.earlier).length - 1;
    stoppedView.choice = Math.max(0, Math.min(stoppedView.choice + (event.key === 'ArrowUp' ? 1 : -1), last));
    paintLoadEarlier();
  } else {
    return;
  }
  event.preventDefault();
  event.stopPropagation();
}

function bindLoadEarlier(target: HTMLElement): void {
  const movePress = (event: MouseEvent): void => {
    const { press, earlier } = present(stoppedView, 'stopped session');
    const held = present(press, 'press');
    held.up = held.from - event.clientY;
    held.count = earlierChoiceAt(earlierChoices(earlier), held.up);
    paintLoadEarlier();
  };
  target.addEventListener('pointerdown', (event) => {
    if (event.button !== 0 || !stoppedView || stoppedView.loading) return;
    // The pointer stays the button's wherever it goes.
    target.setPointerCapture(event.pointerId);
    stoppedView.choice = 0;
    stoppedView.press = { from: event.clientY, up: 0, count: null };
    movePress(event);
  });
  target.addEventListener('pointermove', (event) => {
    if (stoppedView?.press) movePress(event);
  });
  target.addEventListener('pointerup', (event) => {
    if (!stoppedView?.press) return;
    movePress(event);
    const { count } = stoppedView.press;
    endPress();
    if (count) void loadEarlierMessages(count);
  });
  target.addEventListener('pointercancel', endPress);
  target.addEventListener('lostpointercapture', endPress);
  // Enter and Space make a click with no detail; a pointer's click has already loaded.
  target.addEventListener('click', (event) => {
    if (event.detail !== 0 || !stoppedView) return;
    const choices = earlierChoices(stoppedView.earlier);
    const chosen = choices[Math.min(stoppedView.choice, choices.length - 1)];
    if (chosen !== undefined) void loadEarlierMessages(chosen);
  });
  target.addEventListener('keydown', onEarlierKey);
}
