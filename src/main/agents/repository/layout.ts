// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents and the squads of a repository as its files have them, both ways: a folder for each agent, with its
// instructions in Markdown, and a file for each squad. What is not in the lists here is in no file. Two that say the same
// have the same hash, however their JSON is laid out and their lines end. Pure.

import { createHash } from 'node:crypto';
import type { AgentPermissions, AgentProfile } from '../../../../shared/src/agent-profile';
import { isSquadMember, readSquad, type SquadFields } from '../../../../shared/src/agent-squads';
import { isList, isRecord } from '../../../../shared/src/is-record';
import type { AgentPackageFile } from '../../../common/ipc/agents-package-api';
import { fieldsOf } from '../../../common/unknown-values';
import { Refusal } from '../../session-control-messages';
import { noticeFile, PACKAGE_FORMAT, PACKAGE_VERSION, skillFiles } from '../agent-package';
import { manifestOf, skillOf } from '../agent-package-parse';
import type { PackageFolder } from '../agent-package-read';
import type { SkillWords } from '../agent-skills';
import { oneLine } from '../knowledge-text';

export const TEAM_FOLDER = '.axiboard-team';
const SQUAD_VERSION = 1;

/** What of an agent is in its files. A field that AgentProfile gets does not compile until it is decided here. */
export const FIELDS = {
  ...({ name: 'shared', role: 'shared', instructions: 'shared', icon: 'shared', color: 'shared' } as const),
  ...({ cli: 'shared', model: 'shared', effort: 'shared' } as const),
  ...({ permissions: 'shared', toolGroups: 'shared', callable: 'shared', proposes: 'shared' } as const),
  ...({ id: 'kept', slug: 'kept', catalogId: 'kept', claudeConfigDir: 'kept', approved: 'kept', status: 'kept', origin: 'kept' } as const),
  ...({ revision: 'kept', sortOrder: 'kept', firstUsedAt: 'kept', createdAt: 'kept', updatedAt: 'kept' } as const),
} satisfies Record<keyof AgentProfile, 'shared' | 'kept'>;
type SharedField = { [Key in keyof AgentProfile]: (typeof FIELDS)[Key] extends 'shared' ? Key : never }[keyof AgentProfile];

/** The settings of agent.json, in the order it has them. */
const SETTINGS = ['name', 'role', 'icon', 'color', 'cli', 'model', 'effort', 'permissions', 'toolGroups', 'callable', 'proposes', 'textsFrom', 'skills'] as const;
const TAKEN: readonly string[] = ['format', 'version', ...SETTINGS];
const SQUAD_TAKEN: readonly string[] = ['version', 'name', 'purpose', 'how', 'members'];
/** What the folder of an agent exported by hand may have, and nobody takes from a repository. */
const NOT_READ: readonly (readonly [keyof PackageFolder, string])[] = [
  ['memory', 'memory.md'],
  ['history', 'history.json'],
  ['wholeMemory', 'memory.json'],
  ['waitingSkills', 'waiting-skills.json'],
];
const MOST_TOLD = 20;

/** An agent as its files have it. What a file says is checked later, by what reads any file of agents (agents-file/read.ts). */
export interface TeamAgent {
  settings: Partial<Record<(typeof SETTINGS)[number], unknown>>;
  instructions: string;
  /** Its own, with their texts: those of the catalog are in the settings, by their names. */
  skills: (SkillWords & { files: readonly AgentPackageFile[] })[];
}

/** The strictest value of each permission. No folder is stricter, so that none is widened by a file. */
const STRICTEST: Required<AgentPermissions> = { permissionMode: 'plan', codexSandbox: 'read-only', codexApproval: 'on-request', dangerouslySkipPermissions: false };

/** The permissions a file may have: every other one is the user's to give, and is named in `left`. */
export function strictestOnly(permissions: object): { kept: AgentPermissions; left: string[] } {
  const strict = Object.entries(STRICTEST);
  const isStrict = ([key, value]: [string, unknown]): boolean => strict.some(([one, strictest]) => one === key && strictest === value);
  const said: [string, unknown][] = Object.entries(permissions);
  const kept: AgentPermissions = Object.fromEntries(strict.filter(([key]) => said.some((one) => one[0] === key && isStrict(one))));
  return { kept, left: said.filter((one) => !isStrict(one)).map(([key]) => key) };
}

export const withLf = (text: string): string => text.replace(/\r\n?/g, '\n');

export const hashOf = (said: TeamAgent | SquadFields): string => createHash('sha256').update(JSON.stringify(said)).digest('hex');

const inOrder = (said: TeamAgent['settings']): TeamAgent['settings'] => Object.fromEntries(SETTINGS.flatMap((key) => (said[key] === undefined ? [] : [[key, said[key]]])));

const unlessEmpty = <Value extends object>(value: Value): Value | undefined => (Object.keys(value).length > 0 ? value : undefined);

/** In the order of the characters, which is one on every computer. */
const ordered = <One>(list: readonly One[], nameOf: (one: One) => string): One[] => list.toSorted((a, b) => Number(nameOf(a) > nameOf(b)) - Number(nameOf(a) < nameOf(b)));
const orderedNames = (names: readonly string[]): string[] => ordered(names, (name) => name);
const orderedSkills = (skills: TeamAgent['skills']): TeamAgent['skills'] => ordered(skills, ({ name }) => name);

/** A skill as the files have it. */
export const teamSkill = ({ name, description, body, files = [] }: SkillWords): TeamAgent['skills'][number] => ({ name, description: withLf(description), body: withLf(body), files: files.map(({ path, text }) => ({ path, text: withLf(text) })) });

