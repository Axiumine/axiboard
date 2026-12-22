// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A fake of the user's login shell for the factory's check and setup commands: it prints a startup banner first (the
// real one can name the machine and its IP addresses), then runs the command as the engine wrote it, which prints a line
// that marks where its own output begins (a command that does not print it leaves the banner in the output). `answer` is
// what the command itself prints and how it ends.

const MARKER = /axiboard-output-[0-9a-f-]{36}/;

/** @typedef {{ binary?: string, args?: unknown[] }} RunSpec a run as the factory asks its shell for one */

/** The marker line of a run of `sh -c`, or null for a run that has none (a stage of claude). */
function markerOf(/** @type {RunSpec} */ spec) {
  return MARKER.exec(String(spec.args?.[1] ?? ''))?.[0] ?? null;
}

/** The result of the shell for `spec`: the banner, the marker line, then `answer`'s output. */
function shellAnswer(
  /** @type {RunSpec} */ spec,
  /** @type {{ code?: number, stdout?: string, stderr?: string, timedOut?: boolean, cancelled?: boolean }} */ answer = {},
) {
  const marker = markerOf(spec);
  const { code = 0, stdout = '', stderr = '', timedOut = false, cancelled = false } = answer;
  // Only the commands that go through `sh -c` meet the shell's startup scripts; a stage of claude is run as it is.
  if (spec.binary !== 'sh') return { code, stdout, stderr, timedOut, cancelled };
  const banner = 'Welcome to host-9\nip 10.1.2.3\n';
  if (marker === null) return { code, stdout: `${banner}${stdout}`, stderr, timedOut, cancelled };
  return { code, stdout: `${banner}${marker}\n${stdout}`, stderr: `${marker}\n${stderr}`, timedOut, cancelled };
}

module.exports = { markerOf, shellAnswer };
