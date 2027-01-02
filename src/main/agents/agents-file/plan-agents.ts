// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the agents of a file would change here. One that is not here comes in as any import: it waits for the user's yes,
// and may do no more than a new one. One that is here, of the user's or of the catalog, takes the words and the
// settings of the file; what it may do, its memory and its other skills stay as they are.

import type { AgentCli, AgentDraft, AgentProfile } from '../../../../shared/src/agent-profile';
import type { CatalogAgent } from '../../../../shared/src/agent-catalog';
import type { AgentsImportItem } from '../../../common/ipc/agents-squads-api';
import { previewOf, type ImportPlan } from '../agent-package-plan';
import { losesPermissions, newProfile, type CliPick } from '../new-profile';
import type { AgentProfiles } from '../service';
import type { KnownAgents } from '../squads/members';
import { entryOfCatalog, entryOfProfile, sameWords, type AgentEntry, type EntrySkill } from './entry';
import type { ReadAgent } from './read';

const SOURCE = 'an imported file';
const WORDS = ['name', 'role', 'instructions', 'icon', 'color'] as const;
const RUNS = ['cli', 'model', 'effort'] as const;
const LIMITS = ['permissions', 'toolGroups', 'callable', 'proposes'] as const;

export interface PlannedAgent {
  item: AgentsImportItem;
  entry: AgentEntry;
  /** The user's agent it changes; null when there is none yet. */
  profileId: string | null;
  /** The agent of the catalog it is, when nobody has called it yet. */
  catalogId: string | null;
  /** What is written. */
  draft: AgentDraft;
  skills: EntrySkill[];
}

/** What is here of an agent of the file. */
interface Found {
  profile: AgentProfile | null;
  shipped: CatalogAgent | null;
  /** As a file would have it. */
  now: AgentEntry | null;
}

type Here = Partial<AgentEntry> & Pick<AgentEntry, 'skills'>;
type Changes = Pick<PlannedAgent, 'draft' | 'skills'>;

const NOTHING: Here = { skills: [] };

/** Those keys the entry says and that are otherwise in `here`. */
const changedIn = <Key extends keyof AgentEntry>(keys: readonly Key[], entry: AgentEntry, here: Here): Key[] => keys.filter((key) => entry[key] !== undefined && JSON.stringify(entry[key]) !== JSON.stringify(here[key]));

const pick = (entry: AgentEntry, keys: readonly (keyof AgentDraft & keyof AgentEntry)[]): AgentDraft => Object.fromEntries(keys.flatMap((key) => (entry[key] === undefined ? [] : [[key, entry[key]]])));

const isSameSkill = (a: EntrySkill, b: EntrySkill): boolean => a === b || (typeof a !== 'string' && typeof b !== 'string' && sameWords(a, b));

const shippedAgent = (agents: AgentProfiles, id: string | null): CatalogAgent | null => (id !== null && agents.catalog.has(id) ? agents.catalog.agent(id) : null);

export function findHere(agents: AgentProfiles, known: KnownAgents, id: string): Found {
  const ref = known.refOf(id);
  const profile = ref === null ? null : known.profileOf(ref);
  const shipped = shippedAgent(agents, profile ? profile.catalogId : ref);
  if (profile) return { profile, shipped, now: entryOfProfile(agents, known, profile, true) };
  return { profile, shipped, now: shipped && entryOfCatalog(shipped, agents.defaultCli()) };
}

/** What the file says that is not here already. What an agent of the user's may do is not the file's to say. */
function changesOf(entry: AgentEntry, { profile, now }: Found): Changes {
  const here = now ?? NOTHING;
  const runs = changedIn(RUNS, entry, here).length > 0 ? RUNS : [];
  const limits = profile ? [] : changedIn(LIMITS, entry, here);
  return { draft: pick(entry, [...changedIn(WORDS, entry, here), ...runs, ...limits]), skills: entry.skills.filter((skill) => !here.skills.some((one) => isSameSkill(one, skill))) };
}

function statusOf({ archived }: AgentEntry, { profile, now }: Found, { draft, skills }: Changes): AgentsImportItem['status'] {
  if (!now) return 'new';
  const goesAway = profile === null && archived === true;
  return Object.keys(draft).length > 0 || skills.length > 0 || goesAway ? 'replaces' : 'same';
}

/** The agent as it will be, for who looks at it before. */
function shownOf(entry: AgentEntry, { profile, now }: Found, { skills }: Changes, usual: AgentCli): Pick<AgentsImportItem, 'files' | 'warnings'> {
  const { name, role, instructions, icon, color, cli = usual, model = '', effort = '' } = { ...now, ...entry };
  const draft = { name, role, icon, color, cli, model, effort, instructions, ...(profile === null && pick(entry, LIMITS)) };
  const plan: ImportPlan = { draft, actions: [], skills: skills.filter((skill) => typeof skill !== 'string'), memory: [], whole: null, textsFrom: null, notes: [] };
  const { files, warnings } = previewOf(plan, '');
  return { files, warnings };
}

const isShipped = (shipped: CatalogAgent | null, { name, role, instructions }: AgentEntry): boolean => shipped !== null && shipped.name === name && shipped.role === role && shipped.instructions === instructions;

