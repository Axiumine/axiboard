// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The methods that only the computer has: here the terminal interface is the computer. They go straight to the engine's own
// IPC handlers. This list is closed on purpose, and the phone's (src/main/remote-api.ts) never grows because of it.
import type { AgentComputerMethods } from './agent-methods';

/** The channels, with what they take and give. The types of the answers are narrowed by the view that uses them. */
export interface ComputerMethods extends AgentComputerMethods {
  'remote-access-status': () => unknown;
  'remote-access-set-enabled': (enabled: boolean) => unknown;
  'remote-access-set-port': (port: number) => unknown;
  'remote-access-start-pairing': (asLink: boolean) => unknown;
  'remote-access-cancel-pairing': () => unknown;
  'remote-access-list-devices': () => unknown;
  'remote-access-revoke-device': (id: string) => unknown;
  'remote-tunnel-setup': (provider: string, params: Record<string, unknown>) => unknown;
  'remote-tunnel-remove': (provider: string, params: Record<string, unknown>) => unknown;
  'external-apps-state': () => unknown;
  'external-apps-set-on': (isOn: boolean) => unknown;
  'external-apps-add': (asked: Record<string, unknown>) => unknown;
  'external-apps-update': (id: string, asked: Record<string, unknown>) => unknown;
  'external-apps-renew': (id: string) => unknown;
  'external-apps-remove': (id: string) => unknown;
  /** The names of all the files of the folders, as Go to File reads them (src/main/quick-open.ts). */
  'list-project-file-names': (folders: string[]) => { folder: string; files: string[] }[];
  // Installer editing. The desktop app asks for the file in a dialog: here the path comes with the call.
  'save-installer': (id: string | null, fields: Record<string, unknown>) => unknown;
  'export-installers': (filePath: string) => unknown;
  'import-installers': (filePath: string) => unknown;
  'license-documents-list': () => unknown;
  'license-documents-read': (id: string) => unknown;
  /** As the window saves a task: with its agent (`agentProfileId`), which a phone cannot set. */
  'create-schedule': (spec: Record<string, unknown>) => unknown;
  'update-schedule': (id: string, patch: Record<string, unknown>) => unknown;
  /** The user's yes to a task that starts by itself in Bypass, for the condition they were shown: no phone gives it. */
  'allow-schedule-bypass': (id: string, condition: unknown, allowed: boolean) => unknown;
}

export type ComputerMethod = keyof ComputerMethods;
export type ComputerParams<M extends ComputerMethod> = Parameters<ComputerMethods[M]>;
export type ComputerResult<M extends ComputerMethod> = ReturnType<ComputerMethods[M]>;
