// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The places the command palette goes to by their names, among its commands once something is typed: the tabs of the project on
// screen, the projects (in the main window) and the open sessions, which >! lists on their own.
import { cleanDisplayName } from '../../ui/utils';
import { app, openSessions, sessionMap } from '../../app/shell/state';
import { projectWindow, sessionWindow } from '../../app/shell/window-mode';
import { showSession } from '../../terminal/terminal-manager';
import { openAgentPage } from '../agent-profiles/agents-page';
import { agentsData } from '../agent-profiles/agents-view-state';
import { projectViewerEl } from '../project-page/shell-state';
import { selectProject } from '../projects/drawers-render';
import { withReveal } from '../sidebar/reveal';
import type { PaletteCommand } from './palette-commands';

const jump = (id: string, label: string, group: string, run: () => unknown): PaletteCommand => ({ id, label, group, keys: '', run });

/** The tabs of the project's page on screen, by the words on their buttons. */
function projectTabs(): PaletteCommand[] {
  const buttons = [...(projectViewerEl()?.querySelectorAll<HTMLElement>('.ws-tab[data-tab]') ?? [])];
  return buttons
    .filter((button) => button.getClientRects().length > 0 && button.textContent.trim())
    .map((button) =>
      jump(`tab:${String(button.dataset.tab)}`, `Go to tab ${button.textContent.trim()}`, 'Project', () => {
        button.click();
      }),
    );
}

/** The projects of the list, in the main window, which shows them. */
function projects(): PaletteCommand[] {
  if (projectWindow() || sessionWindow()) return [];
  return app.cachedProjectTree.projects.map((project) =>
    jump(`project:${project.id}`, `Go to project ${project.name}`, 'Projects', () => {
      withReveal('selectProject', selectProject)(project.id, {});
    }),
  );
}

/** The pages of the agents, in the main window. */
function agents(): PaletteCommand[] {
  if (projectWindow() || sessionWindow()) return [];
  return agentsData.get().rows.map((agent) =>
    jump(`agent:${agent.id}`, `Go to agent ${agent.name}`, 'Agents', () => {
      openAgentPage(agent.id);
    }),
  );
}

/** The sessions open in this window, by the name the sidebar gives them: what >! lists. */
export function sessionsByName(): PaletteCommand[] {
  return [...openSessions.keys()].flatMap((id) => {
    const session = sessionMap().get(id);
    const named = [session?.name, session?.aiTitle, session?.summary].find((value): value is string => typeof value === 'string' && value !== '');
    const name = cleanDisplayName(named);
    // Its agent's name after it, so that typing that name finds it.
    const label = name && typeof session?.agentName === 'string' ? `${name} · ${session.agentName}` : name;
    return name
      ? [
          jump(`session:${id}`, label ?? name, 'Sessions', () => {
            showSession(id);
          }),
        ]
      : [];
  });
}

export function paletteJumps(): PaletteCommand[] {
  return [...projectTabs(), ...projects(), ...agents(), ...sessionsByName().map((session) => ({ ...session, label: `Go to session ${session.label}` }))];
}
