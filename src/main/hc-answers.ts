// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What herdr-core's messages are, and the errors of its answers: the error an
// answer carries (cleaned of every secret), and the one for an answer that cannot
// be read. Moved from hc-engine.ts unchanged.

import { fieldsOf, isRecord, messageOf, isList } from '../common/unknown-values';
import type { HcError } from './hc-engine';

/** What hc says of a program that is over (the `finished` event, a CLOSE frame). */
export interface ExitInfoIn {
  name?: string;
  reason?: unknown;
  exit_code?: number | null;
  signal?: string | null;
  lost?: boolean;
  /** Of a `foreground` event: the process in front. */
  pid?: number;
}

/** A message of the JSON-RPC stream: an answer or a notification. */
export interface HcMessage {
  id?: number;
  method?: string;
  params?: { type?: string; terminal?: string; data?: ExitInfoIn };
  result?: { framed?: boolean };
  error?: unknown;
}

/** A part of an error with each of its texts and names cleaned, at any depth. */
function cleanPart(part: unknown, clean: (text: string) => string): unknown {
  if (typeof part === 'string') return clean(part);
  if (isList(part)) return part.map((inside) => cleanPart(inside, clean));
  if (!isRecord(part)) return part;
  return Object.fromEntries(Object.entries(part).map(([name, value]) => [clean(name), cleanPart(value, clean)]));
}

/**
 * The error of an answer. It may quote a terminal's environment and labels, and
 * is logged and shown: no token, or hash of one, may be in it. `clean` takes
 * them out part by part, because in the JSON text it could break an escape.
 */
export function answerError(said: unknown, clean: (text: string) => string): HcError {
  try {
    const error = fieldsOf(cleanPart(said, clean));
    const answer: HcError = Object.assign(new Error(messageOf(error.message || 'hc error')), { data: error.data });
    const { kind } = fieldsOf(error.data);
    if (typeof kind === 'string') answer.kind = kind;
    return answer;
  } catch {
    // too deep, or a message that cannot become text
    return new Error("herdr-core's error could not be read");
  }
}

/** For an answer that cannot be read. It may have been a success: the core may have done what was asked. */
export function unreadableAnswer(): HcError {
  return Object.assign(new Error("herdr-core's answer could not be read"), { sent: true });
}
