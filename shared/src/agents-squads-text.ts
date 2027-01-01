// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Settings › Agents & Squads: what its lists show, who can be a member of the squad being written, and the words of the
// questions, of the files and of what an import would bring.
//
// Shared with the phone app: no DOM, no Node.

import type { AgentCatalogList, CatalogAgentRow } from './agent-catalog';
import type { AgentProfileRow } from './agent-profile';
import { SQUAD_MEMBERS_MAX, agentProblem, isSquadMember, type SquadFields, type SquadMemberRow, type SquadOrigin, type SquadRow } from './agent-squads';
import type { AgentsFileKind, AgentsImported, AgentsImportItem, AgentsImportPreview } from './remote/dto-agents-squads';

/** A squad while it is written: its members with what is shown of each. */
interface SquadDraft extends Omit<SquadFields, 'members'> {
  members: SquadMemberRow[];
}

/** Those that can still join, under a heading. */
interface MemberGroup {
  name: string;
  members: SquadMemberRow[];
}

interface AgentsKnown {
  catalog: AgentCatalogList;
  rows: readonly AgentProfileRow[];
}

/** An agent of the list: the user's, or one of the catalog that is not the user's yet. */
interface ListedAgent {
  key: string;
  row: AgentProfileRow | null;
  /** The one of the catalog it is, or was made of. */
  agent: CatalogAgentRow | null;
  name: string;
  role: string;
  icon: string;
  color: string;
  isChanged: boolean;
}

interface AgentsAsked {
  query: string;
  /** '' for all, one of AGENTS_SHOWN, or an area. */
  area: string;
  /** The ids of the agents that are not as the catalog has them. */
  changed: readonly string[];
}

/** A question to answer with yes before something is lost. */
interface AgentsQuestion {
  title: string;
  text: string;
  yes: string;
}

const SQUADS_WORDS = {
  page: 'Agents & Squads',
  squads: 'Squads',
  agents: 'Agents',
  files: 'Files',
  about: 'A squad is a group of agents for one goal. Name it in a session with @, or choose it in New squad…: the session leads it and starts its agents.',
  create: 'Create squad',
  none: 'No squad matches your search.',
  noAgent: 'No agent matches your search.',
  unread: 'The squads could not be read.',
  loading: 'Reading the squads…',
  name: 'Name',
  purpose: 'What it is for',
  purposeHint: 'Sessions choose a squad by it.',
  members: 'Members',
  addMember: 'Add a member…',
  full: `A squad has ${SQUAD_MEMBERS_MAX} members at most.`,
  part: 'Its part in the squad',
  how: 'How they work together',
  howHint: 'Who starts, what each one waits for, how it ends. Leave it empty to let the session decide.',
  callable: 'Sessions can call it',
  exportNote: 'Every one, those of Axiboard and yours, as they are now. No memory, and secrets are masked.',
  importNote: 'You see what the file brings before anything changes.',
  chooseFile: 'Choose a file…',
  paste: 'Or paste the JSON here',
  read: 'Read it',
  another: 'Choose another',
  importTitle: 'Import agents and squads',
  arrives: 'An agent that comes from a file waits for your approval before it works.',
  same: 'as they are here already',
} as const;

/** The two JSON files: their name, and what each holds. */
const AGENTS_FILE_WORDS: Record<AgentsFileKind, { title: string; about: string }> = {
  squads: { title: 'Squads as JSON', about: 'Every squad as it is now, those of Axiboard and yours, with the agents of yours that they use.' },
  agents: { title: 'Agents as JSON', about: 'Every agent as it is now, those of the catalog and yours. No memory, and secrets are masked.' },
};

const OWN_AGENTS = 'own';
const CHANGED_AGENTS = 'changed';
const MADE_BY_YOU = 'Made by you';
/** What the list of the agents can be narrowed to, before the areas. */
const AGENTS_SHOWN: readonly { id: string; name: string }[] = [
  { id: '', name: 'All agents' },
  { id: OWN_AGENTS, name: MADE_BY_YOU },
  { id: CHANGED_AGENTS, name: 'Changed by you' },
];

const MARKS: Record<SquadOrigin, string> = { default: 'Axiboard', changed: 'Changed', own: 'Yours' };
const squadMark = (origin: SquadOrigin): string => MARKS[origin];

const counted = (count: number, one: string): string => `${count} ${one}${count === 1 ? '' : 's'}`;

const squadLine = ({ members, sessions }: Pick<SquadRow, 'members' | 'sessions'>): string => `${counted(members.length, 'member')} · ${sessions} sessions at most`;

/** What to look at in a squad: why it cannot be named, or which members cannot work. */
function squadProblems({ problem, members }: Pick<SquadRow, 'problem' | 'members'>): string[] {
  const own = problem ? [problem] : [];
  return [...own, ...members.filter((member) => member.problem).map((member) => `${member.name}: ${member.problem}`)];
}

