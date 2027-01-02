// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the escape sequences in a session's output say of it: its title, its
// progress reports, its notices and its status records. Each is read where it
// was written: a question asked after some work, in the same piece of output,
// is asked still.

import type { OtherCli } from '../../../shared/src/other-cli';
import { oscSequences, type CliStateSession, type LiveStatus, type StatusEvent, type StatusReport, type TaskReport } from '../cli-state';
import { noteTask, type BackgroundSession } from '../background-tasks';
import { sayAwaiting } from '../session-awaiting';
import { present } from '../../common/present';

export interface SignalHarness {
  parseStatusReport?(payload: string): StatusReport | null;
  /** A record of what the CLI runs in the background, or null. */
  parseTaskReport?(payload: string): TaskReport | null;
  statusId?: (id: string | null | undefined) => unknown;
  parseTitleState(title: string): string | null;
  titleFromTerminal?(title: string): string | null;
  isOwnTitle?(title: string): boolean;
  classifyNotification(message: string, title?: string): string | null;
  /** What the CLI says of the session outside its terminal (the registry of Claude's sessions), or null. */
  liveStatus?(account: string | undefined, sessionId: string): LiveStatus | null;
}

export interface SignalSession extends CliStateSession, BackgroundSession {
  realSessionId?: string | null;
  opencode?: { openCodeId: string } | null;
  pendingLaunch?: { tag?: string | null } | null;
  _titleBusy?: boolean;
  /** The last progress report says that the CLI runs (OSC 9;4;1, 2 or 3), until one ends it (OSC 9;4;0). */
  _progressBusy?: boolean;
  _cliTitle?: string;
  /** The CLI has set a title of its own: it is past what it asks before it starts. */
  _cliStarted?: boolean;
  _titleAttention?: boolean;
  /** A status record has been read: the CLI says what it does there, and nothing else is looked at. */
  _recordsHeard?: boolean;
  _liveLook?: ReturnType<typeof setTimeout>;
  exited?: boolean;
  /** A CLI the user added: what its terminal says of it is not read (other-clis.ts). */
  otherCli?: OtherCli;
  /** The Claude account it runs with (claude-accounts.ts). */
  claudeAccount?: string;
}

export interface SignalDeps {
  isOwnStatusReport(report: StatusReport, ownId: unknown): boolean;
  applyStatusReport(session: SignalSession, report: StatusReport): Iterable<StatusEvent>;
  log: { debug(...args: unknown[]): void; info(...args: unknown[]): void };
  emit: (channel: string, ...args: unknown[]) => void;
  getCachedSession(sessionId: string): unknown;
  notifyRendererProjectsChanged(): void;
  markBusy(session: SignalSession): boolean;
  markIdle(session: SignalSession): boolean;
  progressBusyState(input: { level: string | undefined; titleBusy: boolean }): string | null;
}

/** The session that is heard, under the id it has now. */
export interface Heard {
  id: string;
  session: SignalSession;
  harness: SignalHarness | null;
  deps: SignalDeps;
}

/** It works, or it stopped: told once. */
function setBusy(heard: Heard, source: string, busy: boolean): void {
  const { id, session, deps } = heard;
  // A question that the registry raised (look) ends with the answer, which is followed by work.
  if (busy && !session._recordsHeard && session._statusAttention) ended(heard);
  if (!(busy ? deps.markBusy(session) : deps.markIdle(session))) return;
  deps.log.debug(`[${source}] session=${id} → ${busy ? 'BUSY' : 'IDLE'}`);
  deps.emit('cli-busy-state', id, busy);
}

/** The id the CLI has for the session. */
function idInCli({ opencode, pendingLaunch }: SignalSession, id: string): string {
  return opencode ? opencode.openCodeId : pendingLaunch?.tag || id;
}

/**
 * A status record (OSC 7501). OpenCode's: one per session the TUI has open, its
 * tabs share the folder's, and one with no id that sums them up. Only this
 * session's own records say what it does, under the id OpenCode has for it (the
 * one its launch chose, for a new one), and the summary's idle
 * (isOwnStatusReport). Claude's: whether it waits for the user, and, in those
 * with an id, what it runs in the background.
 */
