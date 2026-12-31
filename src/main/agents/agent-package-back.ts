// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Brings an agent back as it was when it was exported whole (agent-package-whole.ts), on the user's word: approved, with
// its skills and its memories in the state they had, and used if it was. What the computer has not got (a project, a
// shortcut that is free) is settled before, and told in the preview.

import path from 'node:path';
import type { AgentMemory } from '../../../shared/src/agent-knowledge';
import type { AgentProfile, AgentRevision } from '../../../shared/src/agent-profile';
import type { ImportPlan } from './agent-package-plan';
import type { KnownProject } from './agent-package-whole';
import type { WholeAgent, WholeMemory, WholeSkill } from './agent-package-whole-parse';
import type { AgentProfiles } from './service';

/** Where a memory goes on this computer. */
export type Place = Pick<AgentMemory, 'projectId' | 'repository'>;

/** What this computer has of the places of memories. */
export interface Places {
  projects: readonly { id: string; name: string }[];
  repositories: readonly { key: string; projectIds: readonly string[] }[];
}

/** The address of a repository, that other computers know it by too; one that has none goes by its folder. */
const isShared = (key: string): boolean => !path.posix.isAbsolute(key) && !path.win32.isAbsolute(key);
const nameOfGone = ({ name, repositories }: KnownProject): string => repositories.find(isShared) ?? repositories[0] ?? (name || 'a project that is gone');

/**
 * The project with the name of the memory's, else the one that has a repository of it. With neither, the entry is kept
 * under a repository of the project, and is in the context again when that one is here. A project with none leaves the
 * name: such an entry is used once the user gives it a place.
 */
export function placeOf({ project, repository }: Pick<WholeMemory, 'project' | 'repository'>, places: Places): Place & { isHere: boolean } {
  const isKnown = (key: string): boolean => places.repositories.some((one) => one.key === key);
  if (project === null) return { projectId: null, repository, isHere: repository === null || isKnown(repository) };
  const named = places.projects.filter(({ name }) => name.toLowerCase() === project.name.toLowerCase());
  const shared = places.repositories.find(({ key }) => project.repositories.includes(key))?.projectIds[0];
  const projectId = (named.length === 1 ? named[0]?.id : undefined) ?? shared;
  if (projectId !== undefined) return { projectId, repository: null, isHere: true };
  return { projectId: null, repository: nameOfGone(project), isHere: false };
}

/** The versions it had, and the instructions it comes with when they are another one. */
function revisionsOf({ draft }: ImportPlan, { revisions }: WholeAgent, now: string): AgentRevision[] {
  const last = revisions.at(-1);
  if (last?.instructions.trimEnd() === draft.instructions) return revisions;
  return [...revisions, { revision: (last?.revision ?? 0) + 1, instructions: draft.instructions, at: now, by: 'import' }];
}

function bringSkill(agents: AgentProfiles, profileId: string, { words, isApproved, waiting, source, past }: WholeSkill): void {
  const { skillBook } = agents.knowledge;
  // One that was not approved waits here too.
  const toAsk = waiting ? { ...words, ...waiting } : words;
  if (words && isApproved) skillBook.install(profileId, words, source, { ...past, proposal: waiting });
  else if (toAsk) skillBook.importOne(profileId, toAsk, source);
}

function bringMemory(agents: AgentProfiles, profileId: string, { memory }: WholeAgent, places: Places): void {
  const { memories } = agents.knowledge;
  const idOf = new Map<number, string>();
  // An entry comes before what waits to change it.
  for (const entry of memory.toSorted((a, b) => Number(a.replaces !== null) - Number(b.replaces !== null))) {
    const replaces = entry.replaces === null ? null : idOf.get(entry.replaces);
    if (replaces === undefined) continue;
    const { number, project, ignored, ...words } = entry;
    const { projectId, repository } = placeOf({ project, repository: words.repository }, places);
    idOf.set(number, memories.bringBack(profileId, { ...words, projectId, repository, replaces }, ignored).id);
  }
}

/** `fresh` is the profile any import would make: its id, its slug and its place in the list. */
export function bringBack(agents: AgentProfiles, { plan, whole, fresh, places }: { plan: ImportPlan; whole: WholeAgent; fresh: AgentProfile; places: Places }): void {
  const { actions } = agents.knowledge;
  const revisions = revisionsOf(plan, whole, fresh.createdAt);
  const catalogId = whole.settings.catalogId !== null && agents.catalog.has(whole.settings.catalogId) ? whole.settings.catalogId : null;
  const profile: AgentProfile = { ...fresh, ...whole.settings, catalogId, origin: 'import', approved: true, revision: Number(revisions.at(-1)?.revision) };
  agents.store.atOnce(() => {
    agents.store.bringBack(profile, revisions);
    plan.actions.forEach((action, index) => {
      // Both lists are made of the actions of agent.json, one for one.
      const shortcut = String(whole.shortcuts[index]);
      actions.save(profile.id, { ...action, shortcut: actions.isFree(shortcut) ? shortcut : '' });
    });
    for (const skill of whole.skills) bringSkill(agents, profile.id, skill);
    bringMemory(agents, profile.id, whole, places);
  });
}
