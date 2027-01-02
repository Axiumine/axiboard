// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of the squads as the agents and the squads there are now. A squad keeps an agent of the catalog by the
// catalog's id, whether it is the user's already or not, and one of the user's by its own id, which no change of name
// touches. Nothing is made by looking.

import { agentProblem, isSquadMember, type AgentSquad, type SquadMember, type SquadMemberFacts } from '../../../../shared/src/agent-squads';
import { catalogIdOf } from '../../../../shared/src/agent-catalog';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import type { AgentProfiles } from '../service';

type Agents = Pick<AgentProfiles, 'store' | 'catalog'>;

const GONE: SquadMemberFacts = { slug: '', name: 'Not here any more', role: '', problem: 'It was deleted, or it never was on this computer.' };

const factsOf = (profile: AgentProfile): SquadMemberFacts => ({ slug: profile.slug, name: profile.name, role: profile.role, problem: agentProblem(profile) });

/** The agents as they are at this moment, by what a squad keeps of one. */
export class KnownAgents {
  readonly #agents: Agents;
  readonly #profiles: readonly AgentProfile[];
  readonly #ready: ReadonlyMap<string, SquadMemberFacts>;

  constructor(agents: Agents) {
    this.#agents = agents;
    this.#profiles = agents.store.list();
    this.#ready = new Map(agents.catalog.list().agents.map(({ id, name, role }) => [id, { slug: id, name, role, problem: '' }]));
  }

  /** The user's agent that a session would call by it, or null: as called-agent.ts, the user's comes before the catalog's. */
  profileOf(ref: string): AgentProfile | null {
    return this.#profiles.find(({ id }) => id === ref) ?? (this.#ready.has(ref) ? (this.#agents.store.ofCatalog(ref) ?? this.#profiles.find(({ slug }) => slug === ref) ?? null) : null);
  }

  facts(ref: string): SquadMemberFacts {
    const profile = this.profileOf(ref);
    return profile ? factsOf(profile) : (this.#ready.get(ref) ?? GONE);
  }

  /** What a squad keeps of an agent that is given by its id, by the catalog's or by its slug; null when there is none. */
  refOf(given: string): string | null {
    const wanted = catalogIdOf(given) ?? given;
    const profile = this.#profiles.find(({ id, slug }) => id === wanted || slug === wanted);
    if (!profile) return this.#ready.has(wanted) ? wanted : null;
    const { catalogId, id } = profile;
    // Two agents of the user's can be of one of the catalog: only one of them answers to its id.
    return catalogId !== null && this.profileOf(catalogId)?.id === id ? catalogId : id;
  }

  /**
   * The same for the agent the user reads under this name, whatever its id: `first` when it is called so, else one of the
   * user's, else one of the catalog that nobody has called yet; null when there is none.
   */
  refNamed(name: string, first: string | null): string | null {
    const wanted = name.trim().toLowerCase();
    const isIt = (other: { name: string }): boolean => other.name.trim().toLowerCase() === wanted;
    if (first !== null && isIt(this.facts(first))) return first;
    const mine = this.#profiles.find(isIt);
    if (mine) return this.refOf(mine.id);
    const shipped = [...this.#ready].find(([id, facts]) => isIt(facts) && this.profileOf(id) === null);
    return shipped ? shipped[0] : null;
  }

  /** What a file calls the agent that a squad keeps as `ref`: the catalog's id, or else what sessions name it by. */
  fileIdOf(ref: string): string {
    const profile = this.profileOf(ref);
    return profile ? this.fileIdOfProfile(profile) : ref;
  }

  /** The same for one of the user's agents. */
  fileIdOfProfile({ id, slug, catalogId }: AgentProfile): string {
    if (catalogId === null || this.profileOf(catalogId)?.id !== id) return slug;
    const isOfAnother = this.#profiles.some((other) => other.slug === catalogId && other.id !== id);
    return isOfAnother ? slug : catalogId;
  }

  /** Whether an agent, the user's or the catalog's, is called so. */
  isNamed(slug: string): boolean {
    return this.#ready.has(slug) || this.#profiles.some((profile) => profile.slug === slug);
  }
}

export const hasSquads = ({ members }: Pick<AgentSquad, 'members'>): boolean => members.some(isSquadMember);

/** A member that is a squad. One that has squads of its own would go a level deeper than sessions may start others. */
function squadFacts(squad: AgentSquad | undefined): SquadMemberFacts {
  if (!squad) return GONE;
  return { slug: squad.id, name: squad.name, role: squad.purpose, problem: hasSquads(squad) ? 'It has squads of its own, and a squad inside another has agents only.' : '' };
}

export const memberFacts = (member: SquadMember, agents: KnownAgents, squads: readonly AgentSquad[]): SquadMemberFacts => (isSquadMember(member) ? squadFacts(squads.find(({ id }) => id === member.squad)) : agents.facts(member.agent));

/** The most sessions a squad starts: its agents, and the lead of each of its squads with that one's agents. */
export function sessionsOf({ members }: Pick<AgentSquad, 'members'>, squads: readonly AgentSquad[]): number {
  const inside = members.filter(isSquadMember).map((member) => squads.find(({ id }) => id === member.squad)?.members.length ?? 0);
  return members.length + inside.reduce((sum, count) => sum + count, 0);
}
