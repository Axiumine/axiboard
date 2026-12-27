// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-errors.ts: why a headless Claude Code run failed, read from the CLI's own words (its error result, its stream and its
// stderr), the way codex-events.ts and opencode-events.ts do for the other providers: a used-up limit (`quota`), a missing or
// expired login (`auth`), a rate limit of the API (`rate`) or a busy or failing service (`transient`). What the engine does with it
// is the same for every provider: quota and auth pause the provider, rate and transient are tried again, twice at most. When the limit says
// when it ends (an epoch in the text, a rejected limit event of the stream, a clock time such as "resets 3pm") that time comes too.
// The model's own words are never read: only a result the CLI marks as an error, and stderr when there is no result.

import { isDict } from './stage-stream';
import type { Dict } from './stage-stream';

type ClaudeErrorKind = 'quota' | 'rate' | 'auth' | 'transient';

interface ClaudeFailure {
  errorKind: ClaudeErrorKind;
  /** When a used-up limit ends (ISO), when the CLI says. */
  resetsAt?: string;
}

interface FailureInput {
  /** The last result line the CLI printed, or null. */
  result: Dict | null;
  stdout: string;
  stderr: string;
  /** Now, in milliseconds. */
  now: number;
}

const SECOND_MS = 1000;
const DAY_MS = 24 * 60 * 60 * SECOND_MS;
/** An epoch above this is in milliseconds, below it in seconds. */
const MS_EPOCH = 1e11;