function readRecord(heard: Heard, payload: string): void {
  const { id, session, harness, deps } = heard;
  if (!harness) return;
  const task = harness.parseTaskReport?.(payload);
  if (task && noteTask(session, task)) sayAwaiting(deps.emit, id, session);
  const report = harness.parseStatusReport?.(payload);
  if (!report || !deps.isOwnStatusReport(report, present(harness.statusId, 'status id reader')(idInCli(session, id)))) return;
  session._recordsHeard = true;
  deps.log.debug(`[OSC 7501] session=${id} state=${report.state} wasBusy=${!!session._cliBusy}`);
  tell(heard, report, 'OSC 7501');
}

/** A status report applied to the session, and what it changes told. */
function tell({ id, session, deps }: Heard, report: StatusReport, source: string): void {
  for (const [channel, ...args] of deps.applyStatusReport(session, report)) {
    if (args[1] === 'attention') deps.log.info(`[${source}] session=${id} → ATTENTION "${String(args[0])}"`);
    deps.emit(channel, id, ...args);
  }
}

// The registry is written a little before the title, or a little after it: a title that says idle is looked at again
// once, soon, when the registry still says that the CLI works.
const SETTLE_MS = 250;
// A question waits for the user, and when it ends (an answer, or Escape) the terminal says nothing: looked at while it waits.
const WATCH_MS = 1000;

const asking = (session: SignalSession): boolean => !!(session._statusAttention || session._needsAttention);

/** What asked for the user is over: answered, or dropped. */
function ended(heard: Heard): void {
  const { id, session, deps } = heard;
  if (session._statusAttention) {
    tell(heard, { state: 'other', own: true }, 'registry');
    return;
  }
  session._needsAttention = false;
  deps.emit('terminal-notification', id, '', 'answered');
}

/**
 * The CLI's own registry, for a session that gets no status records (its terminal did not answer their query, or too
 * late). What waits for the user (a question, a permission, the approval of a plan) has no sign in the terminal but an
 * idle title, as a finished turn has, and a notice that comes seconds later: the registry says at once that the CLI
 * waits, and it is raised as a status record would raise it, so that nothing is typed into it meanwhile. Its text is the
 * generic one: the registry does not say what for, and the notice that does is not raised again (one alert for one
 * question, session-alerts.ts). Attention ends, answered or dropped with Escape (nothing is written then), when the
 * registry says that the CLI does not wait any more. With `settle`, a registry that still says busy is looked at once
 * more: it may be written after the title.
 */
function look(heard: Heard, settle = false): void {
  const { id, session, harness } = heard;
  if (session.exited || session._recordsHeard) return;
  const live = harness?.liveStatus?.(session.claudeAccount, session.realSessionId || id);
  if (live) follow(heard, live, settle);
  // A read that failed (a file that is not there or is half written for a moment) is no answer: it is not left at that while it waits.
  else if (live === null && asking(session)) later(heard, WATCH_MS);
}

/** What the registry says, acted on. */
function follow(heard: Heard, live: LiveStatus, settle: boolean): void {
  const { session } = heard;
  if (!live.waiting) {
    if (asking(session)) ended(heard);
    else if (live.busy && settle) later(heard, SETTLE_MS);
    return;
  }
  if (!asking(session)) tell(heard, { state: 'attention', own: true }, 'registry');
  later(heard, WATCH_MS);
}

/** Looks at the registry again in `ms`. */
function later(heard: Heard, ms: number): void {
  const { id, session } = heard;
  clearTimeout(session._liveLook);
  // Under the id it has then: a branch or a fork may have given it another.
  session._liveLook = setTimeout(() => look({ ...heard, id: session.realSessionId || id }), ms);
  session._liveLook.unref();
}

/** The CLI's own title for the session: what it is called until its transcript is indexed (session-cache.js), so the lists follow it. */
function followTitle({ id, session, harness, deps }: Heard, title: string): void {
  const cliTitle = harness?.titleFromTerminal?.(title);
  if (!cliTitle || cliTitle === session._cliTitle) return;
  session._cliTitle = cliTitle;
  if (!deps.getCachedSession(session.realSessionId || id)) deps.notifyRendererProjectsChanged();
}

/**
 * A blocked session is announced by OSC 9 too, but only when the CLI's
 * notifications are on — which a session started before Axiboard began forcing
 * them is not. The title is the signal that is always there, so it raises
 * attention on its own. Latched, because the title is rewritten on every repaint.
 */
function titleAsks({ id, session, deps }: Heard, title: string, state: string): void {
  const isNew = state === 'attention' && !session._titleAttention;
  session._titleAttention = state === 'attention';
  if (!isNew) return;
  deps.log.info(`[OSC 0] session=${id} → ATTENTION "${title}"`);
  deps.emit('terminal-notification', id, title, 'attention');
}

