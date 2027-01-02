// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu of an agent: on its page, and on its name in the session map.
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import type { MenuItem } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { startOrTell, startProjects, targetOf } from './agent-actions';
import { deleteAgent, duplicateAgent, setAgentStatus } from './agent-changes';
import { openExportDialog } from './ExportDialog';
import { openAgentPage } from './agents-page';
import { agentsData } from './agents-view-state';
import { REPOSITORY_WORDS } from './repository-words';
import { openRepositoryShare } from './RepositoryShareDialog';
import { whyNotStartable } from './startable';

/** Duplicate, Export, share through a repository, Archive and Delete. `opener` has the keyboard again when the dialog closes. */
export function agentChangeItems(agent: Pick<AgentProfile, 'id' | 'name' | 'status'>, opener: HTMLElement | null = null): MenuItem[] {
  const isArchived = agent.status === 'archived';
  return [
    { label: 'Duplicate', icon: PICONS.file(13), onClick: () => void duplicateAgent(agent.id) },
    { label: 'Export…', icon: PICONS.folder(13), onClick: () => openExportDialog(agent) },
    { label: REPOSITORY_WORDS.share, icon: PICONS.branch(13), onClick: () => openRepositoryShare({ what: 'agent', id: agent.id, name: agent.name }, { opener }) },
    { label: isArchived ? 'Unarchive' : 'Archive', icon: PICONS.archive(13), onClick: () => void setAgentStatus(agent.id, isArchived ? 'active' : 'archived') },
    { sep: true },
    { label: 'Delete…', icon: PICONS.trash(13), danger: true, onClick: () => void deleteAgent(agent) },
  ];
}

/** All of it, away from the agent's page; nothing for an agent that was deleted. */
export function agentMenuItems(id: string | null): MenuItem[] {
  const agent = agentsData.get().rows.find((row) => row.id === id);
  if (!agent) return [];
  const reason = whyNotStartable(agent);
  const starts = startProjects().map((project) => ({ label: project.name, onClick: () => startOrTell(agent, targetOf(project)) }));
  return [
    { head: agent.name },
    reason || !starts.length ? { label: 'New session', icon: PICONS.plus(13), disabled: true, hint: reason } : { label: 'New session', icon: PICONS.plus(13), submenu: starts },
    { label: 'Open agent', icon: PICONS.link(13), onClick: () => openAgentPage(agent.id) },
    { sep: true },
    ...agentChangeItems(agent),
  ];
}
