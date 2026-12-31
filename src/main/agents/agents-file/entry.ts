// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent as the JSON file of the agents has it: who it is, its instructions, what it runs with and its skills. It has
// neither its memory nor its sessions and actions, which only the export of one agent takes (agent-package*.ts), and
// secrets are masked. Every agent is in the file: those of the catalog as they are now, used or not, and the user's.

import type { AgentCli, AgentPermissions, AgentProfile, AgentToolGroup } from '../../../../shared/src/agent-profile';
import type { CatalogAgent } from '../../../../shared/src/agent-catalog';
import { maskSecretsOnly, maskSkillText } from '../agent-package-mask';
import { isApproved, type SkillWords, type StoredSkill } from '../agent-skills';
import type { AgentCatalog } from '../catalog';
import type { AgentProfiles } from '../service';
import type { KnownAgents } from '../squads/members';

/** One of the catalog, by its name, when it is as the catalog has it; else its words. */
export type EntrySkill = string | SkillWords;

export interface AgentEntry {
  /** The catalog's id, or what sessions name it by. */
  id: string;
  name: string;
  role: string;
  /** Its area in the catalog; an agent of the user's has none. */
  area?: string;
  /** The agent of the catalog the instructions of one of the user's come from, for the notice of their licence. */
  basedOn?: string;
  icon: string;
  color: string;
  /** Left out in a file when it runs with the CLI of the user's settings and nothing was chosen. */
  cli?: AgentCli;
  model?: string;
  effort?: string;
  /** What it may not do: left out when it is as any other. */
  permissions?: AgentPermissions;
  toolGroups?: AgentToolGroup[];
  callable?: boolean;
  proposes?: boolean;
  archived?: boolean;
  skills: EntrySkill[];
  instructions: string;
}

export const sameWords = (a: SkillWords, b: SkillWords): boolean => JSON.stringify([a.name, a.description, a.body, a.files ?? []]) === JSON.stringify([b.name, b.description, b.body, b.files ?? []]);

/** The catalog's words of a skill, or null when it has none of that name. */
export function shippedSkill(catalog: AgentCatalog, name: string): SkillWords | null {
  try {
    return catalog.skill(name).words;
  } catch {
    return null;
  }
}

/** The words of an agent as the app ships them, which hold no secret of anybody. */
export function shippedTexts(catalog: AgentCatalog, id: string | null): ReadonlySet<string> {
  const texts = catalog.texts(id, []);
  if (id === null || !catalog.has(id)) return texts;
  const { name, role } = catalog.agent(id);
  return new Set([...texts, name, role]);
}

function maskedWords({ name, description, body, files = [] }: SkillWords): SkillWords {
  const masked = (text: string): string => maskSkillText(text).text;
  return { name, description: masked(description), body: masked(body), ...(files.length > 0 && { files: files.map(({ path, text }) => ({ path, text: masked(text) })) }) };
}

function isShippedSkill(catalog: AgentCatalog, words: SkillWords): boolean {
  const shipped = shippedSkill(catalog, words.name);
  return shipped !== null && sameWords(shipped, words);
}

/** By its name when it is the catalog's; else its words, with no secret. */
export const entrySkill = (catalog: AgentCatalog, words: SkillWords): EntrySkill => (isShippedSkill(catalog, words) ? words.name : maskedWords(words));

/** What an agent has in use; with `waiting`, what waits for the user too. */
function skillsOf(catalog: AgentCatalog, stored: readonly StoredSkill[], waiting: boolean): EntrySkill[] {
  return stored.flatMap((skill) => [...(isApproved(skill) ? [entrySkill(catalog, skill)] : []), ...(waiting && skill.proposal ? [entrySkill(catalog, skill.proposal)] : [])]);
}

const limitsOf = ({ permissions, toolGroups, callable, proposes, status }: AgentProfile): Partial<AgentEntry> => ({
  ...(Object.keys(permissions).length > 0 && { permissions }),
  ...(toolGroups !== null && { toolGroups }),
  ...(!callable && { callable }),
  ...(!proposes && { proposes }),
  ...(status === 'archived' && { archived: true }),
});

/** One of the user's as it is now. */
export function entryOfProfile(agents: AgentProfiles, known: KnownAgents, profile: AgentProfile, waiting = false): AgentEntry {
  const { catalog, knowledge, store } = agents;
  const { id: profileId, name, role, icon, color, cli, model, effort, instructions, catalogId } = profile;
  const basedOn = store.textsFrom(profileId);
  const shipped = shippedTexts(catalog, basedOn);
  const masked = (text: string): string => (shipped.has(text) ? text : maskSecretsOnly(text).text);
  const area = catalog.list().agents.find((agent) => agent.id === catalogId)?.area;
  return {
    ...{ id: known.fileIdOfProfile(profile), name: masked(name), role: masked(role), ...(area && { area }), ...(basedOn !== null && basedOn !== catalogId && { basedOn }), icon, color, cli, model, effort },
    ...limitsOf(profile),
    ...{ skills: skillsOf(catalog, knowledge.skillBook.stored(profileId), waiting), instructions: masked(instructions) },
  };
}

/** One of the catalog that is nobody's yet. */
export const entryOfCatalog = ({ id, name, role, area, icon, color, skills, instructions }: CatalogAgent, cli: AgentCli): AgentEntry => ({ id, name, role, area, icon, color, cli, model: '', effort: '', skills, instructions });

/** Every agent: the user's in their order, then the ready ones in the order of the catalog. */
export function allEntries(agents: AgentProfiles): AgentEntry[] {
  const known = agents.squads.known();
  const yours = agents.store.list().map((profile) => entryOfProfile(agents, known, profile));
  const taken = new Set(yours.map(({ id }) => id));
  const ready = agents.catalog.list().agents.filter(({ id }) => !taken.has(id));
  return [...yours, ...ready.map(({ id }) => entryOfCatalog(agents.catalog.agent(id), agents.defaultCli()))];
}

/** The entry as a file has it: what it runs with is said only when it is not what any agent gets. */
export function writtenEntry({ cli, model, effort, ...entry }: AgentEntry, usual: AgentCli): AgentEntry {
  const { skills, instructions, ...rest } = entry;
  const runs = cli === usual && !model && !effort ? {} : { ...(cli && { cli }), ...(model && { model }), ...(effort && { effort }) };
  return { ...rest, ...runs, skills, instructions };
}
