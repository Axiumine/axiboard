// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks before it starts a session of an agent (checkAgentStart). The request comes from a page and is read
// field by field; a wrong one, or a failure, is answered with `{ error }`.

import { AGENT_CLIS } from '../../../shared/src/agent-profile';
import type { AgentStartRequest } from '../../common/ipc/agents-api';
import { fieldsOf, messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import type { AgentStartCheck } from './preflight';

const MAX_ID = 200;
const MAX_PATH = 4096;

function textOf(value: unknown, most: number): string {
  if (typeof value !== 'string' || value.length > most || value.includes('\0')) throw new Error('This is not a request to start an agent.');
  return value;
}

/** An unknown field is left out, so that a page cannot say what only main knows of a start. */
function requestOf(value: unknown): AgentStartRequest {
  const { profileId, projectId, projectPath, cli, claudeConfigDir, readOnly } = fieldsOf(value);
  const asked = AGENT_CLIS.find((one) => one === cli);
  if (cli !== undefined && !asked) throw new Error('Invalid CLI');
  return {
    profileId: textOf(profileId, MAX_ID),
    projectId: projectId === null ? null : textOf(projectId, MAX_ID),
    projectPath: textOf(projectPath, MAX_PATH),
    ...(asked && { cli: asked }),
    ...(readOnly === true && { readOnly }),
    ...(claudeConfigDir !== undefined && { claudeConfigDir: textOf(claudeConfigDir, MAX_PATH) }),
  };
}

export function registerAgentPreflight(ipcMain: Pick<IpcMainLike, 'handle'>, preflight: AgentStartCheck): void {
  ipcMain.handle('check-agent-start', async (_event: unknown, request: unknown) => {
    try {
      return await preflight.check(requestOf(request));
    } catch (err) {
      return { error: messageOf(err) };
    }
  });
}
