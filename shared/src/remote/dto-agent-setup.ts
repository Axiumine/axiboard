// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The review of a project's agent setup as a paired device gets it: the lines
// the computer's dialog shows, secrets out, and none at all of local.sh.

export type DeviceAgentSetupFile = {
  path: string;
  status: 'added' | 'removed' | 'changed';
  reordered: boolean;
  lines: { sign: '+' | '-' | '~'; text: string; line?: number }[];
  /** Its text is not sent: it is read on the computer. */
  readOnComputer?: boolean;
};

export type DeviceAgentSetupChanges =
  | { ok: true; project: string; hash: string; files: DeviceAgentSetupFile[] }
  | { ok: false; error: string };
