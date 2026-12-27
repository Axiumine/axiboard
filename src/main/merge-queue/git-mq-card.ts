// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A failure card as an agent gets it: no colour codes, 2 KB at most, and the name of the test that failed, which the
// program's own card usually cuts away: it is looked for in the card's output, then in the check's full log.

import fs from 'fs';
import { fieldsOf } from '../../common/unknown-values';
import type { FailureCard } from './engine';
import { numberOf, textOf, timeOf } from './git-mq-fields';
import { readReason } from './git-mq-read';

const MAX_CARD_BYTES = 2048;
const MAX_TEST_NAME = 200;
/** How much of the end of a log file is read. */
export const TAIL_BYTES = 512 * 1024;

// eslint-disable-next-line no-control-regex, sonarjs/no-control-regex -- escape sequences are what it takes out
const ESCAPES = /\x1b(?:\[[0-?]*[ -/]*[@-~]|][^\x07\x1b]*(?:\x07|\x1b\\)|[@-_])/g;
/** What a cut in the middle of a colour code leaves at the start. */
const HALF_ESCAPE = /^\[?[0-9;]*m/;

/** The time node:test writes after the name of a test. */
const TIMED = / \(\d[\d.]*m?s\)$/;

/** What follows `start`, when the line starts with it. */
const after = (line: string, start: string): string | null => (line.startsWith(start) ? line.slice(start.length) : null);
/** What follows the first `mark` of a text, when it has one. */
const past = (text: string | null, mark: string): string | null => (text?.includes(mark) ? text.slice(text.indexOf(mark) + mark.length) : null);

/** How each kind of runner names a failed test, on a line without its indent. */
const NAMERS: ((line: string) => string | null | undefined)[] = [
  (line) => (TIMED.test(line) ? after(line, '✖ ')?.replace(TIMED, '') : null), // node:test
  (line) => past(after(line, 'not ok '), ' - '), // TAP
  (line) => after(line, '● '), // Jest
  (line) => past(after(line, 'FAIL '), ' > '), // Vitest
  (line) => after(line, 'FAILED ')?.split(' ')[0], // pytest
  (line) => (line.endsWith(' ... FAILED') ? after(line.slice(0, -' ... FAILED'.length), 'test ') : null), // cargo
  (line) => (line.includes(' [') ? after(line, 'Failed ')?.split(' [')[0] : null), // dotnet
];

/** Output without colour codes, carriage returns and the program's own lines. */
export function cleanLog(text: string): string {
  return text
    .replace(ESCAPES, '')
    .replace(HALF_ESCAPE, '')
    .replace(/\r\n?/g, '\n')
    .replace(/^\[git-mq].*\n?/gm, '');
}

/** The last test the output names as failed, by the first kind of runner that names one. */
function failedTest(text: string): string | null {
  const lines = text
    .split('\n')
    .map((line) => line.trim())
    .reverse();
  for (const namer of NAMERS) {
    for (const line of lines) {
      const name = namer(line)?.trim();
      if (name) return name.slice(0, MAX_TEST_NAME);
    }
  }
  return null;
}

/** The end of a file, '' when it cannot be read. */
export function readTail(file: string | null): string {
  if (!file) return '';
  try {
    const stat = fs.statSync(file);
    if (!stat.isFile()) return '';
    const buffer = Buffer.alloc(Math.min(stat.size, TAIL_BYTES));
    const handle = fs.openSync(file, 'r');
    try {
      fs.readSync(handle, buffer, 0, buffer.length, stat.size - buffer.length);
    } finally {
      fs.closeSync(handle);
    }
    return buffer.toString('utf8');
  } catch {
    return '';
  }
}

const bytesOf = (value: unknown): number => Buffer.byteLength(JSON.stringify(value));

/** The longest end of `text` that fits in `max` bytes, without half a character. */
function lastBytes(text: string, max: number): string {
  const buffer = Buffer.from(text);
  let start = Math.max(0, buffer.length - max);
  while (start < buffer.length && (buffer.readUInt8(start) & 0xc0) === 0x80) start++;
  return buffer.subarray(start).toString('utf8');
}

/** The card within 2 KB, the test's name apart: the log loses its start first, then the summary its end. */
function bounded(card: FailureCard): FailureCard {
  const fitted = { ...card, failedTest: null, log: lastBytes(card.log, MAX_CARD_BYTES) };
  // A byte takes 1 to 6 in JSON: a sixth of what is over never cuts more than needed.
  const excess = (): number => Math.ceil((bytesOf(fitted) - MAX_CARD_BYTES) / 6);
  for (let cut = excess(); cut > 0 && fitted.log; cut = excess()) fitted.log = lastBytes(fitted.log, Buffer.byteLength(fitted.log) - cut);
  for (let cut = excess(); cut > 0 && fitted.summary; cut = excess()) fitted.summary = fitted.summary.slice(0, -cut);
  return { ...fitted, failedTest: card.failedTest };
}

/** One of the program's failure cards; null when it has no entry. */
export function readCard(value: unknown): FailureCard | null {
  const card = fieldsOf(value);
  const entryId = textOf(card.item_id);
  if (!entryId) return null;
  const log = cleanLog(textOf(card.tail) ?? '');
  const logPath = textOf(card.log_path);
  return bounded({
    entryId,
    log,
    logPath,
    name: textOf(card.slug) ?? entryId,
    reason: readReason(card.reason),
    gate: textOf(card.gate),
    exitCode: numberOf(card.exit_code),
    summary: cleanLog(textOf(card.summary) ?? ''),
    failedTest: failedTest(log) ?? failedTest(cleanLog(readTail(logPath))),
    commit: textOf(card.sha),
    baseCommit: textOf(card.base_sha),
    branch: textOf(card.branch),
    session: textOf(card.session),
    owner: textOf(card.owner),
    ownerExpiresAt: timeOf(card.owner_expires_at),
    at: timeOf(card.timestamp),
  });
}
