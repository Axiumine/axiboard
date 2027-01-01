// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Running the trials, calibrating a reviewer, and what is decided of a result: each says first what it will do, and
// waits for a yes.
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import type { TrialCase, TrialRun } from '@axiboard/shared/agent-trials';
import { calibrationText, planText } from '@axiboard/shared/agents-away-trials';
import type { Project } from '@axiboard/shared/remote/dto';
import { attempt } from '../../ui/attempt';
import type { Dialogs } from '../../ui/contract';
import type { Shell } from '../../ui/hooks';
import { plainText } from '../../ui/kit';
import { request } from './data';
import { CLI_NAMES } from './model';

export interface TrialHost extends Pick<Shell, 'link' | 'dialogs'> {
  readonly agent: AgentProfile;
  /** Reads the trials again. */
  readonly again: () => void;
}

async function change({ dialogs, again }: TrialHost, work: () => Promise<unknown>): Promise<void> {
  await attempt(dialogs, work);
  again();
}

/** What a run will do, read before its yes. */
export interface RunAsked {
  readonly title: string;
  readonly text: string;
}

async function planOfRun({ link, agent }: TrialHost): Promise<RunAsked> {
  const plan = await request(link, 'plan-agent-trials', agent.id);
  return { title: `Trials of ${plainText(agent.name)}`, text: plainText(planText(agent.cli, plan, CLI_NAMES)) };
}

/** What it costs and what it runs is shown before it starts. */
export const askRun = (host: TrialHost, show: (asked: RunAsked) => void): Promise<void> => change(host, async () => show(await planOfRun(host)));

/** The yes to what was read: a case changed meanwhile is read again before anything runs. */
export const startRun = (host: TrialHost, seen: RunAsked, show: (asked: RunAsked) => void): Promise<void> =>
  change(host, async () => {
    const now = await planOfRun(host);
    if (now.text !== seen.text) {
      show(now);
      host.dialogs.notice('It changed while you read it: read it again.', 'error');
      return;
    }
    await request(host.link, 'start-agent-trials', host.agent.id);
  });

export const stopTrials = (host: TrialHost): Promise<void> => change(host, () => request(host.link, 'stop-agent-trials'));

/** A project, then one of its repositories; null when the user leaves. */
async function askPlace({ link, dialogs }: TrialHost, projects: readonly Project[]): Promise<{ projectId: string; folder: string } | null> {
  const open = projects.filter((project) => project.status !== 'done');
  const projectId = await dialogs.pick({ title: 'Calibrate on a repository of', choices: open.map(({ id, name }) => ({ id, title: name })) });
  if (projectId === null) return null;
  const folders = await request(link, 'get-agent-trial-folders', projectId);
  const folder = await dialogs.pick({ title: 'Repository', choices: folders.map((id) => ({ id, title: plainText(id) })) });
  return folder === null ? null : { projectId, folder };
}

export const calibrate = (host: TrialHost, projects: readonly Project[]): Promise<void> =>
  change(host, async () => {
    const { link, dialogs, agent } = host;
    const place = await askPlace(host, projects);
    if (!place) return;
    const plan = await request(link, 'plan-agent-calibration', agent.id, place.projectId, place.folder);
    const text = plainText(calibrationText(agent.name, CLI_NAMES[agent.cli], plan));
    if (!(await dialogs.confirm({ title: `Calibrate on ${plainText(place.folder)}`, text, yes: 'Calibrate', danger: true, allows: true }))) return;
    await request(link, 'start-agent-calibration', agent.id, place.projectId, place.folder);
  });

/** Adopt keeps the newer of the two versions that were compared, discard the older one. */
export const decideTrials = (host: TrialHost, run: TrialRun, adopt: boolean): Promise<void> =>
  change(host, async () => {
    const [before, after] = run.labels;
    const asked: Parameters<Dialogs['confirm']>[0] = adopt ? { title: `Adopt ${after}?`, text: `The instructions are ${after} from now on.`, yes: 'Adopt', allows: true } : { title: `Discard ${after}?`, text: `${after} is dropped and the instructions are ${before}.`, yes: 'Discard', danger: true };
    if (!(await host.dialogs.confirm(asked))) return;
    await request(host.link, 'decide-agent-trials', host.agent.id, adopt);
  });

export const removeCase = (host: TrialHost, one: TrialCase): Promise<void> =>
  change(host, async () => {
    if (!(await host.dialogs.confirm({ title: `Delete the case “${plainText(one.name)}”?`, text: plainText(one.request), yes: 'Delete', danger: true }))) return;
    await request(host.link, 'remove-agent-trial', one.id);
  });