const wordsOf = (query: string): string[] => query.toLowerCase().split(/\s+/).filter(Boolean);

function isFound(query: string, texts: readonly string[]): boolean {
  const text = texts.join('\n').toLowerCase();
  return wordsOf(query).every((word) => text.includes(word));
}

const matchingSquads = (squads: readonly SquadRow[], query: string): SquadRow[] => squads.filter(({ id, name, purpose, members }) => isFound(query, [id, name, purpose, ...members.map((member) => member.name)]));

const NEW_SQUAD: SquadDraft = { name: '', purpose: '', how: '', members: [] };

const draftOfSquad = (squad: SquadRow | null): SquadDraft => (squad ? { name: squad.name, purpose: squad.purpose, how: squad.how, members: squad.members } : NEW_SQUAD);

/** What is saved of it. */
const fieldsOfDraft = ({ members, ...words }: SquadDraft): SquadFields => ({
  ...words,
  members: members.map((member) => (isSquadMember(member) ? { squad: member.squad, part: member.part } : { agent: member.agent, part: member.part })),
});

/** What a squad keeps a member by. */
const memberId = (member: SquadMemberRow): string => (isSquadMember(member) ? member.squad : member.agent);

/** The member one place up (-1) or down (1). */
function movedMember(members: readonly SquadMemberRow[], index: number, by: -1 | 1): SquadMemberRow[] {
  const next = [...members];
  const [moved] = next.splice(index, 1);
  if (moved) next.splice(Math.max(0, index + by), 0, moved);
  return next;
}

const memberOfRow = (row: AgentProfileRow): SquadMemberRow => ({ agent: row.id, part: '', slug: row.slug, name: row.name, role: row.role, problem: agentProblem(row) });
const memberOfCatalog = ({ id, name, role }: CatalogAgentRow): SquadMemberRow => ({ agent: id, part: '', slug: id, name, role, problem: '' });

/** The agents by heading: the user's own, then each area with its agents, those that are the user's as the user has them. */
function agentGroups({ catalog, rows }: AgentsKnown): MemberGroup[] {
  const ready = new Set(catalog.agents.map(({ id }) => id));
  const names = new Set(rows.map(({ slug }) => slug));
  const active = rows.filter(({ status }) => status === 'active');
  const ofArea = (area: string): SquadMemberRow[] =>
    catalog.agents
      .filter((agent) => agent.area === area)
      .flatMap((agent) => {
        const made = rows.some(({ catalogId }) => catalogId === agent.id);
        if (made) return active.filter(({ catalogId }) => catalogId === agent.id).map(memberOfRow);
        // An agent of the user's with its name is the one that sessions call.
        return names.has(agent.id) ? [] : [memberOfCatalog(agent)];
      });
  return [{ name: MADE_BY_YOU, members: active.filter(({ catalogId }) => !ready.has(catalogId ?? '')).map(memberOfRow) }, ...catalog.areas.map(({ id, name }) => ({ name, members: ofArea(id) }))];
}

/** The squads that can be in this one: those of agents only, and none when this one is itself in another. */
function squadGroup(squads: readonly SquadRow[], edited: SquadRow | null): MemberGroup {
  const free = edited?.usedBy.length ? [] : squads.filter(({ id, members }) => id !== edited?.id && !members.some(isSquadMember));
  return { name: SQUADS_WORDS.squads, members: free.map(({ id, name, purpose }) => ({ squad: id, part: '', slug: id, name, role: purpose, problem: '' })) };
}

/** Who can still join the squad: agents of Axiboard and of the user's, and other squads. */
function memberGroups(known: AgentsKnown & { squads: readonly SquadRow[] }, edited: SquadRow | null, draft: SquadDraft): MemberGroup[] {
  const chosen = new Set(draft.members.map(({ slug }) => slug));
  return [squadGroup(known.squads, edited), ...agentGroups(known)].map(({ name, members }) => ({ name, members: members.filter(({ slug }) => !chosen.has(slug)) })).filter(({ members }) => members.length > 0);
}

/** Those of the groups that a search finds, by name, by what they do or by the group's name. */
const matchingMembers = (groups: readonly MemberGroup[], query: string): MemberGroup[] => groups.map(({ name, members }) => ({ name, members: members.filter((member) => isFound(query, [member.name, member.role, name])) })).filter(({ members }) => members.length > 0);

/** Every agent there is, the user's first. */
function allAgents({ catalog, rows }: AgentsKnown, changed: readonly string[]): ListedAgent[] {
  const made = new Set(rows.map(({ catalogId }) => catalogId));
  const own = rows.map((row) => ({ key: row.id, row, agent: catalog.agents.find(({ id }) => id === row.catalogId) ?? null, name: row.name, role: row.role, icon: row.icon, color: row.color, isChanged: changed.includes(row.id) }));
  const ready = catalog.agents.filter(({ id }) => !made.has(id)).map((agent) => ({ key: `catalog:${agent.id}`, row: null, agent, name: agent.name, role: agent.role, icon: agent.icon, color: agent.color, isChanged: false }));
  return [...own, ...ready];
}

