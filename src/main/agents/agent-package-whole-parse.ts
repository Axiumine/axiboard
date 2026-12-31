// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a complete export has beside a copy to share (agent-package-whole.ts), checked: with it the agent can come back
// as it was (agent-package-back.ts). A part that cannot be read stops the import, with its file. Pure.

import { AGENT_EVIDENCE_MAX, AGENT_EVIDENCE_TEXT_MAX, AGENT_MEMORY_TEXT_MAX, type AgentMemory, type AgentMemoryKind } from '../../../shared/src/agent-knowledge';
import { AGENT_INSTRUCTIONS_MAX, strictest, type AgentProfile, type AgentRevision } from '../../../shared/src/agent-profile';
import { fieldsOf, isList, messageOf } from '../../common/unknown-values';
import { Refusal } from '../session-control-messages';
import { cleaned, cleanedSkill, setting } from './agent-package-plan';
import type { KnownProject } from './agent-package-whole';
import type { PackageFolder } from './agent-package-read';
import { readSkillWords, type SkillPast, type SkillWords, type WaitingSkill } from './agent-skills';
import { oneLine } from './knowledge-text';

/** The settings that come back beside those of any import. */
export type WholeSettings = Pick<AgentProfile, 'permissions' | 'toolGroups' | 'callable' | 'proposes' | 'status' | 'catalogId' | 'firstUsedAt' | 'createdAt'>;

/** A memory with the place it had: a project is known by what another computer can know of it. */
export interface WholeMemory extends Pick<AgentMemory, 'text' | 'kind' | 'state' | 'pinned' | 'stale' | 'staleReason' | 'evidence' | 'by' | 'removes' | 'repository' | 'createdAt' | 'updatedAt'> {
  number: number;
  replaces: number | null;
  project: KnownProject | null;
  ignored: string[];
}

export interface WholeSkill {
  /** Its approved words; null for one that only waited. */
  words: SkillWords | null;
  isApproved: boolean;
  waiting: WaitingSkill | null;
  source: string;
  past: SkillPast;
}

export interface WholeAgent {
  settings: WholeSettings;
  /** The shortcuts of its actions, in their order. */
  shortcuts: string[];
  revisions: AgentRevision[];
  skills: WholeSkill[];
  memory: WholeMemory[];
}

const KINDS: readonly AgentMemoryKind[] = ['fact', 'preference', 'lesson'];
const WRITERS: readonly AgentMemory['by'][] = ['user', 'session', 'learn'];
const MOST_MEMORIES = 5000;
const MOST_REVISIONS = 50;
const MOST_SKILLS = 50;
const NEVER = new Date(0).toISOString();

const textIn = (value: unknown, max: number): string => (typeof value === 'string' ? oneLine(value).slice(0, max) : '');
const dateOf = (value: unknown): string | null => (typeof value === 'string' && !Number.isNaN(Date.parse(value)) ? new Date(value).toISOString() : null);
const countOf = (value: unknown): number => (typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : 0);
const textsOf = (value: unknown, most: number, max: number): string[] => (isList(value) ? value.slice(0, most).map((one) => textIn(one, max)) : []).filter(Boolean);

/** The list in a file of the folder; none when the file is not there. */
function listIn(text: string | null, { file, most }: { file: string; most: number }): unknown[] {
  if (text === null) return [];
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    throw new Refusal(`${file} is not valid JSON.`);
  }
  if (!isList(read) || read.length > most) throw new Refusal(`${file} is not a list of ${most} at most.`);
  return read;
}

/** Never looser than a session with no agent: a folder is not the user, who can loosen them again. */
export function permissionsOf(value: unknown, notes: string[]): AgentProfile['permissions'] {
  const asked = setting('permissions', value ?? {});
  const kept = strictest(asked, {});
  const left = Object.keys(asked).filter((key) => !(key in kept));
  if (left.length) notes.push(`Permissions that are looser than a session's own are not taken from an import: ${left.join(', ')}. Give them again in Settings.`);
  return kept;
}

function settingsOf(manifest: Record<string, unknown>, notes: string[]): WholeSettings {
  const { permissions, toolGroups, callable, proposes, status, catalogId, firstUsedAt, createdAt } = manifest;
  return {
    permissions: permissionsOf(permissions, notes),
    toolGroups: toolGroups === null || toolGroups === undefined ? null : setting('toolGroups', toolGroups),
    ...{ callable: callable !== false, proposes: proposes !== false, status: status === 'archived' ? 'archived' : 'active' },
    ...{ catalogId: textIn(catalogId, 100) || null, firstUsedAt: dateOf(firstUsedAt), createdAt: dateOf(createdAt) ?? NEVER },
  };
}

function revisionOf(value: unknown, notes: string[], shipped: ReadonlySet<string>): AgentRevision {
  const { revision, instructions, at, by } = fieldsOf(value);
  if (typeof instructions !== 'string' || instructions.length > AGENT_INSTRUCTIONS_MAX) throw new Refusal('A version of the instructions in history.json cannot be read.');
  return { revision: countOf(revision), instructions: cleaned('history.json', instructions, notes, shipped), at: dateOf(at) ?? NEVER, by: textIn(by, 40) || 'import' };
}

/** The versions of the instructions that were the catalog's: everybody has them, and no secret of anybody is in them. */
export const catalogTextsIn = (history: string | null): string[] =>
  listIn(history, { file: 'history.json', most: MOST_REVISIONS })
    .map(fieldsOf)
    .flatMap(({ by, instructions }) => (by === 'catalog' && typeof instructions === 'string' ? [instructions] : []));

