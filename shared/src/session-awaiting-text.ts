// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words for a session whose turn is over and that waits for something else
// than the user (SessionAwaiting): always with what it waits for, as "waiting"
// alone is what a session that asks the user says. And those for what its CLI
// still runs in the background (SessionBackground).
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { AwaitedThing, SessionAwaiting, SessionBackground } from './remote/dto';
import { spanShort } from './session-quiet-text';

const DAY = 24 * 60 * 60_000;
const two = (n: number): string => String(n).padStart(2, '0');

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** '15:30', or 'Jan 5, 09:00' when it is a day away or more. */
function clock(at: number, now: number): string {
  const date = new Date(at);
  const hour = `${two(date.getHours())}:${two(date.getMinutes())}`;
  return Math.abs(at - now) < DAY ? hour : `${String(MONTHS[date.getMonth()])} ${date.getDate()}, ${hour}`;
}

type AwaitedSession = Extract<AwaitedThing, { kind: 'session' }>;
const isSession = (thing: AwaitedThing): thing is AwaitedSession => thing.kind === 'session';

function sessionsText(sessions: readonly AwaitedSession[], named: boolean): string {
  const [first] = sessions;
  const asking = sessions.filter((session) => session.asks).length;
  const title = named && sessions.length === 1 ? first?.title : undefined;
  const who = title ?? (sessions.length === 1 ? '1 session' : `${sessions.length} sessions`);
  if (!asking) return who;
  const need = asking === 1 ? 'needs' : 'need';
  return sessions.length === 1 ? `${who}, which needs you` : `${who}, ${asking} ${need} you`;
}

function otherText(thing: AwaitedThing, now: number): string {
  if (thing.kind === 'time') return clock(thing.at, now);
  if (thing.kind === 'ci') return `the checks of ${thing.checks}`;
  return thing.kind === 'file' ? `a change to ${thing.name}` : '';
}

/**
 * What it waits for: '3 sessions, 1 needs you', 'Fix the cart', '15:30', 'the checks of pull request #204', 'a change to
 * report.json'. With `named` false a session has no name: for who may not know it.
 */
function awaitedText(awaiting: SessionAwaiting, now: number, named = true): string {
  const sessions = awaiting.for.filter(isSession);
  const others = awaiting.for.filter((thing) => !isSession(thing)).map((thing) => otherText(thing, now));
  return [sessions.length ? sessionsText(sessions, named) : '', ...others].filter(Boolean).join(', ') || 'something';
}

/** 'Awaiting 3 sessions · 12m'; a time alone says when by itself. */
function awaitingShort(awaiting: SessionAwaiting, now: number): string {
  const what = `Awaiting ${awaitedText(awaiting, now)}`;
  return awaiting.for.every((thing) => thing.kind === 'time') ? what : `${what} · ${spanShort(now - awaiting.since)}`;
}

/** 'Awaiting 3 sessions since 14:10, until 14:20 at most. It goes on by itself: nothing is asked of you.' */
function awaitingText(awaiting: SessionAwaiting, now: number): string {
  return `Awaiting ${awaitedText(awaiting, now)} since ${clock(awaiting.since, now)}, until ${clock(awaiting.until, now)} at most. It goes on by itself: nothing is asked of you.`;
}

/** 'Background task running · 12m', '2 background tasks running · 12m'. */
function backgroundShort({ count, since }: SessionBackground, now: number): string {
  const what = count === 1 ? 'Background task' : `${count} background tasks`;
  return `${what} running · ${spanShort(now - since)}`;
}

/** The same with the names of the tasks, for the computer. */
function backgroundText(background: SessionBackground, now: number): string {
  const names = background.titles?.length ? `: ${background.titles.join(', ')}` : '';
  return `${backgroundShort(background, now)}${names}. The session itself has finished its turn.`;
}

export { awaitedText, awaitingShort, awaitingText, backgroundShort, backgroundText };
