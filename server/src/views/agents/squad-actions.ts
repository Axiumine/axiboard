// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with a squad from its row, in the Agents list and in Agents & Squads.
import type { SquadRow } from '@axiboard/shared/agent-squads';
import { ADD_PROJECT_FOR_SESSION } from '@axiboard/shared/agents-actions-text';
import { deleteSquadQuestion, restoreSquadQuestion, RESTORE_QUESTIONS, type AgentsQuestion } from '@axiboard/shared/agents-squads-text';
import type { Project } from '@axiboard/shared/remote/dto';
import type { Dialogs, Navigation } from '../../ui/contract';
import type { Link } from '../../link/link';
import { plainText } from '../../ui/plain-text';
import { accepted, attempt } from '../../ui/attempt';
import { pickProject } from './project-pick';

export interface SquadDeps {
  readonly link: Link;
  readonly dialogs: Dialogs;
  readonly navigation: Navigation;
  readonly reload: () => void;
}

/** A change asked of the engine, then the list as it is after it. */
async function changed(deps: SquadDeps, run: () => Promise<unknown>): Promise<void> {
  await attempt(deps.dialogs, async () => accepted(await run()));
  deps.reload();
}

async function agreed({ dialogs }: SquadDeps, question: AgentsQuestion): Promise<boolean> {
  return dialogs.confirm({ ...question, danger: true });
}

export const duplicateSquad = (deps: SquadDeps, { id }: SquadRow): Promise<void> => changed(deps, () => deps.link.request('duplicate-agent-squad', id));

export async function deleteSquad(deps: SquadDeps, squad: SquadRow): Promise<void> {
  const shown = { ...squad, name: plainText(squad.name), usedBy: squad.usedBy.map(plainText) };
  if (await agreed(deps, deleteSquadQuestion(shown))) await changed(deps, () => deps.link.request('delete-agent-squad', squad.id));
}

export async function restoreSquad(deps: SquadDeps, squad: SquadRow): Promise<void> {
  if (await agreed(deps, restoreSquadQuestion({ name: plainText(squad.name) }))) await changed(deps, () => deps.link.request('restore-agent-squad', squad.id));
}

export async function restoreSquads(deps: SquadDeps): Promise<void> {
  if (await agreed(deps, RESTORE_QUESTIONS.squads)) await changed(deps, () => deps.link.request('restore-default-squads'));
}

export async function copySquad({ link, dialogs }: SquadDeps, { id }: SquadRow, copy: (text: string) => boolean): Promise<void> {
  await attempt(dialogs, async () => copy(accepted(await link.request('get-agents-file', 'squads', id)).text));
}

export const editSquad = ({ navigation }: Pick<SquadDeps, 'navigation'>, id?: string): void => navigation.open('agents.squad', id === undefined ? {} : { focusOn: { id } });

/** "New squad…" with this squad chosen, in the project picked. */
export async function startSquad({ dialogs, navigation }: SquadDeps, { id }: SquadRow, projects: readonly Project[]): Promise<void> {
  const project = await pickProject(dialogs, projects, { title: 'New squad in', none: ADD_PROJECT_FOR_SESSION });
  if (project) navigation.open('sessions.squad', { projectId: project.id, focusOn: { preset: id } });
}
