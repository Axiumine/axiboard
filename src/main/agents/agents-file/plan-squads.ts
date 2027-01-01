// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The squads as the JSON file has them, and what those of a file would change here. A squad is taken whole, by its id,
// or it is told why it is not: every member must be here or in the file.

import { isSquadMember, type AgentSquad, type SquadFields, type SquadMember } from '../../../../shared/src/agent-squads';
import type { AgentsImportItem, AgentsImportWrong } from '../../../common/ipc/agents-squads-api';
import { messageOf } from '../../../common/unknown-values';
import { Refusal } from '../../session-control-messages';
import { maskSecretsOnly } from '../agent-package-mask';
import { checkFiles } from '../skill-check';
import { hasSquads, type KnownAgents } from '../squads/members';
import { squadAmong, type AgentSquads } from '../squads/service';
import type { ReadSquad } from './read';

export interface PlannedSquad {
  item: AgentsImportItem;
  /** Its members as the file names them. */
  fields: SquadFields;
}

/** A squad as a file has it: its agents by the ids the file gives them, and no secret in its words. */
export function fileSquad({ id, name, purpose, how, members }: AgentSquad, known: KnownAgents): { id: string } & SquadFields {
  const masked = (text: string): string => maskSecretsOnly(text).text;
  const memberOf = (member: SquadMember): SquadMember => (isSquadMember(member) ? { squad: member.squad, part: masked(member.part) } : { agent: known.fileIdOf(member.agent), part: masked(member.part) });
  return { id, name: masked(name), purpose: masked(purpose), how: masked(how), members: members.map(memberOf) };
}

interface Around {
  known: KnownAgents;
  /** The agents the file brings, by the ids it gives them. */
  coming: ReadonlySet<string>;
  /** The names that are an agent's or a preset's. */
  taken: ReadonlySet<string>;
}

const refOf = (member: SquadMember): string => (isSquadMember(member) ? member.squad : member.agent);

/** The first member that is nowhere: not here, not in the file, and not gone from this same squad before. */
function missingIn({ members }: SquadFields, squads: readonly AgentSquad[], before: SquadFields | null, { known, coming }: Around): string | null {
  const isKnown = (member: SquadMember): boolean => (isSquadMember(member) ? squads.some(({ id }) => id === member.squad) : coming.has(member.agent) || known.refOf(member.agent) !== null);
  const wasThere = (member: SquadMember): boolean => before?.members.some((one) => refOf(one) === refOf(member)) ?? false;
  const missing = members.find((member) => !isKnown(member) && !wasThere(member));
  return missing ? refOf(missing) : null;
}

/** The squad as it will be among the others, or the reason why it cannot. */
function planSquad({ id, fields, notes }: ReadSquad, squads: readonly AgentSquad[], around: Around): PlannedSquad {
  if (around.taken.has(id) || around.coming.has(id)) throw new Refusal(`"${id}" is the name of an agent or of a ready-made squad here.`);
  const here = squads.find((squad) => squad.id === id);
  const before = here ? fileSquad(here, around.known) : null;
  const missing = missingIn(fields, squads, before, around);
  if (missing !== null) throw new Refusal(`"${missing}" is neither here nor in the file.`);
  squadAmong(fields, { id, squads, agents: around.known });
  const item: AgentsImportItem = { what: 'squad', id, name: fields.name, status: before ? 'replaces' : 'new', files: [], warnings: [], notes };
  if (JSON.stringify(before) === JSON.stringify({ id, ...fields })) return { item: { ...item, status: 'same' }, fields };
  const files = [{ path: 'squad.json', text: `${JSON.stringify(fields, null, 2)}\n` }];
  return { item: { ...item, files, warnings: checkFiles(files) }, fields };
}

/** Those with agents only come first: the others are made of them. */
export function planSquads(read: readonly ReadSquad[], squads: AgentSquads, around: Omit<Around, 'taken'>): { planned: PlannedSquad[]; wrong: AgentsImportWrong[] } {
  const wrong: AgentsImportWrong[] = [];
  let list: AgentSquad[] = squads.store.list();
  const taken = new Set(squads.taken());
  const inOrder = [...read.filter(({ fields }) => !hasSquads(fields)), ...read.filter(({ fields }) => hasSquads(fields))];
  const planned = inOrder.flatMap((one) => {
    try {
      const plan = planSquad(one, list, { ...around, taken });
      const { id, fields } = one;
      list = [...list.filter((squad) => squad.id !== id), { id, ...fields, origin: 'own' }];
      return [plan];
    } catch (err) {
      wrong.push({ what: 'squad', name: one.fields.name, reason: messageOf(err) });
      return [];
    }
  });
  return { planned, wrong };
}

/** Writes one of the plan; `made` are the agents the file brought, by the ids it gives them. */
export function writeSquad(squads: AgentSquads, { item: { id }, fields }: PlannedSquad, { known, made }: { known: KnownAgents; made: ReadonlyMap<string, string> }): void {
  const members = fields.members.map((member) => (isSquadMember(member) ? member : { ...member, agent: made.get(member.agent) ?? known.refOf(member.agent) ?? member.agent }));
  squads.store.save(id, { ...fields, members });
}
