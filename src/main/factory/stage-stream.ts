// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// stage-stream.ts: what the runners of a headless stage (Claude Code's and Codex's) share when they read the CLI's JSON
// lines: the shape of a line, the live log that starts at the first JSON line, and the end of stderr.

type Dict = Record<string, unknown>;

const STDERR_LINES = 5;
const STDERR_CHARS = 500;

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);
const num = (value: unknown): number => (typeof value === 'number' && Number.isFinite(value) ? value : 0);

/** True for a line that is a JSON object: the CLI's lines, and not a banner a login shell printed first. */
function isJsonObject(line: string): boolean {
  try {
    return isDict(JSON.parse(line));
  } catch {
    return false;
  }
}

/**
 * What of the stdout goes into the stage's log: the login shell's startup files may print a banner before the CLI starts, so
 * the log begins at the first line that is a JSON object and everything before it is dropped. Chunks come in pieces of any
 * size: the unfinished last line waits for the rest of it, and a tail that is already a whole object starts the log.
 */
function createLogFilter(write: (text: string) => void): (chunk: string) => void {
  let pending = '';
  let started = false;
  return (chunk) => {
    if (started) {
      write(chunk);
      return;
    }
    const text = pending + chunk;
    let from = 0;
    for (let end = text.indexOf('\n'); end !== -1 && !started; end = text.indexOf('\n', from)) {
      if (isJsonObject(text.slice(from, end))) started = true;
      else from = end + 1;
    }
    started = started || isJsonObject(text.slice(from));
    pending = started ? '' : text.slice(from);
    if (started) write(text.slice(from));
  };
}

/** The end of what the CLI wrote on stderr, to say why there is no result. */
function stderrTail(stderr: string): string {
  const lines = stderr
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.slice(-STDERR_LINES).join(' ').slice(-STDERR_CHARS);
}

/** Splits a stream that comes in pieces of any size into its lines for `take`; `end` takes the last one, which has no newline after it. */
function createLineSplitter(take: (line: string) => void): { push: (chunk: string) => void; end: () => void } {
  let pending = '';
  return {
    push(chunk) {
      const lines = (pending + chunk).split('\n');
      pending = String(lines.pop());
      lines.forEach(take);
    },
    end() {
      take(pending);
      pending = '';
    },
  };
}

export { createLineSplitter, createLogFilter, isDict, num, stderrTail };
export type { Dict };