/**
 * A title (OSC 0; OSC 2 sets it too: herdr-core repaints a kept session's title
 * with it). What it means is the harness's business: Claude marks idle with ✳,
 * codex drops the spinner prefix and says "Action Required" when it is blocked
 * on the user.
 */
function readTitle(heard: Heard, payload: string): void {
  const { id, session, harness, deps } = heard;
  if (!harness) return;
  const title = payload.slice(0, 120);
  const state = harness.parseTitleState(title);
  // Remembered for the progress reports, where the title is trusted over a
  // report from any process in the PTY. A title without a mark says nothing:
  // Claude leaves the marks out once the terminal has said that it reads status
  // records, which can be after its first busy title.
  session._titleBusy = state === 'busy';
  if (harness.isOwnTitle?.(title)) session._cliStarted = true;
  followTitle(heard, title);
  deps.log.debug(`[OSC 0] session=${id} state=${state || 'none'} wasBusy=${!!session._cliBusy}`);
  if (!state) return;
  titleAsks(heard, title, state);
  // The end of the work, before it is told: it may be a question.
  if (state === 'idle' && session._cliBusy) look(heard, true);
  // An idle title while the progress report says that the CLI runs does not end the turn: Claude Code 2.1.348 writes
  // one in the middle of it. The report's own end says when it is over.
  if (state === 'idle' && session._progressBusy) return;
  setBusy(heard, 'OSC 0', state === 'busy');
}

/**
 * A progress report (OSC 9;4): 4;0; = clear/done, 4;1;N = running at N%,
 * 4;2;N = error, 4;3; = indeterminate. Without acting on the end of the run, a
 * busy state raised by one could only be cleared by a spinner-to-idle title
 * change, which does not come for a slash command: the session sat spinning
 * until Claude's "waiting for your input" notice a full minute later.
 */
function readProgress(heard: Heard, payload: string): void {
  const { id, session, deps } = heard;
  const level = payload.split(';')[1];
  const state = deps.progressBusyState({ level, titleBusy: !!session._titleBusy });
  if (level === '0') session._progressBusy = false;
  else if (state === 'busy') session._progressBusy = true;
  deps.log.debug(`[OSC 9;4] session=${id} level=${level} payload="${payload}" state=${state || 'none'} titleBusy=${!!session._titleBusy} wasBusy=${!!session._cliBusy}`);
  if (state) setBusy(heard, 'OSC 9;4', state === 'busy');
}

/**
 * A notice (OSC 9 of iTerm2: attention, permission, the end of a turn). The
 * harness decides what its own wording means — codex says "Approval requested:
 * …" where Claude says "needs your permission…" — so the renderer is handed a
 * kind rather than re-deriving one from text.
 */
function readNotice(heard: Heard, payload: string): void {
  const { id, session, harness, deps } = heard;
  // What a status record has said already (it waits for the user) is not said twice.
  let kind = harness && !session._statusAttention ? harness.classifyNotification(payload, session._cliTitle) : null;
  // The notice of a question is its text, as one of a finished turn is: the registry says which it is.
  if (kind === 'idle') {
    look(heard);
    if (session._statusAttention) kind = null;
  }
  deps.log.info(`[OSC 9] session=${id} kind=${kind || 'none'} message="${payload}"`);
  // Remembered for get-session-states, until the CLI is busy again.
  if (kind === 'attention') session._needsAttention = true;
  deps.emit('terminal-notification', id, payload, kind);
  // The windows take an idle notice for the end of the turn, and so do the squad's messages and the waits; but a notice
  // has no id, and one of a TUI with several sessions does not end the work that this one's own record says goes on.
  if (kind === 'idle' && !session._recordBusy) setBusy(heard, 'OSC 9', false);
  // Looked at while it waits: Escape drops it, and nothing else says so.
  if (kind === 'attention') look(heard);
}

const READERS = new Map<string, (heard: Heard, payload: string) => void>([
  ['0', readTitle],
  ['2', readTitle],
  ['9', (heard, payload) => (payload.startsWith('4;') ? readProgress : readNotice)(heard, payload)],
  ['7501', readRecord],
]);

/** Reads what some output says of its session. */
export function readSignals(heard: Heard, text: string): void {
  if (heard.session.otherCli) return;
  for (const { code, payload } of oscSequences(text)) READERS.get(code)?.(heard, payload);
}
