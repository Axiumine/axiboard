// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words for a working session that has gone quiet (SessionQuiet): the mark
// on its row, the line over its chat and the alert say the same.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { SessionQuiet } from './remote/dto';

const MINUTE = 60_000;

/** '12m', '1h', '1h 5m'. */
function spanShort(ms: number): string {
  const minutes = Math.max(0, Math.floor(ms / MINUTE));
  const rest = minutes % 60;
  if (minutes < 60) return `${minutes}m`;
  return rest ? `${Math.floor(minutes / 60)}h ${rest}m` : `${minutes / 60}h`;
}

/** 'quiet 12m', or 'command 12m' while a command runs: what there is room for on a row. */
function quietShort(quiet: SessionQuiet, now: number): string {
  return `${quiet.command === undefined ? 'quiet' : 'command'} ${spanShort(now - quiet.since)}`;
}

/** 'Working for 42m · quiet for 12m', or 'Working for 42m · npm test running for 12m'. */
function quietText(quiet: SessionQuiet, now: number): string {
  const span = spanShort(now - quiet.since);
  const what = quiet.command === undefined ? `quiet for ${span}` : `${quiet.command} running for ${span}`;
  return `Working for ${spanShort(now - quiet.workingSince)} · ${what}`;
}

/** The alert: with the command, and without it for where the user keeps the agent's words off. */
function quietAlert(quiet: SessionQuiet, now: number): { body: string; plain: string } {
  const span = spanShort(now - quiet.since);
  if (quiet.command === undefined) {
    const plain = `Working, but quiet for ${span}`;
    return { body: plain, plain };
  }
  return { body: `Still running after ${span}: ${quiet.command}`, plain: `A command is still running after ${span}` };
}

export { spanShort, quietShort, quietText, quietAlert };
