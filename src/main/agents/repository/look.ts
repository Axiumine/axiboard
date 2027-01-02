// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the files of a repository would bring, as a JSON file of agents or of squads (agents-file/), whose checks, preview
// and import they then go through as any other. One that follows its file is changed; any other comes in as a new one,
// beside one that has its name already, unless the user says to change that one.

import { catalogIdOf } from '../../../../shared/src/agent-catalog';
import { slugOf, type AgentProfile } from '../../../../shared/src/agent-profile';
import { isSquadMember, SQUAD_NAME_MAX, type SquadFields, type SquadMember } from '../../../../shared/src/agent-squads';
import type { RepositoryImported, RepositoryItemKind, RepositoryLook, RepositoryLookItem } from '../../../common/ipc/agents-repository-api';
import type { AgentsImportItem } from '../../../common/ipc/agents-squads-api';
import { messageOf } from '../../../common/unknown-values';
import { Refusal } from '../../session-control-messages';
import { previewOf } from '../agent-package-plan';
import { isApproved, type SkillWords } from '../agent-skills';
import type { AgentEntry } from '../agents-file/entry';
import { findHere } from '../agents-file/plan-agents';
import { fileSquad } from '../agents-file/plan-squads';
import type { AgentsFiles } from '../agents-file/service';
import { KeptPlans } from '../kept-plans';
import { oneLine } from '../knowledge-text';
import { repositoryName } from '../repository-key';
import type { AgentProfiles } from '../service';
import { hasSquads } from '../squads/members';
import { agentFolder, budget, squadText, teamEntries, type TeamEntry } from './disk';
import { TeamHere, type Following } from './here';
import { agentIn, catalogSkills, entryOf, hashOf, squadIn, type TeamAgent } from './layout';
import type { RepositoryLinks } from './links';

/** A working copy, and the key of its repository. */
export interface TeamPlace {
  repository: string;
  root: string;
  branch: string;
}

export interface Asked {
  what: RepositoryItemKind;
  id: string;
  replace: boolean;
}

/** A file that somebody here will follow: `as` is what the JSON file calls it. */
interface Followed {
  kind: RepositoryItemKind;
  as: string;
  fileId: string;
  fileHash: string;
  /** The one that is here already, one of the catalog by its ref; '' for one that comes in as a new one. */
  localId: string;
  /** What the user reads of it, beside what the JSON file tells. */
  notes: string[];
}

const NOT_THERE = 'It is not in the folder of this repository any more.';

/** What one of the repository brings, with what it is made of. */
class Bringing {
  readonly agents: object[] = [];
  readonly squads: object[] = [];
  /** Those a squad is made of come before it. */
  readonly follows: Followed[] = [];
  readonly #here: TeamHere;
  readonly #place: TeamPlace;
  readonly #entries: readonly TeamEntry[];
  readonly #links: ReadonlyMap<string, Following>;
  readonly #left = budget();
  /** Every name that an agent or a squad has here, and those given now. */
  readonly #taken: Set<string>;

  constructor(here: TeamHere, place: TeamPlace) {
    const { squads } = here.agents;
    this.#here = here;
    this.#place = place;
    this.#entries = teamEntries(place.root);
    this.#links = here.following(place.repository);
    this.#taken = new Set([...squads.taken(), ...squads.store.ids()]);
  }

