// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The JSON files of the agents and of the squads: written from what is here, and read back. A file is shown before
// anything is written, and what is written is what was shown: when something here changed since, it is to be read again.

import { isSquadMember, type AgentSquad } from '../../../../shared/src/agent-squads';
import type { AgentsFileKind, AgentsImported, AgentsImportPreview, AgentsImportWrong } from '../../../common/ipc/agents-squads-api';
import { Refusal } from '../../session-control-messages';
import { KeptPlans } from '../kept-plans';
import type { AgentProfiles } from '../service';
import type { KnownAgents } from '../squads/members';
import { allEntries, entryOfProfile, writtenEntry, type AgentEntry } from './entry';
import { planAgents, writeAgent, type PlannedAgent } from './plan-agents';
import { fileSquad, planSquads, writeSquad, type PlannedSquad } from './plan-squads';
import { FILE_VERSION, readAgentsFile, type ReadFile, type Reader } from './read';

export interface AgentsFilesDeps extends Omit<Reader, 'catalog'> {
  agents: AgentProfiles;
  newId(): string;
}

interface FilePlan {
  agents: PlannedAgent[];
  squads: PlannedSquad[];
  wrong: AgentsImportWrong[];
}

/** A file that was shown, and how it was. */
interface Shown {
  read: ReadFile;
  seen: string;
}

const seenOf = ({ agents, squads, wrong }: FilePlan): string => JSON.stringify([agents.map(({ item }) => item), squads.map(({ item }) => item), wrong]);

const isWritten = ({ item }: PlannedAgent | PlannedSquad): boolean => item.status !== 'same';

export class AgentsFiles {
  readonly #deps: AgentsFilesDeps;
  readonly #plans: KeptPlans<Shown>;

  constructor(deps: AgentsFilesDeps) {
    this.#deps = deps;
    this.#plans = new KeptPlans(() => deps.newId());
  }

  /** The text of the file of a whole list, or of one squad with those it is made of. */
  text(kind: AgentsFileKind, squadId: string | null): { text: string; count: number } {
    const { agents } = this.#deps;
    if (kind === 'agents') {
      const entries = allEntries(agents);
      return { text: this.#written({}, entries), count: entries.length };
    }
    const known = agents.squads.known();
    const squads = this.#squadsOf(squadId);
    const lists = { squads: squads.map((squad) => fileSquad(squad, known)) };
    return { text: this.#written(lists, this.#ownIn(squads, known)), count: squads.length };
  }

  /** A squad, after those of its members that the app does not bring to everybody. */
  #squadsOf(squadId: string | null): AgentSquad[] {
    const squads = this.#deps.agents.squads.store.list();
    if (squadId === null) return squads;
    const squad = squads.find(({ id }) => id === squadId);
    if (!squad) throw new Refusal('This squad is not in the list any more.');
    const inside = new Set(squad.members.filter(isSquadMember).map((member) => member.squad));
    return [...squads.filter(({ id, origin }) => inside.has(id) && origin !== 'default'), squad];
  }

  /** The agents of the user's that the squads name: those of the catalog are on every computer. */
  #ownIn(squads: readonly AgentSquad[], known: KnownAgents): AgentEntry[] {
    const { agents } = this.#deps;
    const named = new Set(squads.flatMap(({ members }) => members.flatMap((member) => (isSquadMember(member) ? [] : [known.fileIdOf(member.agent)]))));
    return agents.store
      .list()
      .map((profile) => ({ profile, id: known.fileIdOfProfile(profile) }))
      .filter(({ profile, id }) => named.has(id) && !(profile.catalogId === id && agents.catalog.has(id)))
      .map(({ profile }) => entryOfProfile(agents, known, profile));
  }

  #written(lists: object, entries: readonly AgentEntry[]): string {
    const { catalog } = this.#deps.agents;
    const usual = this.#deps.defaultCli();
    const notice = entries.map(({ id, basedOn }) => catalog.notice(basedOn ?? (catalog.has(id) ? id : null))).find(Boolean);
    return `${JSON.stringify({ version: FILE_VERSION, ...(notice && { notice }), ...lists, agents: entries.map((entry) => writtenEntry(entry, usual)) }, null, 2)}\n`;
  }

  /** What a file would bring. Nothing is written. */
  read(text: string): AgentsImportPreview {
    const { agents, defaultCli, isCliEnabled, codexModels } = this.#deps;
    const read = readAgentsFile(text, { catalog: agents.catalog, defaultCli, isCliEnabled, codexModels });
    const plan = this.#plan(read);
    const token = this.#plans.keep({ read, seen: seenOf(plan) });
    return { token, items: [...plan.squads, ...plan.agents].map(({ item }) => item), wrong: plan.wrong };
  }

  #plan(read: ReadFile): FilePlan {
    const { agents } = this.#deps;
    const known = agents.squads.known();
    const planned = planAgents(read.agents, agents, { known, keepsMine: read.isOfSquads });
    const coming = new Set(planned.filter(({ item }) => item.status === 'new').map(({ item }) => item.id));
    const { planned: squads, wrong } = planSquads(read.squads, agents.squads, { known, coming });
    return { agents: planned, squads, wrong: [...read.wrong, ...wrong] };
  }

  /** `also` is written with it, or not at all: it gets the ids of the profiles that were written, by what the file calls them. */
  import(token: string, also?: (made: ReadonlyMap<string, string>) => void): AgentsImported {
    const { agents } = this.#deps;
    const { read, seen } = this.#plans.take(token);
    const plan = this.#plan(read);
    if (seenOf(plan) !== seen) throw new Refusal('Something changed here since this was shown. Choose the file again.');
    const [newAgents, newSquads] = [plan.agents.filter(isWritten), plan.squads.filter(isWritten)];
    agents.atOnce(() => {
      const made = new Map(newAgents.map((planned) => [planned.item.id, writeAgent(agents, this.#deps, planned)]));
      const known = agents.squads.known();
      for (const planned of newSquads) writeSquad(agents.squads, planned, { known, made });
      also?.(made);
    });
    agents.squads.changed();
    return { agents: newAgents.length, squads: newSquads.length };
  }
}
