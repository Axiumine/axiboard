// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
/**
 * Is a plain terminal running a command, or sitting at its prompt?
 *
 * Two sources, preferred in this order:
 *
 *   1. OSC 133 prompt marks. The shell says so itself: C when a command
 *      starts, D when it ends, A/B while the prompt is drawn. Exact, instant,
 *      and free for anyone running powerlevel10k, starship, oh-my-posh or
 *      fish 3.4+, all of which emit them already.
 *   2. The PTY's foreground process name, polled. Only for a shell that sends
 *      no marks. `pty.process` is a tcgetpgrp plus a name lookup — ~18us, no
 *      subprocess — so a sweep over 50 terminals costs under a millisecond.
 *
 * A harness session (Claude, codex) is not tracked here; its busy state comes
 * from the OSC 0 title and OSC 9;4 progress that the CLI already sends.
 */

import { present } from '../common/present';

// Marks arrive as ESC ] 133 ; <letter> [; payload] BEL-or-ST. The payload of a
// C mark carries the command line, so it is matched but thrown away.
// eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- ESC and BEL are what a mark is made of
const MARK_RE = /\x1b]133;([A-D])(?=[;\x07\x1b])[^\x07\x1b]*(?:\x07|\x1b\\)/g;

const DEFAULTS = {
  // How long a command must run before it counts as "working". Below this,
  // `cd` and `ls` would flash a spinner and then mark the terminal unread.
  minBusyMs: 300,
  // How long to wait for a first prompt mark before falling back to polling.
  markGraceMs: 4000,
  // The shell must have stopped writing for this long before its foreground
  // process name can be trusted as the idle baseline — otherwise the name
  // learned is whatever the rc file happens to be running (nvm, pyenv).
  baselineQuietMs: 300,
};

type ActivityMode = 'unknown' | 'marks' | 'poll' | 'off';

export interface TerminalActivityOptions {
  shellName?: string | null;
  canPollProcess?: boolean;
  minBusyMs?: number;
  markGraceMs?: number;
  baselineQuietMs?: number;
  startedAt?: number;
  /** A terminal picked up again may be running a command already: its name is not the shell's. */
  pickedUp?: boolean;
}

export interface TerminalActivity {
  feedData(data: unknown, now?: number): boolean | null;
  /** `shellInFront`: false when what is in front is known to be another process than the shell. */
  feedProcess(name: string | null | undefined, now?: number, shellInFront?: boolean): boolean | null;
  tick(now?: number): boolean | null;
  needsPoll(): boolean;
  state(): { mode: ActivityMode; baseline: string | null; busy: boolean };
}

/** Prompt marks in one chunk of PTY output, in the order they appear. */
export function parsePromptMarks(data: unknown): string[] {
  if (typeof data !== 'string' || !data.includes('\x1b]133;')) return [];
  const marks: string[] = [];
  for (const m of data.matchAll(MARK_RE)) marks.push(present(m[1], 'mark'));
  return marks;
}

/** How one terminal is tracked, fixed when it is made. */
interface Tracking {
  shellName: string | null;
  canPollProcess: boolean;
  minBusyMs: number;
  markGraceMs: number;
  baselineQuietMs: number;
  startedAt: number;
  pickedUp: boolean;
}

interface Tracker extends Tracking {
  // 'unknown' until we learn whether this shell sends marks; then 'marks',
  // 'poll', or 'off' when there is no usable source at all.
  mode: ActivityMode;
  baseline: string | null;
  baselineLearned: boolean;
  lastDataAt: number;
  working: boolean; // what the source says right now
  workingSince: number;
  reported: boolean; // what the caller has been told
}

function trackingOf(opts: TerminalActivityOptions): Tracking {
  return {
    shellName: opts.shellName || null,
    canPollProcess: opts.canPollProcess !== false,
    minBusyMs: opts.minBusyMs ?? DEFAULTS.minBusyMs,
    markGraceMs: opts.markGraceMs ?? DEFAULTS.markGraceMs,
    baselineQuietMs: opts.baselineQuietMs ?? DEFAULTS.baselineQuietMs,
    startedAt: opts.startedAt ?? Date.now(),
    pickedUp: !!opts.pickedUp,
  };
}

function setWorking(t: Tracker, next: boolean, now: number): void {
  if (next === t.working) return;
  t.working = next;
  if (next) t.workingSince = now;
}

