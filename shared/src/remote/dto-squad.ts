// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "New squad…" as a paired device asks for it.

export type SquadPresets = {
  /** Each preset's members, the lead first, with the CLI it has unless another is chosen. */
  presets: Record<string, { name: string; cli: string }[]>;
  /** The CLIs a member can have. */
  clis: string[];
};

export type SquadRequest = { projectId: string; trackId: string | null; presetId: string; goal: string; clis: Record<string, string> };

/** `error` with sessions: some did not start. */
export type SquadStarted = { sessions?: unknown[]; error?: string };
