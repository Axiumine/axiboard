// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A profile that does not exist yet: a blank one, one of the ready ones, or a copy.

import { AGENT_CLIS, AGENT_NAME_MAX, slugOf, type AgentCli, type AgentDraft, type AgentProfile } from '../../../shared/src/agent-profile';
import type { CatalogAgent } from '../../../shared/src/agent-catalog';
import { AGENT_TEMPLATES, type AgentTemplate } from '../../../shared/src/agent-templates';

const BLANK_NAME = 'New agent';

export interface NewProfile {
  id: string;
  now: string;
  /** Those there are: a new one has a slug and, unless the user names it, a name that none of them has. */
  others: readonly AgentProfile[];
  /** The ids of the squads: sessions name an agent and a squad the same way. */
  squadIds: readonly string[];
}

export interface CliPick {
  defaultCli(): AgentCli;
  isCliEnabled(cli: string): boolean;
}

/**
 * Whether a change of CLI leaves behind what the user allowed the agent: a permission is of one CLI, and says nothing to
 * another. The agent then waits for a new yes, also with the words of the catalog: it would get what its folder allows.
 */
export const losesPermissions = ({ cli, permissions }: AgentProfile, draft: AgentDraft): boolean => draft.cli !== undefined && draft.cli !== cli && Object.keys(permissions).length > 0;

/** The name itself, or with the first number that makes it new. */
function freeName(name: string, others: readonly AgentProfile[]): string {
  const taken = new Set(others.map((profile) => profile.name));
  let free = name.slice(0, AGENT_NAME_MAX).trim();
  let next = 1;
  while (taken.has(free)) {
    next += 1;
    const number = ` ${next}`;
    free = name.slice(0, AGENT_NAME_MAX - number.length).trim() + number;
  }
  return free;
}

/** A slug that no other agent and no squad has. */
export const freeSlug = (name: string, { others, squadIds }: Pick<NewProfile, 'others' | 'squadIds'>): string => slugOf(name, [...others.map(({ slug }) => slug), ...squadIds]);

const placeAfter = (others: readonly AgentProfile[]): number => Math.max(-1, ...others.map((profile) => profile.sortOrder)) + 1;

export function templateOf(templateId: unknown): AgentTemplate | null {
  if (templateId === undefined) return null;
  const template = AGENT_TEMPLATES.find(({ id }) => id === templateId);
  if (!template) throw new Error('There is no such template.');
  return template;
}

/** A ready agent's own CLI: the user's, or another one when it is worth it and there is one. */
function cliFor(template: AgentTemplate | null, clis: CliPick): AgentCli {
  const usual = clis.defaultCli();
  if (!template?.otherCli) return usual;
  return AGENT_CLIS.find((cli) => cli !== usual && clis.isCliEnabled(cli)) ?? usual;
}

function fieldsOfTemplate(template: AgentTemplate): AgentDraft {
  const { role, instructions, icon, color } = template;
  return { role, instructions, icon, color };
}

export function newProfile(draft: AgentDraft, template: AgentTemplate | null, clis: CliPick, { id, now, others, squadIds }: NewProfile): AgentProfile {
  const name = draft.name ?? freeName(template?.name ?? BLANK_NAME, others);
  return {
    ...{ role: '', instructions: '', cli: cliFor(template, clis), model: '', effort: '', claudeConfigDir: '', permissions: {}, toolGroups: null },
    ...{ callable: true, proposes: true, icon: 'sparkle', color: 'indigo' },
    ...(template && fieldsOfTemplate(template)),
    ...draft,
    ...{ id, name, slug: freeSlug(name, { others, squadIds }) },
    ...{ revision: 1, status: 'active', sortOrder: placeAfter(others), origin: template ? 'template' : 'user', approved: true, catalogId: null, firstUsedAt: null, createdAt: now, updatedAt: now },
  };
}

/** The profile an agent of the catalog becomes: as one of the ready ones, and known by the catalog's id. */
export function profileOfCatalog({ id: catalogId, name, role, instructions, icon, color }: CatalogAgent, clis: CliPick, fresh: NewProfile): AgentProfile {
  const template: AgentTemplate = { id: catalogId, name, text: '', role, instructions, icon, color, otherCli: false };
  return { ...newProfile({}, template, clis, fresh), origin: 'catalog', catalogId };
}

/** A copy of its identity and settings; its memory, skills and actions stay with the first. It is as approved as that one. */
export function copyOfProfile(source: AgentProfile, { id, now, others, squadIds }: NewProfile): AgentProfile {
  const suffix = ' copy';
  const name = freeName(`${source.name.slice(0, AGENT_NAME_MAX - suffix.length).trim()}${suffix}`, others);
  return {
    ...source,
    ...{ id, name, slug: freeSlug(name, { others, squadIds }) },
    ...{ revision: 1, status: 'active', sortOrder: placeAfter(others), origin: 'user', catalogId: null, firstUsedAt: null, createdAt: now, updatedAt: now },
  };
}
