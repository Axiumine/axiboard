// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni

/** A line that differs, as it may be shown: the secrets are out already. */
export interface AgentSetupLine {
  sign: '+' | '-' | '~';
  text: string;
  /** Where it is, or where it was for a removed one; none for what says something of a whole file. */
  line?: number;
}

export interface AgentSetupFile {
  /** From the project's folder; an attached folder's file starts with the folder's name. */
  path: string;
  absolute: string;
  status: 'added' | 'removed' | 'changed';
  /** The same lines in another order. */
  reordered: boolean;
  lines: AgentSetupLine[];
}

/** `hash` names this state of the files: accepting it is refused once they say something else. */
export type AgentSetupChanges =
  | { ok: true; project: string; hash: string; files: AgentSetupFile[] }
  | { ok: false; error: string };

/** `error` is CHANGED when the files are no longer those that were shown. */
export type AgentSetupAccepted = { ok: true } | { ok: false; error: string };

/** The part of window.api for the warning about a project's agent setup (src/main/ipc/agent-setup.ts). */
export interface AgentSetupApi {
  getAgentSetupChanges(projectId: string): Promise<AgentSetupChanges>;
  acceptAgentSetup(projectId: string, hash: string): Promise<AgentSetupAccepted>;
  /** The warning's notification was clicked. */
  onOpenAgentSetup: (callback: (projectId: string) => void) => () => void;
}
