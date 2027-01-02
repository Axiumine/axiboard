// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// read_workboard and update_workboard, beside the tools a session has. Put under the agents' decorator, so that the limit
// of an agent's session holds for them too. No app outside Axiboard, and not the voice, comes this way.
import type { Asker } from '../merge-queue/session-bridge';
import type { CallOutcome, SessionControl } from '../session-control';
import type { Tool } from '../tool-schema';
import { FAILED, Refusal } from '../session-control-messages';
import { WorkboardError } from './store';
import type { WorkboardService } from './service';
import { ownProject, type Where, type WorkboardHost } from './tools-access';
import { fail, record, type Args } from './tools-args';
import { aboutWidgets, readBoard } from './tools-read';
import { READ_WORKBOARD, UPDATE_WORKBOARD, WORKBOARD_TOOLS } from './tools-schema';
import { updateBoard } from './tools-update';

/** The app's Workboard, once app/workboard-wiring.ts has made it; until then the tools say they cannot reach it. */
export const workboard: { service: WorkboardService | null } = { service: null };

type Core = SessionControl & { toolsFor(asker: Asker): Promise<Tool[]> };

interface Call {
  name: string;
  callerId: string;
  args: Args;
  signal?: AbortSignal | undefined;
}

/**
 * The project to read: the caller's own, or one it names and may look into. The core says who may, and finds it by its
 * name, as it does for the list of a project's sessions.
 */
async function projectToRead(control: Core, host: WorkboardHost, service: WorkboardService, { callerId, args }: Call): Promise<string> {
  const given = args['project'];
  if (typeof given !== 'string' || given === '') return ownProject(host, callerId);
  const may = await control.call(callerId, 'list_sessions', { scope: 'project', project: given });
  if (!may.ok) return fail(may.error);
  return service.projectNamed(given) ?? fail(`No project named "${given}".`);
}

async function answer(control: Core, host: WorkboardHost, call: Call): Promise<CallOutcome> {
  const { name, callerId, args, signal } = call;
  const service = workboard.service ?? fail('Axiboard cannot reach the Workboard now.');
  const where = (projectId: string): Where => ({ service, host, callerId, projectId });
  if (name === UPDATE_WORKBOARD.name) return { ok: true, value: await updateBoard(where(ownProject(host, callerId)), args, signal) };
  const text = aboutWidgets(args) ?? readBoard(where(await projectToRead(control, host, service, call)), args);
  return { ok: true, text };
}

async function run(control: Core, host: WorkboardHost, call: Omit<Call, 'args'> & { args: unknown }): Promise<CallOutcome> {
  try {
    return await answer(control, host, { ...call, args: record(call.args ?? {}, 'The arguments') });
  } catch (err) {
    if (err instanceof WorkboardError || err instanceof Refusal) return { ok: false, error: err.message };
    host.log.error(`[workboard] ${call.name} failed`, err);
    return { ok: false, error: FAILED };
  }
}

export function withWorkboardTools<Control extends Core>(control: Control, host: WorkboardHost): Control {
  // Over the core itself, as the screen's tools are (screen/screen-tools.ts).
  return Object.assign(Object.create(control) as Control, {
    async call(callerId: string, name: string, args: unknown, context?: { signal?: AbortSignal }): Promise<CallOutcome> {
      if (name !== READ_WORKBOARD.name && name !== UPDATE_WORKBOARD.name) return control.call(callerId, name, args, context);
      const caller = control.checkCaller(callerId);
      return caller.ok ? run(control, host, { name, callerId: caller.callerId, args, signal: context?.signal }) : caller;
    },
    async toolsFor(asker: Asker): Promise<Tool[]> {
      return [...(await control.toolsFor(asker)), ...WORKBOARD_TOOLS];
    },
  });
}
