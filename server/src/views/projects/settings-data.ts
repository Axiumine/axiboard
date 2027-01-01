// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the settings of a project show beside the project itself.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import type { ActivitySettings } from '@axiboard/shared/activity-types';
import type { ClaudeAccount, Project } from '@axiboard/shared/remote/dto';
import type { Harness } from '@axiboard/shared/remote/dto-files';
import type { FolderGit } from '@axiboard/shared/remote/dto-git';
import { projectSpaceText } from '@axiboard/shared/maintenance-text';
import { accepted } from '../../ui/attempt';
import { useLoaded } from '../../ui/hooks';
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
  /** What the Data group says of the room the project takes; null where the engine keeps no such count. */
  readonly space: string | null;
}

export function useProjectSettings(project: Project): { data: SettingsData; reload: () => void } {
  const { id } = project;
  const git = useFolderGit(project);
  const accounts = useLoaded('project-accounts', async (link) => (link.has('get-claude-accounts') ? (await link.request('get-claude-accounts')).accounts : []), ['claude-accounts-changed']);
  const harnesses = useLoaded('project-harnesses', async (link) => (link.has('get-harnesses') ? link.request('get-harnesses') : []));
  const agents = useAgents();
  const defaults = useLoaded(`project-default-agent:${id}`, async (link) => (link.has('get-agents') ? (await ask(link, 'get-agent-defaults', id)).project : null), CHANGES);
  const activity = useLoaded(`project-activity:${id}`, async (link) => (link.has('get-activity-settings') ? accepted(await link.request('get-activity-settings', id)) : null), ['activity-changed']);
  const size = useLoaded(`project-size:${id}`, async (link) => (link.has('get-project-data') ? projectSpaceText((await readProjectData(link, id)).bytes) : null), ['database-changed']);
  const data: SettingsData = {
    project,
    git,
    accounts: accounts.data ?? [],
    harnesses: harnesses.data ?? [],
    agents: agents.data ?? [],
    defaultAgent: defaults.data ?? '',
    activity: activity.data ?? null,
    space: size.data === undefined ? (size.error ?? 'Reading…') : size.data,
  };
  const reload = (): void => {
    for (const read of [accounts, agents, defaults, activity, size]) read.reload();
  };
  return { data, reload };
}
