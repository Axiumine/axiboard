// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Harness registry.
//
// A "harness" is a CLI that drives a model and records its sessions on disk —
// `claude`, and (next) `codex`. Each one owns its transcript layout, its
// transcript format, and its launch flags; the rest of the app addresses them
// only through the shape below.
//
// Note the name: `agent` already means a Claude *subagent* elsewhere in this
// codebase (session_cache.agentId, subagentType), so a harness is deliberately
// not called an agent.
//
// Every harness implements `interface Harness` (harnesses/types.ts): its id,
// label and binary, its folder namespace, the transcript layout and format,
// and its launch flags. A harness that keeps its sessions in a database rather
// than one file each (OpenCode) also implements the optional stamps and the
// viewer reader described there.

import type { Harness, SessionRow } from './types';
import { present } from '../../common/present';

// require(), not import: each harness module is a plain CommonJS object whose
// functions the tests reassign, and its type comes from the interface.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- it exports through module.exports: an import has no type for it, nor the object whose functions the tests reassign
const claude = require('./claude') as Harness;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- it exports through module.exports: an import has no type for it, nor the object whose functions the tests reassign
const codex = require('./codex') as Harness;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- it exports through module.exports: an import has no type for it, nor the object whose functions the tests reassign
const opencode = require('./opencode') as Harness;

// Registration order is display order: every list of CLIs is built from it.
const HARNESSES: Record<string, Harness> = { [claude.id]: claude, [codex.id]: codex, [opencode.id]: opencode };

const DEFAULT_HARNESS: string = claude.id;

/** Look up a harness by id, falling back to Claude for rows written before
 *  the harness column existed (and for any unknown value). */
function getHarness(harnessId: string | null | undefined): Harness {
  return HARNESSES[String(harnessId)] || present(HARNESSES[DEFAULT_HARNESS], 'default CLI');
}

/** Every registered harness, whether or not it is usable here. */
function allHarnesses(): Harness[] {
  return Object.values(HARNESSES);
}

/** Harnesses that can actually be used on this machine. */
function availableHarnesses(): Harness[] {
  return allHarnesses().filter((h) => h.available());
}

/**
 * Which harness a session_cache.folder key belongs to.
 *
 * Keys are namespaced by prefix so one column can address every harness's
 * layout. Claude's keys are unprefixed (encoded project paths), so it is the
 * fallback — which also makes rows written before this existed resolve
 * correctly without a backfill.
 */
function harnessForFolder(folder: unknown): Harness {
  for (const h of allHarnesses()) {
    if (h.folderPrefix && String(folder).startsWith(h.folderPrefix)) return h;
  }
  return getHarness(DEFAULT_HARNESS);
}

/** Absolute transcript path for a cached session row. */
function transcriptPath(row: Partial<SessionRow>): string | null {
  return getHarness(row.runtime).transcriptPath(row);
}

/**
 * What an OSC 9;4 progress report means for a session's busy state.
 *
 * `4;1/2/3` start or update progress, `4;0` ends it. The catch is that `4;0`
 * also arrives when nothing was running, and any child process in the PTY can
 * emit these — so it only clears a busy state the terminal title does not
 * currently contradict. The title comes from the CLI itself and is the more
 * trustworthy signal; a subprocess's progress bar must never be able to report
 * the CLI as idle while it is visibly working.
 */
function progressBusyState({ level, titleBusy }: { level?: unknown; titleBusy?: boolean }): 'busy' | 'idle' | null {
  if (level === '0') return titleBusy ? null : 'idle';
  if (level === '1' || level === '2' || level === '3') return 'busy';
  return null;
}

const api = {
  HARNESSES,
  DEFAULT_HARNESS,
  progressBusyState,
  getHarness,
  allHarnesses,
  availableHarnesses,
  harnessForFolder,
  transcriptPath,
};
Object.assign(module, { exports: api }); // module.exports itself would be untyped (`any`)