/** No marks in the grace window: the foreground process name is the source, when it can be read. */
function fallBack(t: Tracker): void {
  // The shell's own basename stands in until the PTY goes quiet long enough to learn the real one.
  t.mode = t.canPollProcess ? 'poll' : 'off';
  if (!t.baseline && t.shellName) t.baseline = t.shellName;
}

/** What the caller has to be told now, or null when nothing changed for it. */
function transition(t: Tracker, now: number): boolean | null {
  if (t.working && !t.reported && now - t.workingSince >= t.minBusyMs) {
    t.reported = true;
    return true;
  }
  if (!t.working && t.reported) {
    t.reported = false;
    return false;
  }
  return null;
}

function settle(t: Tracker, now: number): boolean | null {
  if (t.mode === 'unknown') {
    if (now - t.startedAt < t.markGraceMs) return null;
    fallBack(t);
  }
  if (t.mode === 'off') return null;
  return transition(t, now);
}

/** Feed a chunk of PTY output. */
function feedData(t: Tracker, data: unknown, now: number): boolean | null {
  t.lastDataAt = now;
  const marks = parsePromptMarks(data);
  if (marks.length) {
    if (t.mode !== 'marks') {
      // The shell speaks for itself from here on; anything the poll had
      // concluded is discarded.
      t.mode = 'marks';
      t.working = false;
    }
    for (const mark of marks) setWorking(t, mark === 'C', now);
  }
  return settle(t, now);
}

/** One reading of what is in front in the PTY. */
interface Reading {
  name: string | null | undefined;
  shellInFront: boolean | undefined;
}

/** Feed one reading of the PTY's foreground process. */
function feedProcess(t: Tracker, { name, shellInFront }: Reading, now: number): boolean | null {
  if (t.mode === 'marks' || t.mode === 'off') return null;
  if (!name) return settle(t, now);
  if (!t.baselineLearned) {
    // Picked up with a command in front: it works, and its name is not the one to learn. A shell started in the shell
    // has the same name, and waits at its prompt.
    if (t.pickedUp && shellInFront === false && name !== t.shellName) {
      setWorking(t, true, now);
      return settle(t, now);
    }
    // Wait for quiet: during rc-file execution the name is whatever the rc
    // file is running. Learned rather than taken from the shell path
    // because /bin/sh reports "bash" and a wrapper reports its target.
    if (now - t.lastDataAt < t.baselineQuietMs) return settle(t, now);
    t.baseline = name;
    t.baselineLearned = true;
  }
  setWorking(t, name !== t.baseline, now);
  return settle(t, now);
}

/**
 * Track one terminal.
 *
 * feedData/feedProcess/tick each return the new busy value when it changed,
 * and null when it did not, so the caller only ever sends an IPC message on a
 * real transition.
 *
 * @param opts
 * @param opts.shellName  basename of the spawned shell, used only as
 *   a provisional baseline; the name observed on the PTY replaces it.
 * @param opts.canPollProcess  false where `pty.process` reports
 *   something other than a process name (Windows returns the console title),
 *   which leaves marks as the only source.
 */
export function createTerminalActivity(opts: TerminalActivityOptions = {}): TerminalActivity {
  const tracking = trackingOf(opts);
  const t: Tracker = {
    ...tracking,
    mode: 'unknown',
    baseline: null,
    baselineLearned: false,
    lastDataAt: tracking.startedAt,
    working: false,
    workingSince: 0,
    reported: false,
  };

  return {
    feedData: (data: unknown, now: number = Date.now()): boolean | null => feedData(t, data, now),

    feedProcess: (name: string | null | undefined, now: number = Date.now(), shellInFront?: boolean): boolean | null => feedProcess(t, { name, shellInFront }, now),

    /** Let time pass, so a long-running command can cross minBusyMs. Must be
     *  called on every sweep, marks included: a silent command (`sleep 5`)
     *  produces no output to settle on. */
    tick: (now: number = Date.now()): boolean | null => settle(t, now),

    /** False once the shell's own marks are driving this terminal, which is
     *  what keeps the sweep off most sessions. Ticking is still required. */
    needsPoll(): boolean {
      if (t.mode === 'marks' || t.mode === 'off') return false;
      // 'unknown' polls too, so the baseline is ready the moment the grace
      // window closes.
      return t.canPollProcess;
    },

    /** For logging and tests. */
    state: (): { mode: ActivityMode; baseline: string | null; busy: boolean } => ({ mode: t.mode, baseline: t.baseline, busy: t.reported }),
  };
}
