// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents and the squads of this computer as the files of a repository would have them, and who of them follows what.
// It is a look at one moment: another is made after a change.

import { catalogRef } from '../../../../shared/src/agent-catalog';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { isSquadMember, type AgentSquad, type SquadFields } from '../../../../shared/src/agent-squads';
import type { RepositoryItem, RepositoryItemKind } from '../../../common/ipc/agents-repository-api';
import { isApproved, type SkillWords, type StoredSkill, type WaitingSkill } from '../agent-skills';
import { entrySkill } from '../agents-file/entry';
import type { AgentProfiles } from '../service';
import type { KnownAgents } from '../squads/members';
import { agentOf, catalogSkills, hashOf, squadOf, teamSkill, type TeamAgent } from './layout';
import type { RepositoryLink, RepositoryLinks } from './links';

type Here = RepositoryItem['here'];

export interface Following extends RepositoryLink {
  mine: NonNullable<Here>;
}

/** Whether what waits came from a file or a folder: a session and a question of the user say where it is from. */
const isOffered = ({ sourceSessionId, quote }: WaitingSkill): boolean => sourceSessionId === null && quote === undefined;

const inUse = (skill: StoredSkill): SkillWords[] => (isApproved(skill) ? [skill] : []);

/** Its words once what a file offered is accepted. One that brings no file leaves those there are. */
const onceAccepted = (skill: StoredSkill): SkillWords[] => (skill.proposal && isOffered(skill.proposal) ? [{ ...skill.proposal, files: skill.proposal.files ?? skill.files }] : inUse(skill));

export class TeamHere {
  readonly agents: AgentProfiles;
  readonly links: RepositoryLinks;
  readonly known: KnownAgents;

  constructor(agents: AgentProfiles, links: RepositoryLinks) {
    this.agents = agents;
    this.links = links;
    this.known = agents.squads.known();
  }

  /** What is here of an agent or a squad that is given by its own id. */
  one(kind: RepositoryItemKind, localId: string): Here {
    const found = kind === 'agent' ? this.agents.store.get(localId) : this.agents.squads.store.get(localId);
    return found && { id: localId, name: found.name, approved: 'approved' in found ? found.approved : true };
  }

  /**
   * What is here with the name that a file has, whether it follows it or not: an agent under the name its file gives it,
   * else one that is called as its folder is. A squad is found by its id alone.
   */
  namesake(kind: RepositoryItemKind, fileId: string, name = ''): Here {
    if (kind === 'squad') return this.one(kind, fileId);
    const called = this.known.refOf(fileId);
    const ref = name === '' ? called : (this.known.refNamed(name, called) ?? called);
    if (ref === null) return null;
    const profile = this.known.profileOf(ref);
    return profile ? this.one(kind, profile.id) : { id: catalogRef(ref), name: this.known.facts(ref).name, approved: true };
  }

  /** What a JSON file of agents or squads calls one that is here. */
  nameOf(kind: RepositoryItemKind, localId: string): string {
    const profile = kind === 'agent' ? this.agents.store.get(localId) : null;
    return profile ? this.known.fileIdOfProfile(profile) : localId;
  }

  agent(profile: AgentProfile, wordsOf: (skill: StoredSkill) => SkillWords[] = inUse): TeamAgent {
    const { catalog, knowledge, store } = this.agents;
    const ofCatalog: string[] = [];
    const own: SkillWords[] = [];
    for (const words of knowledge.skillBook.stored(profile.id).flatMap(wordsOf)) {
      if (typeof entrySkill(catalog, words) === 'string') ofCatalog.push(words.name);
      else own.push(words);
    }
    return agentOf(profile, store.textsFrom(profile.id), { ofCatalog, own });
  }

  /**
   * What a write shares: what is in use. What a file offered and waits for the user's yes stays as the folder has it when
   * the folder says the same, so that who has not answered yet takes it away from nobody. `localHash` is what it says
   * here, where a skill keeps the files that the folder no longer has; `waiting` counts what is not shared.
   */
  shared(profile: AgentProfile, there: TeamAgent | null): { agent: TeamAgent; localHash: string; waiting: number } {
    const kept = (skill: StoredSkill): SkillWords | undefined => (skill.proposal && isOffered(skill.proposal) ? this.#sameThere(skill.proposal, there) : undefined);
    const inFolder = (skill: StoredSkill): SkillWords[] => {
      const there = kept(skill);
      return there ? [there] : inUse(skill);
    };
    const waiting = this.agents.knowledge.skillBook.stored(profile.id).filter((skill) => skill.proposal !== null && !kept(skill)).length;
    const local = this.agent(profile, (skill) => (kept(skill) ? onceAccepted(skill) : inUse(skill)));
    return { agent: this.agent(profile, inFolder), localHash: hashOf(local), waiting };
  }

  /** The skill of the folder that says what waits here. One that waits with no file says nothing of them. */
  #sameThere(words: SkillWords, there: TeamAgent | null): SkillWords | undefined {
    const said = (one: SkillWords): string => JSON.stringify({ ...teamSkill(one), ...(words.files === undefined && { files: [] }) });
    const { catalog } = this.agents;
    const isOfCatalog = typeof entrySkill(catalog, words) === 'string';
    return isOfCatalog ? catalogSkills(there).flatMap((name) => (name === words.name ? [words] : []))[0] : there?.skills.find((one) => said(one) === said(words));
  }

  /** A squad with its members as `repository` calls them; `given` has the names that are being given now. */
  squad(squad: AgentSquad, repository: string, given: ReadonlyMap<string, string> = new Map()): SquadFields {
    const nameOf = (kind: RepositoryItemKind, localId: string, usual: string): string => {
      const link = this.links.of(kind, localId);
      return given.get(`${kind} ${localId}`) ?? (link?.repository === repository ? link.fileId : usual);
    };
    const members = squad.members.map((member) => {
      if (isSquadMember(member)) return { ...member, squad: nameOf('squad', member.squad, member.squad) };
      const profile = this.known.profileOf(member.agent);
      return profile ? { ...member, agent: nameOf('agent', profile.id, this.known.fileIdOfProfile(profile)) } : member;
    });
    return squadOf({ ...squad, members });
  }

  /**
   * What one that is here says now: the first as it is, then as it will be once the skills that a file offered are
   * accepted, so that the yes to them is no change of the user's. Nothing when it is gone.
   */
  hashes(kind: RepositoryItemKind, localId: string, repository: string): string[] {
    if (kind === 'squad') {
      const squad = this.agents.squads.store.get(localId);
      return squad ? [hashOf(this.squad(squad, repository))] : [];
    }
    const profile = this.agents.store.get(localId);
    return profile ? [hashOf(this.agent(profile)), hashOf(this.agent(profile, onceAccepted))] : [];
  }

  /**
   * The links to a repository, by `kind fileId`, with who follows it here. One whose agent is gone is as if it was not
   * there: an earlier Axiboard, which knows nothing of them, can delete an agent and leave it.
   */
  following(repository: string): Map<string, Following> {
    const links = this.links.in(repository).flatMap((link): [string, Following][] => {
      const mine = this.one(link.kind, link.localId);
      return mine ? [[`${link.kind} ${link.fileId}`, { ...link, mine }]] : [];
    });
    return new Map(links);
  }
}
