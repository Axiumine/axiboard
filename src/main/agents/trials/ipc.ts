// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window asks about the trials (src/common/ipc/agents-trials-api.d.ts). Every argument comes from a page and is
// checked here or by the service; a wrong one, or a failure, is answered with `{ error }`.

import type { TrialDraftRequest } from '../../../common/ipc/agents-trials-api';
import { fieldsOf, messageOf } from '../../../common/unknown-values';
import type { IpcMainLike } from '../../ipc/handler-types';
import type { AgentTrials } from './service';

type Answer = (...args: unknown[]) => unknown;

const DONE = { ok: true };

function textOf(value: unknown): string {
  if (typeof value !== 'string' || !value || value.length > 4096 || value.includes('\u0000')) throw new Error('This is not a request of the trials.');
  return value;
}

function draftRequest(value: unknown): TrialDraftRequest {
  const { projectId, folder, head, base, title } = fieldsOf(value);
  const ref = textOf(head);
  if (ref.startsWith('-')) throw new Error('This is not a commit.');
  return { projectId: textOf(projectId), folder: textOf(folder), head: ref, title: textOf(title), ...(base ? { base: textOf(base) } : {}) };
}

/** Each channel with what answers it. */
function handlers(trials: AgentTrials): Record<string, Answer> {
  return {
    'get-agent-trials': (id) => trials.overview(textOf(id)),
    'get-agent-trial-folders': (projectId) => trials.folders(textOf(projectId)),
    'save-agent-trial': async (id, draft) => {
      await trials.save(textOf(id), draft);
      return DONE;
    },
    'remove-agent-trial': (caseId) => {
      trials.remove(textOf(caseId));
      return DONE;
    },
    'draft-agent-trial': (request) => trials.draft(draftRequest(request)),
    'plan-agent-trials': (id) => trials.plan(textOf(id)),
    'start-agent-trials': (id) => {
      trials.start(textOf(id));
      return DONE;
    },
    'stop-agent-trials': () => {
      trials.stop();
      return DONE;
    },
    'decide-agent-trials': (id, adopt) => {
      trials.decide(textOf(id), adopt === true);
      return DONE;
    },
    'propose-agent-instructions': (id, instructions) => {
      trials.propose(textOf(id), instructions);
      return DONE;
    },
    'decide-agent-proposal': (id, accept) => {
      trials.decideProposal(textOf(id), accept === true);
      return DONE;
    },
    'plan-agent-calibration': (id, projectId, folder) => trials.calibrationPlan(textOf(id), textOf(projectId), textOf(folder)),
    'start-agent-calibration': async (id, projectId, folder) => {
      await trials.calibrate(textOf(id), textOf(projectId), textOf(folder));
      return DONE;
    },
    'get-agent-results': (id) => trials.results(textOf(id)),
  };
}

export function registerAgentTrials(ipcMain: Pick<IpcMainLike, 'handle'>, trials: AgentTrials): void {
  for (const [channel, answer] of Object.entries(handlers(trials))) {
    ipcMain.handle(channel, async (_event: unknown, ...args: unknown[]) => {
      try {
        return await answer(...args);
      } catch (err) {
        return { error: messageOf(err) };
      }
    });
  }
}
