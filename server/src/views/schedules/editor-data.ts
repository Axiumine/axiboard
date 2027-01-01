// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the editor of a task needs before it draws its form.
import { REVIEW_PROMPT } from '@axiboard/shared/activity-text';
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { Project, Schedule } from '@axiboard/shared/remote/dto';
import type { Harness } from '@axiboard/shared/remote/dto-files';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Link } from '../../link/link';
import { act } from '../../ui/act';
import type { Choice, ViewTarget } from '../../ui/contract';
import { plainText } from '../../ui/kit';
import { ask } from '../agents/data';
import { readSchedules } from './schedules-data';

/** The switches of Settings › Features the editor follows. */
interface Switches {
  /** Conditions are off: none is offered, and a task with one does not start. */
  readonly conditionsOff: boolean;
  /** "Start from" is offered. */
  readonly templates: boolean;
}

export interface EditorData extends Switches {
  readonly existing: Schedule | undefined;
  /** The project of the task, and none for one outside a project. */
  readonly project: Project | undefined;
  readonly cwd: string | undefined;
  readonly harnesses: readonly Harness[];
  /** Those a task can run as, and the task's own; none where the computer has no agents. */
  readonly agents?: readonly AgentProfileRow[];
  /** What a new task starts with: the agent it was opened for, and its name, or the track. */
  readonly first: Readonly<Record<string, string>>;
}

/** Both on where the settings cannot be read, as the computer takes it. */
async function readSwitches(link: Link): Promise<Switches> {
  const answer: unknown = link.has('get-global-settings') ? await link.request('get-global-settings').catch(() => null) : null;
  const { scheduleConditions, scheduleTemplates } = fieldsOf(fieldsOf(answer).values);
  return { conditionsOff: scheduleConditions === false, templates: scheduleTemplates !== false };
}

function firstOf({ focusOn = {} }: ViewTarget): Record<string, string> {
  const { agent, name, track, review } = focusOn;
  // "Schedule…" of the Activity's review: a review each week, for the user to look over and save.
  if (review) return { name: 'Review of the harness', prompt: REVIEW_PROMPT, every: 'week' };
  return { ...(agent && name ? { agent, name } : {}), ...(track ? { trackId: track } : {}) };
}

export async function readEditor(link: Link, target: ViewTarget): Promise<EditorData> {
  const [{ schedules, projects }, harnesses, agents, switches] = await Promise.all([readSchedules(link), act(link, 'get-harnesses'), link.has('get-agents') ? ask(link, 'get-agent-profiles') : [], readSwitches(link)]);
  const { id, cwd } = target.focusOn ?? {};
  const existing = schedules.find((schedule) => schedule.id === id);
  if (id && !existing) throw new Error('This scheduled task is gone.');
  const projectId = existing ? existing.projectId : target.projectId;
  const usable = agents.filter((agent) => (agent.status === 'active' && agent.approved) || agent.id === existing?.agentProfileId);
  return { ...switches, first: firstOf(target), agents: usable, existing, project: projects.find((project) => project.id === projectId), cwd: existing?.cwd ?? cwd, harnesses };
}

/** The project folder's own place and its tracks that are still open, or the one the task is in. */
export function placeChoices({ project, existing }: EditorData): Choice[] {
  const tracks = (project?.tracks ?? []).filter((track) => track.status !== 'done' || track.id === existing?.trackId);
  return project && tracks.length ? [{ id: '', title: 'General' }, ...tracks.map((track) => ({ id: track.id, title: plainText(track.name) }))] : [];
}

/** What a task with no CLI of its own runs on. */
function blankCli(project: Project | undefined, agent: boolean): string {
  if (agent) return 'From the agent';
  return project ? 'Track default' : 'Default (Claude)';
}

/** The CLIs that are on; a task's own that is switched off stays, and says so. */
export function cliChoices({ harnesses, project, existing }: EditorData, agent: boolean): Choice[] {
  const on = harnesses.filter((one) => one.enabled).map((one) => ({ id: one.id, title: one.label }));
  const own = existing?.cli;
  const off = own && !on.some((one) => one.id === own) ? [{ id: own, title: `${own} (off in settings)` }] : [];
  return [{ id: '', title: blankCli(project, agent) }, ...on, ...off];
}
