// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The part of api-table.ts about the installation: its check, the first steps in the app, and the notice of the bypass.
import type { IpcMember } from './api-table';

export const INSTALLATION_TABLE = {
  // The check of the installation (src/main/installation/ipc.ts).
  getInstallationParts: { kind: 'invoke', channel: 'get-installation-parts', args: [] },
  checkInstallationPart: { kind: 'invoke', channel: 'check-installation-part', args: ['id'] },
  showLog: { kind: 'invoke', channel: 'show-log', args: [] },
  // The first steps (src/main/onboarding.ts).
  getFirstSteps: { kind: 'invoke', channel: 'get-first-steps', args: [] },
  endFirstSteps: { kind: 'invoke', channel: 'end-first-steps', args: [] },
  // The notice that Claude runs in Bypass mode (src/main/bypass-notice.ts).
  getBypassNotice: { kind: 'invoke', channel: 'get-bypass-notice', args: [] },
  endBypassNotice: { kind: 'invoke', channel: 'end-bypass-notice', args: [] },
} as const satisfies Record<string, IpcMember>;
