// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A JSON file of agents or of squads, as it is read: { version, agents } or { version, squads, agents }. Each entry is
// checked by itself, so that a wrong one is told with its reason and leaves the others. Nothing is written here.

import { isList, isRecord } from '../../../../shared/src/is-record';
import { AGENT_CLIS } from '../../../../shared/src/agent-profile';
import { readSquad, type SquadFields } from '../../../../shared/src/agent-squads';
import { fieldsOf, messageOf } from '../../../common/unknown-values';
import type { AgentsImportWrong } from '../../../common/ipc/agents-squads-api';
import { Refusal } from '../../session-control-messages';
import { cleaned, cleanedSkill, runsWith, setting, type Runners } from '../agent-package-plan';
import { permissionsOf } from '../agent-package-whole-parse';
import { readSkillWords, type SkillWords } from '../agent-skills';
import type { AgentCatalog } from '../catalog';
import { entrySkill, shippedSkill, shippedTexts, type AgentEntry, type EntrySkill } from './entry';

export const FILE_VERSION = 1;
/** More than any list the app can have. */
const MOST = 2000;
const MOST_SKILLS = 100;
const ID = /^[a-z\d][a-z\d-]{0,79}$/;
export const WRONG_ID = 'Its id is not in lower case letters, digits and dashes, 80 at most.';
export const isFileId = (value: string): boolean => ID.test(value);

const MAY_BE_UNSAID = ['role', 'instructions', 'icon', 'color'] as const;

/** An agent of the file, with what the user should know of how it was read. */
export interface ReadAgent {
  entry: AgentEntry;
  /** What the file does not say of it, which the entry has as a new agent would. */
  unsaid: (typeof MAY_BE_UNSAID)[number][];
  notes: string[];
}

export interface ReadSquad {
  id: string;
  fields: SquadFields;
  notes: string[];
}

export interface ReadFile {
  /** Its agents are those its squads use: the ones that are here stay as they are. */
  isOfSquads: boolean;
  agents: ReadAgent[];
  squads: ReadSquad[];
  wrong: AgentsImportWrong[];
}

export interface Reader extends Runners {
  catalog: AgentCatalog;
}

const idOf = (value: unknown): string => {
  if (typeof value !== 'string' || !isFileId(value)) throw new Refusal(WRONG_ID);
  return value;
};

/** What the list of the wrong ones calls an entry. */
const calledOf = (value: unknown, index: number): string => {
  const { name, id } = fieldsOf(value);
  const said = [name, id].find((one): one is string => typeof one === 'string' && one.trim() !== '');
  return said ? said.trim().slice(0, 80) : `Number ${index + 1}`;
};

function skillOf(value: unknown, catalog: AgentCatalog, notes: string[]): EntrySkill[] {
  if (typeof value === 'string') {
    if (shippedSkill(catalog, value)) return [value];
    notes.push(`The catalog of this version has no skill "${value.slice(0, 64)}": the agent comes without it.`);
    return [];
  }
  const { name, description, body, files } = fieldsOf(value);
  const shown = `the skill ${typeof name === 'string' ? name.slice(0, 64) : ''}`;
  const clean = (text: unknown): unknown => (typeof text === 'string' ? cleanedSkill(shown, text, notes) : text);
  const cleanFiles = isList(files) ? files.map((file: unknown) => ({ ...fieldsOf(file), text: clean(fieldsOf(file).text) })) : files;
  const words: SkillWords = readSkillWords({ name, description: clean(description), body: clean(body), ...(cleanFiles !== undefined && { files: cleanFiles }) });
  return [entrySkill(catalog, words)];
}

function skillsOf(value: unknown, catalog: AgentCatalog, notes: string[]): EntrySkill[] {
  if (value === undefined) return [];
  if (!isList(value) || value.length > MOST_SKILLS) throw new Refusal(`Its skills are not a list of ${MOST_SKILLS} at most.`);
  return value.flatMap((skill: unknown) => skillOf(skill, catalog, notes));
}

/** What it runs with, as this computer can; nothing when the file does not say. */
function runsOf({ cli, model, effort }: Record<string, unknown>, runners: Runners, notes: string[]): Pick<AgentEntry, 'cli' | 'model' | 'effort'> {
  if (cli === undefined && model === undefined && effort === undefined) return {};
  const wanted = { cli: AGENT_CLIS.find((one) => one === cli) ?? null, model: setting('model', model ?? ''), effort: setting('effort', effort ?? '') };
  const { notes: said, ...runs } = runsWith(wanted, runners);
  notes.push(...said);
  return runs;
}