/** What each kind says in the CLI's words, first kind that matches wins: a usage limit is told from the 429 of a rate limit that comes with it. */
const KINDS: readonly [ClaudeErrorKind, readonly RegExp[]][] = [
  ['quota', [/usage limit|out of (?:extra )?usage|credit balance is too low/i, /(?<!(?:rate|context|token|output)[ _-]?)limit reached|hit your (?:usage |weekly |5-hour )?limit/i, /insufficient[_ ]funds|billing[_ ](?:error|issue|problem|details)|check your billing|exceeded your (?:current )?quota/i]],
  [
    'auth',
    [
      // `/login` the command, not a folder or a file of that name in a path.
      /invalid api key|(?<![\w.~/-])\/login(?![\w/-]|\.\w)|not logged in|oauth token.{0,20}expired/i,
      // A status code is a word of its own: not a line number of a stack trace (`cli.js:401:15`), a port or a part of a path.
      /authentication[_ ]error|could not resolve authentication|(?<![\w.:/#-])401(?![\w:-]|\.\d)|unauthori[sz]ed/i,
    ],
  ],
  ['rate', [/rate[_ -]?limit|too many requests|(?<![\w.:/#-])429(?![\w:-]|\.\d)/i]],
  [
    'transient',
    [
      /overloaded|(?<![\w.:/#-])(?:500|502|503|504|529)(?![\w:-]|\.\d)|api_error|internal server error|service unavailable/i,
      /bad gateway|gateway time-?out|econn(?:reset|refused)|etimedout|enotfound|fetch failed/i,
      /socket hang up|unable to connect|network error/i,
      // The model gave no answer that fits the schema in its tries: a new run usually does.
      /error_max_structured_output_retries/i,
    ],
  ],
];

/** The words of a run that failed: an error result's subtype, text and status; with no result, the end of stderr. Empty when it is not an error of the CLI. */
function wordsOf(result: Dict | null, stderr: string): string {
  if (result === null) return stderr;
  if (result.is_error !== true) return '';
  return [result.subtype, result.result, result.api_error_status].filter((part) => typeof part === 'string' || typeof part === 'number').join(' ');
}

/** The kind of failure the words say, or null. */
function kindOf(words: string): ClaudeErrorKind | null {
  return KINDS.find(([, patterns]) => patterns.some((pattern) => pattern.test(words)))?.[0] ?? null;
}

/** An epoch (seconds or milliseconds) as milliseconds. */
const epochMs = (epoch: number): number => (epoch > MS_EPOCH ? epoch : epoch * SECOND_MS);

/** When the last rejected limit event of the stream says the limit ends, in milliseconds, or null. */
function rejectedUntil(stdout: string): number | null {
  let until: number | null = null;
  for (const text of stdout.split('\n')) {
    if (!text.includes('"rate_limit_event"')) continue;
    try {
      const event: unknown = JSON.parse(text);
      const info = isDict(event) ? event.rate_limit_info : null;
      if (isDict(info) && info.status === 'rejected' && typeof info.resetsAt === 'number') until = epochMs(info.resetsAt);
    } catch {
      // A line that is not JSON says nothing.
    }
  }
  return until;
}

/** "resets 3pm", "resets at 12:30 AM", "try again at 4:30 PM". */
const CLOCK = /(?:resets?|try again)(?: at)? (\d{1,2}):?(\d{0,2}) ?(am|pm)\b/i;
/** The day a text names before the clock: "resets Nov 12, 6pm". */
const DAY = /resets? ([a-z]{3}) (\d{1,2})(?:,| at) /i;
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const ZONE = /^ ?\(([^)]+)\)/;

/** The offset of a time zone from UTC now, in milliseconds (this computer's when no zone is named); null for a zone that does not exist. */
function offsetOf(zone: string | undefined, now: number): number | null {
  if (zone === undefined) return -new Date(now).getTimezoneOffset() * 60 * SECOND_MS;
  try {
    const parts = new Intl.DateTimeFormat('en-US', { timeZone: zone.trim(), hourCycle: 'h23', year: 'numeric', month: 'numeric', day: 'numeric', hour: 'numeric', minute: 'numeric', second: 'numeric' }).formatToParts(now);
    const at = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    return Date.UTC(Number(at.year), Number(at.month) - 1, Number(at.day), Number(at.hour), Number(at.minute), Number(at.second)) - Math.floor(now / SECOND_MS) * SECOND_MS;
  } catch {
    return null;
  }
}

interface Clock {
  hour: number;
  minute: number;
  zone: string | undefined;
  /** The month (from 0) and the day, when the text names them. */
  date?: { month: number; day: number };
}

/** The hour and minute a text names, on a 24-hour clock, with the day and the zone it says; null when it names none or an hour that does not exist. */
function clockOf(text: string): Clock | null {
  const day = DAY.exec(text);
  const month = MONTHS.indexOf((day?.[1] ?? '').toLowerCase());
  if (month < 0 || day === null) return timeOf(text);
  const time = timeOf(text.replace(day[0], 'resets '));
  return time === null ? null : { ...time, date: { month, day: Number(day[2]) } };
}

/** The time of `clockOf`, without the day. */
function timeOf(text: string): Omit<Clock, 'date'> | null {
  const found = CLOCK.exec(text);
  if (found === null) return null;
  const hour = Number(found[1]);
  const minute = Number(found[2] || 0);
  if (hour < 1 || hour > 12 || minute > 59) return null;
  const zone = ZONE.exec(text.slice(found.index + found[0].length));
  return { hour: (hour % 12) + (/pm$/i.test(found[0]) ? 12 : 0), minute, zone: zone === null ? undefined : zone[1] };
}

/** The next time it is the hour a text names ("resets 3pm", "resets at 12:30 AM (Europe/Rome)"), in milliseconds; null when it names none. */
function clockReset(text: string, now: number): number | null {
  const clock = clockOf(text);
  const offset = clock === null ? null : offsetOf(clock.zone, now);
  if (clock === null || offset === null) return null;
  const wall = new Date(now + offset);
  const { month, day } = clock.date ?? { month: wall.getUTCMonth(), day: wall.getUTCDate() };
  const at = Date.UTC(wall.getUTCFullYear(), month, day, clock.hour, clock.minute) - offset;
  if (at > now) return at;
  return clock.date === undefined ? at + DAY_MS : Date.UTC(wall.getUTCFullYear() + 1, month, day, clock.hour, clock.minute) - offset;
}

/** The epoch an old usage limit message ends with: "...limit reached|1766052000". */
function textEpoch(words: string): number | null {
  const found = /\|\s*(\d{10})\b/.exec(words);
  return found === null ? null : epochMs(Number(found[1]));
}

/** When the used-up limit ends, if the CLI says: its own event first, then the text. Only a time still to come counts. */
function resetOf(input: FailureInput, words: string): string | undefined {
  const times = [rejectedUntil(input.stdout), textEpoch(words), clockReset(words, input.now)];
  const next = times.find((time) => time !== null && time > input.now);
  return next === undefined || next === null ? undefined : new Date(next).toISOString();
}

/** Why the run failed, in the kinds the engine acts on, or null when its words are none of them (or it is not an error of the CLI). */
function claudeFailure(input: FailureInput): ClaudeFailure | null {
  const words = wordsOf(input.result, input.stderr);
  const errorKind = kindOf(words);
  if (errorKind === null) return null;
  const resetsAt = errorKind === 'quota' ? resetOf(input, words) : undefined;
  return resetsAt === undefined ? { errorKind } : { errorKind, resetsAt };
}

export { claudeFailure, clockReset };
export type { ClaudeErrorKind, ClaudeFailure };