/** `textsFrom`: the agent of the catalog its words come from, for the notice of their licence. */
export function agentOf(profile: Pick<AgentProfile, SharedField>, textsFrom: string | null, skills: { ofCatalog: readonly string[]; own: readonly SkillWords[] }): TeamAgent {
  const { name, role, icon, color, cli, model, effort, permissions, toolGroups, callable, proposes, instructions } = profile;
  const settings = inOrder({
    ...{ name, role, icon, color, cli, model, effort, permissions: unlessEmpty(strictestOnly(permissions).kept) },
    ...{ toolGroups: toolGroups ?? undefined, callable: callable ? undefined : false, proposes: proposes ? undefined : false },
    ...{ textsFrom: textsFrom ?? undefined, skills: unlessEmpty(orderedNames(skills.ofCatalog)) },
  });
  return { settings, instructions: withLf(instructions), skills: orderedSkills(skills.own.map(teamSkill)) };
}

const jsonFile = (path: string, content: object): AgentPackageFile => ({ path, text: `${JSON.stringify(content, null, 2)}\n` });

/** The files of an agent, in its folder. */
export function agentFiles({ settings, instructions, skills }: TeamAgent, notice: string): AgentPackageFile[] {
  return [jsonFile('agent.json', { format: PACKAGE_FORMAT, version: PACKAGE_VERSION, ...settings }), { path: 'INSTRUCTIONS.md', text: `${instructions}\n` }, ...skills.flatMap((skill) => skillFiles(skill, (_file, text) => text)), ...noticeFile(withLf(notice))];
}

function told(what: string, names: readonly string[]): string[] {
  const more = names.length > MOST_TOLD ? ` and ${names.length - MOST_TOLD} more` : '';
  return names.length > 0 ? [`${what}: ${names.slice(0, MOST_TOLD).map(oneLine).join(', ')}${more}.`] : [];
}

function permissionsIn(value: unknown, notes: string[]): AgentPermissions | undefined {
  const { kept, left } = strictestOnly(isRecord(value) ? value : {});
  notes.push(...told('Permissions that only you can give, on the page of the agent, and are not taken from a repository', left));
  return unlessEmpty(kept);
}

function namesIn(value: unknown): string[] | undefined {
  const names = isList(value) ? value.filter((name): name is string => typeof name === 'string') : [];
  return unlessEmpty(orderedNames(names));
}

/** What the folder of an agent says, and what of it is not taken. */
export function agentIn(folder: PackageFolder): { agent: TeamAgent; notes: string[] } {
  const manifest = manifestOf(folder.manifest);
  if (manifest.version !== PACKAGE_VERSION) throw new Refusal('This is a complete export of an agent, with what it remembers. Import it from the Agents tab.');
  const unread = NOT_READ.flatMap(([key, file]) => (folder[key] === null ? [] : [file]));
  const notes = [
    ...told(
      'Not taken from agent.json',
      Object.keys(manifest).filter((key) => !TAKEN.includes(key)),
    ),
    ...told('Files that are not read', [...folder.ignored, ...unread]),
  ];
  const { permissions, toolGroups, callable, proposes, skills } = manifest;
  const settings = inOrder({
    ...manifest,
    ...{ permissions: permissionsIn(permissions, notes), toolGroups: isList(toolGroups) ? toolGroups : undefined },
    ...{ callable: callable === false ? false : undefined, proposes: proposes === false ? false : undefined, skills: namesIn(skills) },
  });
  const own = folder.skills.map((skill) => teamSkill(skillOf(skill, notes)));
  return { agent: { settings, instructions: folder.instructions.replace(/\n$/, ''), skills: orderedSkills(own) }, notes };
}

/** The names of the skills of the catalog that an agent has; none for no agent. */
export const catalogSkills = (agent: TeamAgent | null): readonly unknown[] => (isList(agent?.settings.skills) ? agent.settings.skills : []);

/** An entry of a JSON file of agents (agents-file/read.ts), which checks it. */
export function entryOf(id: string, agent: TeamAgent): object {
  const { settings, instructions, skills } = agent;
  const { textsFrom, ...said } = settings;
  return { id, ...said, basedOn: textsFrom, skills: [...catalogSkills(agent), ...skills], instructions };
}

/** A squad with its fields in one order, whoever made it. */
export const squadOf = ({ name, purpose, how, members }: SquadFields): SquadFields => ({ name, purpose, how: withLf(how), members: members.map((member) => (isSquadMember(member) ? { squad: member.squad, part: member.part } : { agent: member.agent, part: member.part })) });

export const squadFile = (path: string, squad: SquadFields): AgentPackageFile => jsonFile(path, { version: SQUAD_VERSION, ...squad });

function parsed(text: string): Record<string, unknown> {
  try {
    return fieldsOf(JSON.parse(text));
  } catch {
    throw new Refusal('It is not valid JSON.');
  }
}

/** What the file of a squad says, its members by the names the repository has for them. */
export function squadIn(text: string): { squad: SquadFields; notes: string[] } {
  const read = parsed(text);
  const { version } = read;
  if (typeof version === 'number' && version > SQUAD_VERSION) throw new Refusal('This squad was written by a newer Axiboard. Update Axiboard to read it.');
  if (version !== SQUAD_VERSION) throw new Refusal('This is not a squad of Axiboard, or its version is not known.');
  const notes = told(
    'Not taken from its file',
    Object.keys(read).filter((key) => !SQUAD_TAKEN.includes(key)),
  );
  return { squad: squadOf(readSquad(read)), notes };
}
