// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog of a project's agent setup (agent-setup/service.ts): what differs
// from what was last reviewed, and the review. For the computer's windows only.
import type { AgentSetupAccepted, AgentSetupChanges } from '../../common/ipc/agent-setup-api';
import type { AgentSetup } from '../agent-setup/service';
import type { IpcMainLike } from './handler-types';

export function registerAgentSetup(ipcMain: IpcMainLike, setup: Pick<AgentSetup, 'changes' | 'accept'>): void {
  ipcMain.handle('get-agent-setup-changes', (_event: unknown, projectId: unknown): AgentSetupChanges => setup.changes(String(projectId)));
  ipcMain.handle('accept-agent-setup', (_event: unknown, projectId: unknown, hash: unknown): AgentSetupAccepted => (
    setup.accept(String(projectId), String(hash))));
}