/** The oldest first, each number once. */
function revisionsOf(text: string | null, notes: string[], shipped: ReadonlySet<string>): AgentRevision[] {
  const read = listIn(text, { file: 'history.json', most: MOST_REVISIONS }).map((one) => revisionOf(one, notes, shipped));
  const byNumber = new Map(read.filter(({ revision }) => revision > 0).map((one) => [one.revision, one]));
  return [...byNumber.values()].sort((a, b) => a.revision - b.revision);
}

function projectIn(value: unknown): KnownProject | null {
  if (value === null || value === undefined) return null;
  const { name, repositories } = fieldsOf(value);
  return { name: textIn(name, 200), repositories: textsOf(repositories, 50, 4096) };
}

const citedIn = (value: unknown, notes: string[]): string[] => textsOf(value, AGENT_EVIDENCE_MAX, AGENT_EVIDENCE_TEXT_MAX).map((one) => cleaned('memory.json', one, notes));

/** Only what waits changes or removes another entry: one in use that named one would take it away with itself. */
function changeOf(state: AgentMemory['state'], { replaces, removes }: Record<string, unknown>): Pick<WholeMemory, 'replaces' | 'removes'> {
  const other = state === 'proposed' ? countOf(replaces) || null : null;
  return { replaces: other, removes: other !== null && removes === true };
}

function memoryOf(value: unknown, notes: string[]): WholeMemory | null {
  const entry = fieldsOf(value);
  const text = oneLine(cleaned('memory.json', typeof entry.text === 'string' ? entry.text : '', notes));
  if (!text || text.length > AGENT_MEMORY_TEXT_MAX) return null;
  const createdAt = dateOf(entry.createdAt) ?? NEVER;
  const state = entry.state === 'active' ? 'active' : 'proposed';
  return {
    ...{ number: countOf(entry.number), text, kind: KINDS.find((one) => one === entry.kind) ?? 'fact', state },
    ...{ project: projectIn(entry.project), repository: textIn(entry.repository, 4096) || null },
    ...{ pinned: entry.pinned === true, stale: entry.stale === true, staleReason: textIn(entry.staleReason, 1000), ignored: textsOf(entry.ignored, 100, 1000), evidence: citedIn(entry.evidence, notes) },
    ...{ by: WRITERS.find((one) => one === entry.by) ?? 'user', ...changeOf(state, entry) },
    ...{ createdAt, updatedAt: dateOf(entry.updatedAt) ?? createdAt },
  };
}

function memoriesOf(text: string | null, notes: string[]): WholeMemory[] {
  const listed = listIn(text, { file: 'memory.json', most: MOST_MEMORIES });
  const read = listed.flatMap((one) => memoryOf(one, notes) ?? []);
  if (read.length < listed.length) notes.push(`Memories that are empty or longer than ${AGENT_MEMORY_TEXT_MAX} characters are left out: ${listed.length - read.length}.`);
  return read;
}

function waitingOf(value: unknown, notes: string[]): WaitingSkill {
  const file = 'waiting-skills.json';
  const { at, quote, ...given } = fieldsOf(value);
  try {
    const { files, ...words } = readSkillWords(given, (body) => cleanedSkill(file, body, notes));
    const own = files && { files: files.map((one) => ({ path: one.path, text: cleanedSkill(file, one.text, notes) })) };
    return { ...words, ...own, sourceSessionId: null, at: dateOf(at) ?? NEVER, ...(typeof quote === 'string' && { quote: cleaned(file, quote, notes).slice(0, AGENT_MEMORY_TEXT_MAX) }) };
  } catch (err) {
    throw new Refusal(`${file}: ${messageOf(err)}`);
  }
}

/** Each skill with its state in agent.json: one whose folder came without a state is as a new one. */
function skillsOf(manifest: Record<string, unknown>, read: readonly SkillWords[], waiting: readonly WaitingSkill[]): WholeSkill[] {
  const states = new Map((isList(manifest.skills) ? manifest.skills.map(fieldsOf) : []).map((state) => [state.name, state]));
  const names = [...new Set([...read, ...waiting].map(({ name }) => name))];
  return names.map((name) => {
    const { on, approved, source, used, lastUsedAt } = states.get(name) ?? {};
    return {
      ...{ words: read.find((one) => one.name === name) ?? null, waiting: waiting.find((one) => one.name === name) ?? null },
      ...{ isApproved: approved === true, source: textIn(source, 1000), past: { on: on === true, used: countOf(used), lastUsedAt: dateOf(lastUsedAt) } },
    };
  });
}

const shortcutsOf = (actions: unknown): string[] => (isList(actions) ? actions.map((action) => textIn(fieldsOf(action).shortcut, 100)) : []);

/** `read` is its skills, as any import reads them (agent-package-parse.ts). */
export function parseWhole(manifest: Record<string, unknown>, folder: PackageFolder, read: { skills: readonly SkillWords[]; notes: string[]; shipped: ReadonlySet<string> }): WholeAgent {
  const { skills, notes, shipped } = read;
  const waiting = listIn(folder.waitingSkills, { file: 'waiting-skills.json', most: MOST_SKILLS }).map((one) => waitingOf(one, notes));
  return {
    settings: settingsOf(manifest, notes),
    shortcuts: shortcutsOf(manifest.actions),
    revisions: revisionsOf(folder.history, notes, shipped),
    skills: skillsOf(manifest, skills, waiting),
    memory: memoriesOf(folder.wholeMemory, notes),
  };
}
