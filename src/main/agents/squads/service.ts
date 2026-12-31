// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The squads as the app changes them and as the lists show them. What a window, a device or a file sends is checked
// here; a refusal is thrown, with the words the user reads. Every change is told with 'agent-squads-changed'.

import { isSquadMember, readSquad, SQUAD_NAME_MAX, type AgentSquad, type SquadFields, type SquadMember, type SquadRow, type SquadsState } from '../../../../shared/src/agent-squads';
import { slugOf, type AgentCli } from '../../../../shared/src/agent-profile';
import { Refusal } from '../../session-control-messages';
import type { AgentProfiles } from '../service';
import { hasSquads, KnownAgents, memberFacts, sessionsOf } from './members';
import type { SquadStore } from './store';

const SQUADS_CHANGED = 'agent-squads-changed';
/** The ready-made squads of "New squad…" (common/squad-presets.ts), which it finds by the same kind of id. */
const PRESETS = ['pair', 'trio', 'star'];
const NO_SQUAD = 'This squad is not in the list any more.';

export interface SquadsDeps {
  store: SquadStore;
  agents: Pick<AgentProfiles, 'store' | 'catalog'>;
  emit(channel: string): void;
  defaultCli(): AgentCli;
}

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

export class AgentSquads {
  readonly #deps: SquadsDeps;

  constructor(deps: SquadsDeps) {
    this.#deps = deps;
  }

  get store(): SquadStore {
    return this.#deps.store;
  }

  /** The agents as they are now, for who reads more squads than one. */
  known(): KnownAgents {
    return new KnownAgents(this.#deps.agents);
  }

  rows(): SquadRow[] {
    const squads = this.store.list();
    const agents = this.known();
    return squads.map((squad) => ({
      ...squad,
      members: squad.members.map((member) => ({ ...member, ...memberFacts(member, agents, squads) })),
      sessions: sessionsOf(squad, squads),
      usedBy: squads.filter(({ members }) => members.some((member) => isSquadMember(member) && member.squad === squad.id)).map(({ name }) => name),
      problem: agents.isNamed(squad.id) ? 'An agent has the same name, and sessions call that one. Rename the agent.' : '',
    }));
  }

  state(): SquadsState {
    return { squads: this.rows(), changedDefaults: this.store.changedDefaults(), leadCli: this.#deps.defaultCli() };
  }

  /** Those sessions can name. */
  callable(): SquadRow[] {
    return this.rows().filter(({ problem }) => problem === '');
  }

  /** Makes a squad (no id) or changes one, and gives its id. */
  save(id: string | null, input: unknown): string {
    const fields = this.checked(readSquad(input), id);
    const saved = id ?? this.freeId(fields.name);
    this.store.save(saved, fields);
    this.changed();
    return saved;
  }

  duplicate(id: string): string {
    const { name, purpose, how, members } = this.#existing(id);
    const suffix = ' copy';
    const taken = this.store.list().map((squad) => squad.name);
    const nameOf = (number: number): string => {
      const end = number === 1 ? suffix : `${suffix} ${number}`;
      return `${name.slice(0, SQUAD_NAME_MAX - end.length)}${end}`;
    };
    let number = 1;
    while (taken.some((other) => sameName(other, nameOf(number)))) number += 1;
    return this.save(null, { name: nameOf(number), purpose, how, members });
  }

  remove(id: string): void {
    this.#existing(id);
    this.store.remove(id);
    this.changed();
  }

  /** One of the app's is as the app brings it again. */
  restore(id: string): void {
    this.store.restore(id);
    this.changed();
  }

  restoreDefaults(): void {
    this.store.restoreDefaults();
    this.changed();
  }

  changed(): void {
    this.#deps.emit(SQUADS_CHANGED);
  }

  /** The names no squad can have: those of the agents and of the presets. */
  taken(): string[] {
    const { store, catalog } = this.#deps.agents;
    return [...PRESETS, ...store.list().map(({ slug }) => slug), ...catalog.list().agents.map((agent) => agent.id)];
  }

  /** An id for a squad with this name, which no squad, agent or preset has. */
  freeId(name: string): string {
    return slugOf(name, [...this.taken(), ...this.store.ids()]);
  }

  /** The squad with its members as they are kept; it ends when it cannot be one of the list. */
  checked(fields: SquadFields, id: string | null): SquadFields {
    const squads = this.store.list();
    if (id !== null && !squads.some((squad) => squad.id === id)) throw new Refusal(NO_SQUAD);
    return squadAmong(fields, { id, squads, agents: this.known() });
  }

  #existing(id: string): AgentSquad {
    const squad = this.store.get(id);
    if (!squad) throw new Refusal(NO_SQUAD);
    return squad;
  }
}

/** A squad as it is kept beside the others of `squads`; it ends when it cannot be one of them. */
export function squadAmong(fields: SquadFields, { id, squads, agents }: { id: string | null; squads: readonly AgentSquad[]; agents: KnownAgents }): SquadFields {
  const others = squads.filter((squad) => squad.id !== id);
  if (others.some(({ name }) => sameName(name, fields.name))) throw new Refusal(`There is a squad called ${fields.name} already.`);
  if (fields.members.some((member) => isSquadMember(member) && member.squad === id)) throw new Refusal('A squad cannot be a member of itself.');
  const members = fields.members.map((member) => keptMember(member, agents, others));
  const outer = hasSquads({ members }) ? others.find((squad) => squad.members.some((member) => isSquadMember(member) && member.squad === id)) : undefined;
  if (outer) throw new Refusal(`This squad is in ${outer.name}: a squad inside another has agents only.`);
  return { ...fields, members };
}

/** A member that is not there any more can stay in a squad that is changed: the list says so. */
function keptMember(member: SquadMember, agents: KnownAgents, others: readonly AgentSquad[]): SquadMember {
  if (!isSquadMember(member)) return { agent: agents.refOf(member.agent) ?? member.agent, part: member.part };
  const squad = others.find(({ id }) => id === member.squad);
  if (squad && hasSquads(squad)) throw new Refusal(`${squad.name} has squads of its own: a squad inside another has agents only.`);
  return member;
}