function limitsOf({ permissions, toolGroups, callable, proposes, archived }: Record<string, unknown>, notes: string[]): Partial<AgentEntry> {
  return {
    ...(permissions !== undefined && { permissions: permissionsOf(permissions, notes) }),
    ...(isList(toolGroups) && { toolGroups: setting('toolGroups', toolGroups) }),
    ...(callable === false && { callable }),
    ...(proposes === false && { proposes }),
    ...(archived === true && { archived }),
  };
}

function agentOf(value: unknown, reader: Reader): ReadAgent {
  const { catalog } = reader;
  const given = fieldsOf(value);
  const id = idOf(given.id);
  const notes: string[] = [];
  const basedOn = typeof given.basedOn === 'string' && catalog.has(given.basedOn) ? given.basedOn : undefined;
  const shipped = shippedTexts(catalog, basedOn ?? id);
  const textOf = (key: 'name' | 'role' | 'instructions'): string => {
    const text = given[key] ?? '';
    return setting(key, typeof text === 'string' ? cleaned(`the ${key} of ${id}`, text, notes, shipped) : text);
  };
  return {
    entry: {
      ...{ id, name: textOf('name'), role: textOf('role'), ...(basedOn && { basedOn }), icon: setting('icon', given.icon ?? 'sparkle'), color: setting('color', given.color ?? 'indigo') },
      ...runsOf(given, reader, notes),
      ...limitsOf(given, notes),
      ...{ skills: skillsOf(given.skills, catalog, notes), instructions: textOf('instructions') },
    },
    unsaid: MAY_BE_UNSAID.filter((key) => given[key] === undefined),
    notes,
  };
}

function squadOf(value: unknown): ReadSquad {
  const id = idOf(fieldsOf(value).id);
  const { name, purpose, how, members } = readSquad(value);
  const notes: string[] = [];
  const clean = (text: string): string => cleaned(`the squad ${id}`, text, notes);
  return { id, fields: { name: clean(name), purpose: clean(purpose), how: clean(how), members: members.map((member) => ({ ...member, part: clean(member.part) })) }, notes };
}

/** The entries of a list, each once; what cannot be read goes in `wrong`. */
function entriesOf<Read>(value: unknown, what: AgentsImportWrong['what'], wrong: AgentsImportWrong[], read: (entry: unknown) => Read & { id: string }): Read[] {
  if (value === undefined) return [];
  if (!isList(value) || value.length > MOST) throw new Refusal(`The ${what}s of this file are not a list of ${MOST} at most.`);
  const seen = new Set<string>();
  return value.flatMap((entry: unknown, index) => {
    const left = (reason: string): [] => {
      wrong.push({ what, name: calledOf(entry, index), reason });
      return [];
    };
    try {
      const one = read(entry);
      if (seen.has(one.id)) return left('It is in the file twice: only the first is taken.');
      seen.add(one.id);
      return [one];
    } catch (err) {
      return left(messageOf(err));
    }
  });
}

function parsed(text: string): Record<string, unknown> {
  let file: unknown;
  try {
    file = JSON.parse(text);
  } catch {
    throw new Refusal('This is not valid JSON. Copy all of it, from the first { to the last }.');
  }
  if (!isRecord(file) || isList(file) || (file.agents === undefined && file.squads === undefined)) throw new Refusal('This is neither a file of agents nor one of squads.');
  if (typeof file.version === 'number' && file.version > FILE_VERSION) throw new Refusal('This file is of a newer Axiboard. Update Axiboard to import it.');
  if (file.version !== FILE_VERSION) throw new Refusal('This version of the file is not known.');
  return file;
}

export function readAgentsFile(text: string, reader: Reader): ReadFile {
  const file = parsed(text);
  const wrong: AgentsImportWrong[] = [];
  const agents = entriesOf(file.agents, 'agent', wrong, (value) => {
    const read = agentOf(value, reader);
    return { id: read.entry.id, ...read };
  });
  return { isOfSquads: file.squads !== undefined, agents, squads: entriesOf(file.squads, 'squad', wrong, squadOf), wrong };
}
