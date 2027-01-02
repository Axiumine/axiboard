// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the settings of a project show beside the project itself.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { ActivitySettings } from '@axiboard/shared/activity-types';
import type { ClaudeAccount, Project } from '@axiboard/shared/remote/dto';
import type { Harness } from '@axiboard/shared/remote/dto-files';
import type { FolderGit } from '@axiboard/shared/remote/dto-git';
import { projectSpaceText } from '@axiboard/shared/maintenance-text';
import { formatBytes } from '@axiboard/shared/usage-chart';
import { accepted } from '../../ui/attempt';
import { useLoaded, type Loaded } from '../../ui/hooks';
import { ask, CHANGES, useAgents } from '../agents/data';
import { readProjectData } from '../database/data';
import { useFolderGit } from './folder-git';

export interface SettingsData {
  readonly project: Project;
  readonly git: Readonly<Partial<Record<string, FolderGit>>>;
  readonly accounts: readonly ClaudeAccount[];
  readonly harnesses: readonly Harness[];
  readonly agents: readonly AgentProfileRow[];
  /** The id of the project's default agent, '' for none. */
  readonly defaultAgent: string;
  /** Null while it is not read, and where the engine keeps no activity. */
  readonly activity: ActivitySettings | null;
  /**
   * What the Data group says of the room the project takes: the row's few words, which keep the number at 80 columns, and
   * the whole sentence under the list. Null where the engine keeps no such count.
   */
  readonly space: { readonly detail: string; readonly help?: string } | null;
}

function spaceOf({ data, error }: Pick<Loaded<number | null>, 'data' | 'error'>): SettingsData['space'] {
  if (data === undefined) return { detail: error ?? 'Reading…' };
  return data === null ? null : { detail: `About ${formatBytes(data)} of the database`, help: projectSpaceText(data) };
}

export function useProjectSettings(project: Project): { data: SettingsData; reload: () => void } {
  const { id } = project;
  const git = useFolderGit(project);
  const accounts = useLoaded('project-accounts', async (link) => (link.has('get-claude-accounts') ? (await link.request('get-claude-accounts')).accounts : []), ['claude-accounts-changed']);
  const harnesses = useLoaded('project-harnesses', async (link) => (link.has('get-harnesses') ? await link.request('get-harnesses') : []));
  const agents = useAgents();
  const defaults = useLoaded(`project-default-agent:${id}`, async (link) => (link.has('get-agents') ? (await ask(link, 'get-agent-defaults', id)).project : null), CHANGES);
  const activity = useLoaded(`project-activity:${id}`, async (link) => (link.has('get-activity-settings') ? accepted(await link.request('get-activity-settings', id)) : null), ['activity-changed']);
  const size = useLoaded(`project-size:${id}`, async (link) => (link.has('get-project-data') ? (await readProjectData(link, id)).bytes : null), ['database-changed']);
  const data: SettingsData = {
    project,
    git,
    accounts: accounts.data ?? [],
    harnesses: harnesses.data ?? [],
    agents: agents.data ?? [],
    defaultAgent: defaults.data ?? '',
    activity: activity.data ?? null,
    space: spaceOf(size),
  };
  const reload = (): void => {
    for (const read of [accounts, agents, defaults, activity, size]) read.reload();
  };
  return { data, reload };
}
