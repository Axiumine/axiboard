// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the computer says of a start there: the folder's settings, what the checks before a start find, and the command a
// new worktree of the project runs.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { isRecord } from '@axiboard/shared/is-record';
import type { Project } from '@axiboard/shared/remote/dto';
import type { WorktreeSettings } from '@axiboard/shared/remote/dto-git';
import { fieldsOf } from '../../../../src/common/unknown-values';
import type { Link } from '../../link/link';
import { useLoaded } from '../../ui/hooks';
import { ask } from '../agents/data';
import { SETTINGS_EVENTS } from '../settings/store';
import { askingLines, postCreateOf, type Plan } from './hand-over-text';

const isSettings = (value: unknown): value is WorktreeSettings => isRecord(value) && typeof value['postCreateCmd'] === 'string';

async function worktreeSettings(link: Link, projectId: string): Promise<WorktreeSettings | null> {
  if (!link.has('get-worktree-settings')) return null;
  const answer = await link.request('get-worktree-settings', projectId);
  const settings = isRecord(answer) ? answer['settings'] : null;
  return isSettings(settings) ? settings : null;
}

interface Where {
  readonly project: Project;
  readonly agent: AgentProfileRow;
  readonly repository: string;
}

export async function readPlan(link: Link, { project, agent, repository }: Where): Promise<Pick<Plan, 'folder' | 'check' | 'postCreate'>> {
  const [folder, check, worktrees] = await Promise.all([link.request('get-effective-settings', project.root), ask(link, 'check-agent-start', { profileId: agent.id, projectId: project.id, projectPath: repository, cli: agent.cli }), worktreeSettings(link, project.id)]);
  return { folder: isRecord(folder) ? folder : {}, check, postCreate: postCreateOf(worktrees, agent.cli) };
}

/** What is said of the chosen agent's mode in that project; while the folder is not read, of the agent's own alone. */
export function useAskingMode(root: string, agent: AgentProfileRow): string[] {
  const folder = useLoaded(`hand-over-folder:${root}`, (link) => link.request('get-effective-settings', root), SETTINGS_EVENTS);
  return askingLines(agent, fieldsOf(folder.data));
}
