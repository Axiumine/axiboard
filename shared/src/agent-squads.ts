// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A squad of agents: who is in it, the part of each, and how they work together. The session that is given a squad
// leads it and starts its members. A member is an agent or another squad, one level deep: a squad that has squads is in
// none. The ones of the app are src/common/squads/default-squads.json; what the user makes or changes is in the
// database (src/main/agents/squads/store.ts).
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.

import type { AgentCli, AgentProfile } from './agent-profile';
import { isList, isRecord } from './is-record';

const SQUAD_NAME_MAX = 60;
/** One line: the lists show it, and sessions choose by it. */
const SQUAD_PURPOSE_MAX = 200;
const SQUAD_HOW_MAX = 4000;
const SQUAD_PART_MAX = 400;
const SQUAD_MEMBERS_MIN = 2;
/** As many sessions as one may start, unless the user changed it. */
const SQUAD_MEMBERS_MAX = 6;
const ID_MAX = 100;

/** `agent`: the id of one of the catalog, or that of one of the user's; `squad`: the id of another squad. */
type SquadMember = { agent: string; part: string } | { squad: string; part: string };

interface SquadFields {
  name: string;
  purpose: string;
  /** How they work together, for the session that leads; '' to leave it to that session. */
  how: string;
  members: SquadMember[];
}

/** The app's, the app's but changed by the user, or the user's. */
type SquadOrigin = 'default' | 'changed' | 'own';

interface AgentSquad extends SquadFields {
  /** What sessions name it by, as `@interface-squad`. It stays when the name changes. */
  id: string;
  origin: SquadOrigin;
}

/** What a list shows of a member. */
interface SquadMemberFacts {
  /** What sessions name it by; '' when it is not there. */
  slug: string;
  name: string;
  role: string;
  /** Why it cannot work in the squad; '' when it can. */
  problem: string;
}

type SquadMemberRow = SquadMember & SquadMemberFacts;

interface SquadRow extends AgentSquad {
  members: SquadMemberRow[];
  /** The most sessions it starts, the leads of its squads among them. */
  sessions: number;
  /** The names of the squads it is in. */
  usedBy: string[];
  /** Why sessions cannot name it; '' when they can. */
  problem: string;
}

/** The squads as a window or a device gets them. */
interface SquadsState {
  squads: SquadRow[];
  /** How many of the app's were changed or deleted. */
  changedDefaults: number;
  /** The CLI of a session that leads one, unless another is chosen. */
  leadCli: AgentCli;
}

/** Why sessions cannot have an agent of the user's work; '' when they can. */
function agentProblem({ status, approved, callable }: Pick<AgentProfile, 'status' | 'approved' | 'callable'>): string {
  if (status !== 'active') return 'It is archived.';
  if (!approved) return 'It waits for your approval.';
  return callable ? '' : 'You do not let sessions call it.';
}

const isSquadMember = (member: SquadMember): member is { squad: string; part: string } => 'squad' in member;

const isId = (value: unknown): value is string => typeof value === 'string' && value !== '' && value.length <= ID_MAX;

function textOf(value: unknown, what: string, most: number): string {
  if (value !== undefined && typeof value !== 'string') throw new Error(`${what} must be text`);
  const text = (value ?? '').trim();
  if (text.length > most) throw new Error(`${what} is longer than ${most} characters`);
  return text;
}

const lineOf = (value: unknown, what: string, most: number): string => textOf(typeof value === 'string' ? value.replace(/\s+/g, ' ') : value, what, most);

function memberOf(value: unknown): SquadMember {
  const { agent, squad, part }: Record<string, unknown> = isRecord(value) ? value : {};
  const own = { part: lineOf(part, 'The part of a member', SQUAD_PART_MAX) };
  if (isId(agent) && squad === undefined) return { agent, ...own };
  if (isId(squad) && agent === undefined) return { squad, ...own };
  throw new Error('A member of a squad is an agent or a squad');
}

/** A squad as a window, a device or a file sent it, checked and cleaned. Throws, with a sentence for the user. */
function readSquad(value: unknown): SquadFields {
  const { name, purpose, how, members }: Record<string, unknown> = isRecord(value) ? value : {};
  const read = {
    name: lineOf(name, 'The name', SQUAD_NAME_MAX),
    purpose: lineOf(purpose, 'What it is for', SQUAD_PURPOSE_MAX),
    how: textOf(typeof how === 'string' ? how.replace(/\r\n?/g, '\n') : how, 'How they work', SQUAD_HOW_MAX),
  };
  if (!read.name) throw new Error('The squad has no name');
  if (!read.purpose) throw new Error('Write what the squad is for: sessions choose by it');
  if (!isList(members) || members.length < SQUAD_MEMBERS_MIN || members.length > SQUAD_MEMBERS_MAX) throw new Error(`A squad has from ${SQUAD_MEMBERS_MIN} to ${SQUAD_MEMBERS_MAX} members`);
  return { ...read, members: members.map(memberOf) };
}

/** What "New squad…" says of a squad of agents: what it is for, and what starting it means. */
const squadStartNote = ({ purpose, sessions }: Pick<SquadRow, 'purpose' | 'sessions'>): string => `${purpose.replace(/\.?$/, '.')} One session leads it and starts its agents when their part is due: ${sessions} more sessions at most.`;

export type { SquadMember, SquadFields, SquadOrigin, AgentSquad, SquadMemberFacts, SquadMemberRow, SquadRow, SquadsState };
export { SQUAD_NAME_MAX, SQUAD_PURPOSE_MAX, SQUAD_HOW_MAX, SQUAD_PART_MAX, SQUAD_MEMBERS_MIN, SQUAD_MEMBERS_MAX, agentProblem, isSquadMember, readSquad, squadStartNote };