/** Whether an agent that is here will say what the user has not approved. */
const isToApprove = (entry: AgentEntry, { now, shipped }: Found, { draft }: Changes): boolean => now !== null && !isShipped(shipped, entry) && (['name', 'role', 'instructions'] as const).some((key) => draft[key] !== undefined);

/** What the user reads beside the texts. */
function notesOf(entry: AgentEntry, found: Found, changes: Changes): string[] {
  const { profile, now } = found;
  const changed = [...Object.keys(changes.draft), ...changes.skills.slice(0, 1).map(() => 'skills')].join(', ');
  const ofCatalog = changes.skills.filter((skill) => typeof skill === 'string').join(', ');
  const own = changes.skills.flatMap((skill) => (typeof skill === 'string' ? [] : [skill.name])).join(', ');
  const notes: [unknown, string][] = [
    [now && changed, `It changes: ${changed}.`],
    [ofCatalog, `Skills of the catalog it gets: ${ofCatalog}.`],
    [own, `Skills that wait for your yes in its page: ${own}.`],
    [!now, 'It waits for your approval before it can start.'],
    [profile && now && changedIn([...LIMITS, 'archived'], entry, now).length, 'What it may do stays as you set it here.'],
    [isToApprove(entry, found, changes), 'Its words change: it waits for your approval before it starts again.'],
    [profile && losesPermissions(profile, changes.draft), 'Its CLI changes, and the permissions you gave it are for the one it had: it waits for your approval before it starts again.'],
  ];
  return notes.flatMap(([isSo, note]) => (isSo ? [note] : []));
}

/** An agent that is here keeps what the file does not say of it. */
const completed = ({ entry, unsaid }: ReadAgent, { now }: Found): AgentEntry => unsaid.reduce((whole, key) => ({ ...whole, [key]: now?.[key] ?? whole[key] }), entry);

function planAgent(read: ReadAgent, agents: AgentProfiles, known: KnownAgents): PlannedAgent {
  const found = findHere(agents, known, read.entry.id);
  const entry = completed(read, found);
  const changes = changesOf(entry, found);
  const status = statusOf(entry, found, changes);
  const shown = status === 'same' ? { files: [], warnings: [] } : shownOf(entry, found, changes, agents.defaultCli());
  const item: AgentsImportItem = { what: 'agent', id: entry.id, name: entry.name, status, ...shown, notes: [...read.notes, ...notesOf(entry, found, changes)] };
  const { profile, shipped } = found;
  return { item, entry, ...changes, profileId: profile && profile.id, catalogId: profile ? null : shipped && shipped.id };
}

/** With `keepsMine`, an agent that is here stays as it is, whatever the file says of it. */
export function planAgents(read: readonly ReadAgent[], agents: AgentProfiles, { known, keepsMine }: { known: KnownAgents; keepsMine: boolean }): PlannedAgent[] {
  return read.map((one) => {
    const planned = planAgent(one, agents, known);
    if (!keepsMine || planned.item.status !== 'replaces') return planned;
    return { ...planned, item: { ...planned.item, status: 'same', files: [], warnings: [], notes: ['It is here already, and stays as it is: a file of squads changes no agent.'] } };
  });
}

function giveSkills(agents: AgentProfiles, profileId: string, skills: readonly EntrySkill[]): void {
  const { skillBook } = agents.knowledge;
  const taken = new Set(skillBook.stored(profileId).map(({ name }) => name));
  for (const skill of skills) {
    if (typeof skill !== 'string') skillBook.offer(profileId, skill, SOURCE);
    // The user's own words are never lost to the catalog's: those wait beside them.
    else if (taken.has(skill)) skillBook.offer(profileId, agents.catalog.skill(skill).words, SOURCE);
    else agents.giveSkill(profileId, skill);
  }
}

/** One that is not here: it keeps the name the file calls it by when that is free, so that the same file finds it again. */
function insertNew(agents: AgentProfiles, clis: CliPick, { entry, draft }: PlannedAgent): string {
  const start = agents.fresh();
  const made = newProfile(draft, null, clis, start);
  const isFree = !start.squadIds.includes(entry.id) && !start.others.some(({ slug }) => slug === entry.id);
  agents.store.insert({ ...made, slug: isFree ? entry.id : made.slug, status: entry.archived ? 'archived' : 'active', origin: 'import', approved: false }, 'import');
  agents.store.keepTextsFrom(made.id, entry.basedOn ?? null);
  return made.id;
}

/** Writes one of the plan, and gives the id of its profile. */
export function writeAgent(agents: AgentProfiles, clis: CliPick, planned: PlannedAgent): string {
  const { profileId, catalogId, entry, draft, skills } = planned;
  const isHere = profileId !== null || catalogId !== null;
  const id = profileId ?? (catalogId === null ? insertNew(agents, clis, planned) : agents.adopt(catalogId).id);
  if (isHere) agents.takeFile(id, draft, isShipped(shippedAgent(agents, agents.store.get(id)?.catalogId ?? null), entry));
  if (catalogId !== null && entry.archived) agents.setStatus(id, 'archived');
  giveSkills(agents, id, skills);
  return id;
}
