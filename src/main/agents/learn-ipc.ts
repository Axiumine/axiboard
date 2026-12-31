// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks of the questions that write proposals (AgentLearnApi in src/common/ipc/agents-learn-api.d.ts).
// Every argument comes from a page and is checked in learn.ts; a refusal is answered with `{ error }`.

import { messageOf } from '../../common/unknown-values';
import type { IpcMainLike } from '../ipc/handler-types';
import type { AgentLearning } from './learn';

export function registerAgentLearning(ipcMain: Pick<IpcMainLike, 'handle'>, learning: AgentLearning): void {
  const handle = (channel: string, run: (...args: unknown[]) => unknown): void => {
    ipcMain.handle(channel, async (_event: unknown, ...args: unknown[]) => {
      try {
        return await run(...args);
      } catch (err) {
        return { error: messageOf(err) };
      }
    });
  };
  handle('prepare-agent-learn', (request) => learning.prepare(request));
  handle('send-agent-learn', (jobId) => learning.send(jobId));
  handle('cancel-agent-learn', (jobId) => {
    learning.cancel(jobId);
    return { ok: true };
  });
  handle('apply-agent-learn', (jobId, choice) => ({ ok: true, ...learning.apply(jobId, choice) }));
}