  agent(fileId: string, replace = false): string {
    this.#check('agent', fileId);
    const { agent, notes } = agentIn(agentFolder(this.#place.root, fileId, this.#left));
    const { name } = agent.settings;
    const { as, localId } = this.#nameFor('agent', fileId, { name: typeof name === 'string' ? name : '', replace, notes });
    notes.push(...this.#staying(localId, agent));
    this.agents.push(entryOf(as, agent));
    this.follows.push({ kind: 'agent', as, fileId, fileHash: hashOf(agent), localId, notes });
    return as;
  }

  squad(fileId: string, replace = false, isInside = false): string {
    this.#check('squad', fileId);
    const { squad, notes } = squadIn(squadText(this.#place.root, fileId, this.#left));
    if (isInside && hasSquads(squad)) throw new Refusal('It has squads of its own, and a squad inside another has agents only.');
    const { as, localId } = this.#nameFor('squad', fileId, { name: squad.name, replace, notes });
    const members = squad.members.map((member) => this.#memberOf(member));
    this.squads.push({ id: as, ...squad, name: this.#freeName(squad, as, notes), members });
    this.follows.push({ kind: 'squad', as, fileId, fileHash: hashOf(squad), localId, notes });
    return as;
  }

  #has(kind: RepositoryItemKind, fileId: string): boolean {
    return this.#entries.some((entry) => entry.what === kind && entry.id === fileId);
  }

  #check(kind: RepositoryItemKind, fileId: string): void {
    const entry = this.#entries.find((one) => one.what === kind && one.id === fileId);
    if (!entry) throw new Refusal(NOT_THERE);
    if (entry.reason) throw new Refusal(entry.reason);
  }

  /** What it will be called here: as the one that follows it, by its own name when that is free, or by the next one. */
  #nameFor(kind: RepositoryItemKind, fileId: string, { name, replace, notes }: { name: string; replace: boolean; notes: string[] }): Pick<Followed, 'as' | 'localId'> {
    const link = this.#links.get(`${kind} ${fileId}`);
    if (link) return { as: this.#here.nameOf(kind, link.localId), localId: link.localId };
    const mine = this.#here.namesake(kind, fileId, name);
    if (mine && replace) {
      const other = this.#here.links.of(kind, mine.id);
      if (other?.repository === this.#place.repository) notes.push(`${mine.name} follows ${other.fileId} of this repository: after this it follows ${fileId}.`);
      else if (other) notes.push(`${mine.name} follows ${repositoryName(other.repository)}: after this it follows this repository.`);
      return { as: this.#changes(kind, fileId, mine.id), localId: mine.id };
    }
    const as = this.#taken.has(fileId) ? slugOf(fileId, [...this.#taken]) : fileId;
    this.#taken.add(as);
    if (as !== fileId) notes.push(`There is another ${fileId} here, which stays as it is: this one comes in as ${as}.`);
    // One with its name under another id: said too, as there will be two of that name.
    else if (mine) notes.push(`There is an agent called ${mine.name} here, which stays as it is: this one comes in beside it.`);
    return { as, localId: '' };
  }

  /** What the JSON file calls the one that is changed: as its own file is, where that finds it. */
  #changes(kind: RepositoryItemKind, fileId: string, localId: string): string {
    if (this.#here.namesake(kind, fileId)?.id === localId) return fileId;
    return catalogIdOf(localId) ?? this.#here.nameOf(kind, localId);
  }

  /** An import takes no skill away, and no file of one: what the folder no longer has is told. */
  #staying(localId: string, agent: TeamAgent): string[] {
    const { skills } = agent;
    const stored = this.#here.agents.knowledge.skillBook.stored(localId);
    const ofCatalog = catalogSkills(agent);
    const gone = stored.filter(({ name }) => !ofCatalog.includes(name) && !skills.some((skill) => skill.name === name));
    const bare = stored.filter(({ name, files }) => files.length > 0 && skills.some((skill) => skill.name === name && skill.files.length === 0));
    return [...(gone.length > 0 ? [`Skills that this folder does not have, and that stay here: ${gone.map(({ name }) => name).join(', ')}.`] : []), ...(bare.length > 0 ? [`Skills whose files this folder does not have, and that keep them here: ${bare.map(({ name }) => name).join(', ')}.`] : [])];
  }

  /** Two squads cannot have one name. */
  #freeName({ name }: SquadFields, as: string, notes: string[]): string {
    const others = new Set(this.#here.agents.squads.store.list().flatMap((squad) => (squad.id === as ? [] : [squad.name.toLowerCase()])));
    let free = name;
    let number = 1;
    while (others.has(free.toLowerCase())) {
      number += 1;
      free = `${name.slice(0, SQUAD_NAME_MAX - 4)} ${number}`;
    }
    if (free !== name) notes.push(`There is a squad called ${name} here: this one is called ${free}.`);
    return free;
  }

  #memberOf(member: SquadMember): SquadMember {
    const [kind, fileId]: [RepositoryItemKind, string] = isSquadMember(member) ? ['squad', member.squad] : ['agent', member.agent];
    const name = this.#memberName(kind, fileId);
    return isSquadMember(member) ? { squad: name, part: member.part } : { agent: name, part: member.part };
  }

  /** The one that follows it here, else the one of the repository, which comes too, else the one that the app brings. */
  #memberName(kind: RepositoryItemKind, fileId: string): string {
    const link = this.#links.get(`${kind} ${fileId}`);
    if (link) return this.#here.nameOf(kind, link.localId);
    const coming = this.follows.find((one) => one.kind === kind && one.fileId === fileId);
    if (coming) return coming.as;
    if (this.#has(kind, fileId)) return this.#bring(kind, fileId);
    if (this.#isOfApp(kind, fileId)) return fileId;
    throw new Refusal(`"${oneLine(fileId)}" is neither in this repository nor among those that Axiboard brings.`);
  }

  #bring(kind: RepositoryItemKind, fileId: string): string {
    try {
      return kind === 'agent' ? this.agent(fileId) : this.squad(fileId, false, true);
    } catch (err) {
      throw new Refusal(`${fileId}: ${messageOf(err)}`);
    }
  }

  #isOfApp(kind: RepositoryItemKind, fileId: string): boolean {
    const { catalog, squads } = this.#here.agents;
    if (kind === 'agent') return catalog.has(fileId);
    const squad = squads.store.get(fileId);
    return squad !== null && squad.origin !== 'own';
  }
}

/** The words in use of the skills an item shows; those of the catalog for an agent of it that is nobody's yet. */
function skillsBefore({ catalog, knowledge }: AgentProfiles, { profile, now }: { profile: AgentProfile | null; now: AgentEntry }, names: ReadonlySet<string>): SkillWords[] {
  if (profile) return knowledge.skillBook.stored(profile.id).filter((skill) => names.has(skill.name) && isApproved(skill));
  return now.skills.flatMap((skill) => (typeof skill === 'string' && names.has(skill) ? [catalog.skill(skill).words] : []));
}

/** What an item changes, in the files it is shown in. */
function beforeOf({ agents, known }: TeamHere, item: AgentsImportItem): RepositoryLookItem['before'] {
  const isChanged = item.status === 'replaces';
  if (item.what === 'squad') {
    const here = agents.squads.store.list().filter(({ id }) => isChanged && id === item.id);
    return here.map((squad) => {
      const { name, purpose, how, members } = fileSquad(squad, known);
      return { path: 'squad.json', text: `${JSON.stringify({ name, purpose, how, members }, null, 2)}\n` };
    });
  }
  const { profile, now } = findHere(agents, known, item.id);
  if (!now || !isChanged) return [];
  const { name, role, icon, color, cli = agents.defaultCli(), model = '', effort = '', instructions } = now;
  const names = new Set(item.files.flatMap(({ path }) => (path.startsWith('skills/') ? path.split('/').slice(1, 2) : [])));
  const plan = { actions: [], memory: [], whole: null, textsFrom: null, notes: [], skills: skillsBefore(agents, { profile, now }, names) };
  return previewOf({ draft: { name, role, icon, color, cli, model, effort, instructions }, ...plan }, '').files;
}

interface Shown {
  /** The token of the JSON file. */
  file: string;
  repository: string;
  follows: Followed[];
  /** What was here of each of them. */
  seen: string;
}

interface LookDeps {
  agents: AgentProfiles;
  links: RepositoryLinks;
  files: AgentsFiles;
  newId(): string;
}

/** What is shown of the files of a repository, and what is imported of it: only what was shown. */
export class TeamLooks {
  readonly #deps: LookDeps;
  readonly #shown: KeptPlans<Shown>;

  constructor(deps: LookDeps) {
    this.#deps = deps;
    this.#shown = new KeptPlans(() => deps.newId());
  }

  /** Nothing is written. */
  look(place: TeamPlace, { what, id, replace }: Asked): RepositoryLook {
    const here = this.#here();
    const bringing = new Bringing(here, place);
    const as = what === 'agent' ? bringing.agent(id, replace) : bringing.squad(id, replace);
    const { agents, squads, follows } = bringing;
    const { token: file, items, wrong } = this.#deps.files.read(JSON.stringify({ version: 1, agents, ...(what === 'squad' && { squads }) }));
    if (wrong.length > 0) throw new Refusal(wrong.map(({ name, reason }) => `${name}: ${reason}`).join(' '));
    const notesOf = (item: AgentsImportItem): string[] => follows.filter((one) => one.kind === item.what && one.as === item.id).flatMap(({ notes }) => notes);
    const shown = items.map((item) => ({ ...item, notes: [...notesOf(item), ...item.notes], before: beforeOf(here, item) }));
    const isAsked = (item: AgentsImportItem): boolean => item.what === what && item.id === as;
    const token = this.#shown.keep({ file, repository: place.repository, follows, seen: this.#seen(here, place.repository, follows) });
    return { token, folder: place.root, branch: place.branch, items: [...shown.filter(isAsked), ...shown.filter((item) => !isAsked(item))] };
  }

  /** The one that was asked for is the last of those that are followed. */
  import(token: string): RepositoryImported {
    const { file, repository, follows, seen } = this.#shown.take(token);
    if (this.#seen(this.#here(), repository, follows) !== seen) throw new Refusal('Something changed here since this was shown. Look at it again.');
    let id = '';
    const counts = this.#deps.files.import(file, (made) => {
      for (const followed of follows) id = this.#link(repository, followed, made);
    });
    return { ...counts, id };
  }

  #here(): TeamHere {
    return new TeamHere(this.#deps.agents, this.#deps.links);
  }

  #seen(here: TeamHere, repository: string, follows: readonly Followed[]): string {
    return JSON.stringify(follows.map(({ kind, localId }) => here.hashes(kind, localId, repository)));
  }

  /** From now on it follows its file. One of the catalog that the file leaves as it is becomes the user's here. */
  #link(repository: string, { kind, as, fileId, fileHash, localId: before }: Followed, made: ReadonlyMap<string, string>): string {
    const { agents, links } = this.#deps;
    const mine = (): string => (catalogIdOf(before) === null ? before : agents.adopt(as).id);
    const localId = kind === 'squad' ? as : (made.get(as) ?? mine());
    const [localHash = ''] = this.#here().hashes(kind, localId, repository).toReversed();
    links.save({ kind, localId, repository, fileId, fileHash, localHash });
    return localId;
  }
}