function listedAgents(known: AgentsKnown, { query, area, changed }: AgentsAsked): ListedAgent[] {
  const areaName = new Map(known.catalog.areas.map(({ id, name }) => [id, name]));
  const isShown = ({ agent, isChanged }: ListedAgent): boolean => {
    if (area === CHANGED_AGENTS) return isChanged;
    if (area === OWN_AGENTS) return agent === null;
    return area === '' || agent?.area === area;
  };
  return allAgents(known, changed).filter((one) => isShown(one) && isFound(query, [one.name, one.role, areaName.get(one.agent?.area ?? '') ?? '']));
}

function deleteSquadQuestion({ name, origin, usedBy }: Pick<SquadRow, 'name' | 'origin' | 'usedBy'>): AgentsQuestion {
  const inside = usedBy.length ? ` It is a member of ${usedBy.join(', ')}, which will miss it.` : '';
  const back = origin === 'own' ? 'It cannot be brought back.' : 'Restore defaults brings it back.';
  return { title: `Delete ${name}?`, text: `${back}${inside} Its agents stay.`, yes: 'Delete' };
}

const restoreSquadQuestion = ({ name }: Pick<SquadRow, 'name'>): AgentsQuestion => ({ title: `Restore ${name}?`, text: 'It goes back to what Axiboard brings. What you changed in it is lost.', yes: 'Restore' });

const restoreAgentQuestion = (name: string): AgentsQuestion => ({
  title: `Restore ${name}?`,
  text: 'Its name, instructions, skills and settings go back to the catalog’s. Its memory, sessions and actions stay, and the instructions of before are in its history.',
  yes: 'Restore',
});

const RESTORE_QUESTIONS: Record<AgentsFileKind, AgentsQuestion> = {
  squads: { title: 'Restore the squads of Axiboard?', text: 'Those you changed or deleted go back to what they were. Your own squads stay.', yes: 'Restore' },
  agents: { title: 'Restore the agents of the catalog?', text: 'Their names, instructions, skills and settings go back to the catalog’s. Their memory, sessions and actions stay. Your own agents do not change.', yes: 'Restore' },
};

/** What Restore defaults would put back. */
function changedText(kind: AgentsFileKind, count: number): string {
  if (count === 0) return kind === 'squads' ? 'The squads of Axiboard are as it brings them.' : 'The agents of the catalog are as it brings them.';
  return kind === 'squads' ? `You changed or deleted ${counted(count, 'squad')} of Axiboard.` : `You changed ${counted(count, 'agent')} of the catalog.`;
}

const exportedAgentsText = (kind: AgentsFileKind, count: number): string => `Exported ${counted(count, kind === 'squads' ? 'squad' : 'agent')}.`;

function importedAgentsText({ agents, squads }: AgentsImported): string {
  const parts = [...(squads ? [counted(squads, 'squad')] : []), ...(agents ? [counted(agents, 'agent')] : [])];
  return `Imported ${parts.join(' and ') || 'nothing'}.`;
}

/** What an import writes; the others are here already. */
const importChanges = ({ items }: AgentsImportPreview): AgentsImportItem[] => items.filter(({ status }) => status !== 'same');

/** The preview in a line: "2 new · 1 replaced · 200 as they are here already · 1 not imported". */
function importSummary({ items, wrong }: AgentsImportPreview): string {
  const count = (status: AgentsImportItem['status']): number => items.filter((item) => item.status === status).length;
  const parts: [number, string][] = [
    [count('new'), 'new'],
    [count('replaces'), 'replaced'],
    [count('same'), SQUADS_WORDS.same],
    [wrong.length, 'not imported'],
  ];
  const said = parts.filter(([many]) => many > 0).map(([many, words]) => `${many} ${words}`);
  return said.join(' · ') || 'The file is empty.';
}

const importItemLine = ({ what, status }: Pick<AgentsImportItem, 'what' | 'status'>): string => `${what === 'squad' ? 'Squad' : 'Agent'} · ${status === 'new' ? 'new' : 'replaces the one here'}`;

export type { SquadDraft, MemberGroup, ListedAgent, AgentsQuestion };
export {
  SQUADS_WORDS,
  AGENTS_FILE_WORDS,
  AGENTS_SHOWN,
  RESTORE_QUESTIONS,
  squadMark,
  squadLine,
  squadProblems,
  matchingSquads,
  draftOfSquad,
  fieldsOfDraft,
  memberId,
  movedMember,
  memberGroups,
  matchingMembers,
  listedAgents,
  deleteSquadQuestion,
  restoreSquadQuestion,
  restoreAgentQuestion,
  changedText,
  exportedAgentsText,
  importedAgentsText,
  importChanges,
  importSummary,
  importItemLine,
};
