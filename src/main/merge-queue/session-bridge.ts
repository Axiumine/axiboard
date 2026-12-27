// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue's tools beside Axiboard's own: the control core with them, for the sessions they are for. A project
// without the queue sees and gets nothing of this.

import { fieldsOf, messageOf, present } from '../../common/unknown-values';
import { readArguments } from '../session-control-tools';
import type { CallOutcome, SessionControl } from '../session-control';
import type { Tool } from '../tool-schema';
import { QueueError } from './engine';
import { land, landerOf, landingStatus, refusalText, takeFailure, updateFromMain, waitForLanding, withdraw } from './landing';
import type { Lander, LandingDeps } from './landing';
import { anyQueue, placeOf, placeOfFolder } from './session-place';
import type { PlaceDeps } from './session-place';
import { QUEUE_INSTRUCTION, QUEUE_TOOLS } from './session-tools';

export type QueueSessionDeps = LandingDeps & PlaceDeps & { log: (message: string) => void };

/** Who asks what there is: a caller by its id, or only the folder of its connection. */
export interface Asker {
  callerId: string | null;
  folder?: string;
}

export interface QueueSessions {
  /** Whether the tools are for this asker. */
  isFor(asker: Asker): Promise<boolean>;
  call(callerId: string, name: string, args: unknown, signal?: AbortSignal): Promise<CallOutcome>;
}

const NOT_ON = "The merge queue is not on for this session's folder.";
const FAILED = 'Axiboard could not complete this call.';

type Run = (deps: LandingDeps, lander: Lander, args: unknown, signal?: AbortSignal) => Promise<unknown>;

const RUN = new Map<string, Run>([
  ['land', land],
  ['landing_status', landingStatus],
  ['wait_for_landing', (deps, lander, args, signal) => waitForLanding(deps, lander, Number(fieldsOf(args).timeoutSeconds), signal)],
  ['take_failure', takeFailure],
  ['withdraw', withdraw],
  ['update_from_main', updateFromMain],
]);

export function createQueueSessions(deps: QueueSessionDeps): QueueSessions {
  async function run(tool: Tool, callerId: string, args: unknown, signal?: AbortSignal): Promise<CallOutcome> {
    const checked = readArguments(tool, args);
    if ('error' in checked) return { ok: false, error: checked.error };
    const place = anyQueue(deps) ? await placeOf(deps, callerId) : null;
    if (!place) return { ok: false, error: NOT_ON };
    const lander = await landerOf(deps, place, callerId);
    // Each tool of QUEUE_TOOLS has its function (test/merge-queue-tools.test.js).
    const value = await present(RUN.get(tool.name), `function for ${tool.name}`)(deps, lander, checked.values, signal);
    return typeof value === 'string' ? { ok: true, text: value } : { ok: true, value };
  }

  return {
    async isFor({ callerId, folder }) {
      if (!anyQueue(deps)) return false;
      if (callerId !== null) return (await placeOf(deps, callerId)) !== null;
      return folder !== undefined && (await placeOfFolder(deps, folder)) !== null;
    },
    async call(callerId, name, args, signal) {
      const tool = QUEUE_TOOLS.find((one) => one.name === name);
      if (!tool) return { ok: false, error: `Unknown tool: ${name}.` };
      try {
        return await run(tool, callerId, args, signal);
      } catch (err) {
        if (err instanceof QueueError) return { ok: false, error: refusalText(err) };
        deps.log(`${name} failed: ${messageOf(err)}`);
        return { ok: false, error: FAILED };
      }
    },
  };
}

/** The control core, with the queue's tools. `queue` is null until the app has made the queue. */
export function withQueueTools(control: SessionControl, queue: () => QueueSessions | null) {
  const isFor = async (asker: Asker): Promise<boolean> => (await queue()?.isFor(asker)) ?? false;
  // Over the core itself, not a copy of it: what it has not of its own is read from it when asked.
  return Object.assign(Object.create(control) as SessionControl, {
    async call(callerId: string, name: string, args: unknown, context?: { signal?: AbortSignal }): Promise<CallOutcome> {
      const sessions = QUEUE_TOOLS.some((tool) => tool.name === name) ? queue() : null;
      if (!sessions) return control.call(callerId, name, args, context);
      const caller = control.checkCaller(callerId);
      return caller.ok ? sessions.call(caller.callerId, name, args, context?.signal) : caller;
    },
    async toolsFor(asker: Asker): Promise<Tool[]> {
      return (await isFor(asker)) ? [...control.tools(), ...QUEUE_TOOLS] : control.tools();
    },
    /** What the server's instructions say besides, '' for nothing. */
    async instructionsFor(asker: Asker): Promise<string> {
      return (await isFor(asker)) ? QUEUE_INSTRUCTION : '';
    },
  });
}
