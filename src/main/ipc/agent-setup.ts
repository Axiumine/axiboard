// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The dialog of a project's agent setup (agent-setup/service.ts): what differs
// from what was last reviewed, and the review. A paired device gets the same
// (remote-api.ts), without a line of local.sh.
import path from 'path';
import type { DeviceAgentSetupChanges, DeviceAgentSetupFile } from '../../../shared/src/remote/dto-agent-setup';
import type { AgentSetupAccepted, AgentSetupChanges, AgentSetupFile } from '../../common/ipc/agent-setup-api';
import type { AgentSetup } from '../agent-setup/service';
import type { IpcMainLike } from './handler-types';

/** A file as a device gets it: where it is on this computer stays here, and so does what local.sh says. */
function forDevice({ path: shown, status, reordered, lines }: AgentSetupFile): DeviceAgentSetupFile {
  const file = { path: shown, status, reordered };
  return path.basename(shown).toLowerCase() === 'local.sh' ? { ...file, lines: [], readOnComputer: true } : { ...file, lines };
}

export function registerAgentSetup(ipcMain: IpcMainLike, setup: Pick<AgentSetup, 'changes' | 'accept'>): void {
  ipcMain.handle('get-agent-setup-changes', (_event: unknown, projectId: unknown): AgentSetupChanges => setup.changes(String(projectId)));
  ipcMain.handle('get-agent-setup-changes-device', (_event: unknown, projectId: unknown): DeviceAgentSetupChanges => {
    const answer = setup.changes(String(projectId));
    return answer.ok ? { ...answer, files: answer.files.map(forDevice) } : answer;
  });
  ipcMain.handle('accept-agent-setup', (_event: unknown, projectId: unknown, hash: unknown): AgentSetupAccepted => (
    setup.accept(String(projectId), String(hash))));
}
