// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with a squad from its row, in the Agents tab and in Settings.
import type { SquadRow } from '../../../../shared/src/agent-squads';
import { ADD_PROJECT_FOR_SESSION } from '../../../../shared/src/agents-actions-text';
import { deleteSquadQuestion, restoreSquadQuestion, type AgentsQuestion } from '../../../../shared/src/agents-squads-text';
import { showContextMenu, type MenuEntry } from '../../ui/context-menu';
import { alertOnTarget, confirmOnTarget } from '../../ui/overlay-target';
import { startProjects } from './agent-actions';
import { changing } from './changing';
import { pageAround } from './page-around';
import { REPOSITORY_WORDS } from './repository-words';
import { openRepositoryShare } from './RepositoryShareDialog';
import { loadSquads } from './squads-store';
import { openSquadEditor } from './SquadEditor';

export const isAgreed = ({ title, text }: AgentsQuestion): boolean => confirmOnTarget(`${title}\n\n${text}`);

/** The change, then the list as it is after it. */
export async function changeSquads<T extends object>(run: () => Promise<T | { error: string }>): Promise<void> {
  if (await changing(run)) await loadSquads();
}

async function copyJson({ id }: SquadRow): Promise<void> {
  const file = await changing(() => window.api.getAgentsFile('squads', id));
  if (file) await navigator.clipboard.writeText(file.text);
}

/** "New squad…" on this squad: at once with one project, else in the one picked from a menu under `anchor`. */
export function startSquad({ id }: SquadRow, anchor: Element): void {
  const projects = startProjects();
  const [only] = projects;
  if (!only) alertOnTarget(ADD_PROJECT_FOR_SESSION);
  else if (projects.length === 1) pageAround.squadDialog.showSquadDialog(only, id);
  else showContextMenu([{ head: 'New squad in' }, ...projects.map((project) => ({ label: project.name, onClick: () => pageAround.squadDialog.showSquadDialog(project, id) }))], { anchor });
}

/** The editor over Settings › Agents & Squads, which has the rest of what can be done with squads. */
export async function editInSettings(squad: SquadRow): Promise<void> {
  await pageAround.settingsCommands.openSettingsPage('squads');
  openSquadEditor(squad);
}

export function showSquadMenu(squad: SquadRow, anchor: HTMLElement): void {
  const { id, name, origin } = squad;
  // One that is as Axiboard brings it is on every computer already.
  const share: MenuEntry = origin !== 'default' && { label: REPOSITORY_WORDS.share, onClick: () => openRepositoryShare({ what: 'squad', id, name }, { opener: anchor }) };
  const restore: MenuEntry = origin === 'changed' && { label: 'Restore…', onClick: () => isAgreed(restoreSquadQuestion(squad)) && changeSquads(() => window.api.restoreAgentSquad(id)) };
  const items: MenuEntry[] = [
    { label: 'Duplicate', onClick: () => changeSquads(() => window.api.duplicateAgentSquad(id)) },
    { label: 'Copy JSON', onClick: () => copyJson(squad) },
    share,
    restore,
    { sep: true },
    { label: 'Delete…', danger: true, onClick: () => isAgreed(deleteSquadQuestion(squad)) && changeSquads(() => window.api.deleteAgentSquad(id)) },
  ];
  showContextMenu(items, { anchor });
}
