// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which codebase-memory-mcp the computer runs, chosen from a paired device. The
// desktop's window picks any file in a native dialog; a device only names one of
// the programs the computer itself found, so it can never make it run another.

type Found = { path: string; source: string; version: string; ok: boolean };
type Knowledge = {
  binary(): { binary: { found: { path: string } | null }; settings: { binaryPath: string | null } };
  setGlobalSettings(patch: { binaryPath: string }): unknown;
};

// Read at call time: the modules are set up after the remote API's methods are listed.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS, set up by main after the remote methods are listed
const knowledge = (): Knowledge => require('./knowledge') as Knowledge;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS, as knowledge.ts loads it
const locator = (): { listCbm(options: { configured: string | null }): Found[] } => require('./cbm-locator') as { listCbm(options: { configured: string | null }): Found[] };

/** The programs found, the one that runs marked. */
export function listKnowledgePrograms(): { ok: true; programs: Array<Found & { inUse: boolean }> } {
  const { binary, settings } = knowledge().binary();
  const programs = locator().listCbm({ configured: settings.binaryPath });
  return { ok: true, programs: programs.map((program) => ({ ...program, inUse: program.path === binary.found?.path })) };
}

/** Run one of the programs found; '' is the default again, as "Use the default" on the desktop. */
export function useKnowledgeProgram(_device: unknown, file: string): unknown {
  if (file && !listKnowledgePrograms().programs.some((program) => program.path === file)) return { error: 'This is not one of the programs found on the computer' };
  return knowledge().setGlobalSettings({ binaryPath: file });
}
