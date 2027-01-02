// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which codebase-memory-mcp the computer runs, chosen from a paired device:
// among the programs the computer found, or any file of it, as the desktop's
// window picks one in a native dialog. That file is run once with --version, and
// kept only when it answers with one. It gives a device no new power: a paired
// device types into terminals and starts sessions.

type Found = { path: string; source: string; version: string; ok: boolean };
type Knowledge = {
  binary(): { binary: { found: { path: string } | null }; settings: { binaryPath: string | null } };
  setGlobalSettings(patch: { binaryPath: string }): unknown;
};

type Locator = { listCbm(options: { configured: string | null }): Found[]; readVersion(file: string): number[] | null };

// Read at call time: the modules are set up after the remote API's methods are listed.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS, set up by main after the remote methods are listed
const knowledge = (): Knowledge => require('./knowledge') as Knowledge;
// eslint-disable-next-line @typescript-eslint/no-require-imports -- CommonJS, as knowledge.ts loads it
const locator = (): Locator => require('./cbm-locator') as Locator;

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

/** Run this file of the computer, once it says its version as codebase-memory-mcp does. */
export function useKnowledgeProgramFile(_device: unknown, file: string): unknown {
  if (!locator().readVersion(file)) return { error: 'This file does not say a version of codebase-memory-mcp' };
  return knowledge().setGlobalSettings({ binaryPath: file });
}
