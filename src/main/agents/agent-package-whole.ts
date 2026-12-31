// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent as a folder with all it is and all it learnt, to bring it back somewhere else: beside what a copy to share
// has (agent-package.ts), its settings, every memory with its place, the versions of its instructions, and the state of
// its skills. It is the user's own copy: only secrets are taken out of it. Pure.

import type { AgentMemory } from '../../../shared/src/agent-knowledge';
import type { AgentRevision } from '../../../shared/src/agent-profile';
import type { AgentExportPreview, AgentPackageFile } from '../../common/ipc/agents-package-api';
import { finished, instructionsFile, masking, noticeFile, skillFiles, PACKAGE_FORMAT, type Mask, type PackageInput } from './agent-package';
import { maskSecretsOnly, maskSkillText } from './agent-package-mask';
import { isApproved, type StoredSkill } from './agent-skills';

export const WHOLE_VERSION = 2;
const WAITING_SKILLS = 'waiting-skills.json';

/** A project as another computer can know it: by its name, or by a repository it has. */
export interface KnownProject {
  name: string;
  repositories: readonly string[];
}

export interface WholeInput extends Omit<PackageInput, 'includeMemory' | 'folders'> {
  revisions: readonly AgentRevision[];
  /** The project of a memory; null when it is gone. */
  projectOf: (projectId: string) => KnownProject | null;
  /** The references of a memory the user said to pass over. */
  ignoredOf: (memoryId: string) => readonly string[];
}

const json = (value: unknown): string => `${JSON.stringify(value, null, 2)}\n`;

function manifest({ profile, actions, skills, textsFrom }: WholeInput, mask: Mask): AgentPackageFile {
  const path = 'agent.json';
  const of = (text: string): string => mask(path, text);
  const { name, role, cli, model, effort, icon, color, permissions, toolGroups, callable, proposes, status, approved, catalogId, firstUsedAt, createdAt, revision } = profile;
  const content = {
    format: PACKAGE_FORMAT,
    version: WHOLE_VERSION,
    ...{ name: of(name), role: of(role), cli, model: of(model), effort, icon, color },
    ...{ permissions, toolGroups, callable, proposes, status, approved, catalogId, textsFrom, firstUsedAt, createdAt, revision },
    actions: actions.map((action) => ({ name: of(action.name), prompt: of(action.prompt), opens: action.opens, shortcut: action.shortcut })),
    skills: skills.map((skill) => ({ name: skill.name, on: skill.on, approved: isApproved(skill), source: of(skill.source), used: skill.used, lastUsedAt: skill.lastUsedAt })),
  };
  return { path, text: json(content) };
}

/** The changes of the skills, and the new ones, that wait for the user. */
function waitingFile(skills: readonly StoredSkill[], mask: Mask): AgentPackageFile[] {
  const path = WAITING_SKILLS;
  const waiting = skills.flatMap(({ name, proposal }) => {
    if (!proposal) return [];
    const { description, body, files, at, quote } = proposal;
    return [{ name, description: mask(path, description), body: mask(path, body), ...(files && { files: files.map((file) => ({ path: file.path, text: mask(path, file.text) })) }), at, ...(quote !== undefined && { quote: mask(path, quote) }) }];
  });
  return waiting.length ? [{ path, text: json(waiting) }] : [];
}

function historyFile(revisions: readonly AgentRevision[], mask: Mask): AgentPackageFile {
  const path = 'history.json';
  return { path, text: json(revisions.map(({ revision, instructions, at, by }) => ({ revision, instructions: mask(path, instructions), at, by }))) };
}

/** Every entry, those that wait and those out of date too. An entry is named by its number, for what waits to change it. */
function memoryEntries({ memory, projectOf, ignoredOf }: WholeInput, mask: Mask): Record<string, unknown>[] {
  const path = 'memory.json';
  const numberOf = new Map(memory.map(({ id }, index) => [id, index + 1]));
  const evidenceOf = (entry: AgentMemory): string[] => entry.evidence.map((one) => mask(path, one));
  return memory.map((entry) => ({
    ...{ number: numberOf.get(entry.id), text: mask(path, entry.text), kind: entry.kind, state: entry.state },
    ...{ project: entry.projectId === null ? null : (projectOf(entry.projectId) ?? { name: '', repositories: [] }), repository: entry.repository },
    ...{ pinned: entry.pinned, stale: entry.stale, staleReason: entry.staleReason, ignored: ignoredOf(entry.id), evidence: evidenceOf(entry) },
    ...{ by: entry.by, replaces: entry.replaces === null ? null : numberOf.get(entry.replaces), removes: entry.removes },
    ...{ createdAt: entry.createdAt, updatedAt: entry.updatedAt },
  }));
}

function placeOf({ projectId, repository }: AgentMemory, projectOf: WholeInput['projectOf']): string {
  if (projectId !== null) return `Project ${projectOf(projectId)?.name ?? 'that is gone'}`;
  return repository === null ? 'Everywhere' : `Repository ${repository}`;
}

/** The same entries to read, under where each holds. */
function readableMemory({ memory, projectOf }: WholeInput, mask: Mask): string {
  const places = new Map<string, string[]>();
  for (const entry of memory) {
    const place = placeOf(entry, projectOf);
    const state = [entry.state === 'proposed' && 'waits for a yes', entry.stale && 'out of date'].filter(Boolean).join(', ');
    const said = state && ` (${state})`;
    places.set(place, [...(places.get(place) ?? []), `- [${entry.kind}] ${mask('memory.md', entry.text)}${said}`]);
  }
  const sections = [...places].map(([place, lines]) => `## ${place}\n\n${lines.join('\n')}\n`);
  return `# Memory\n\n${sections.join('\n')}`;
}

const memoryFiles = (input: WholeInput, mask: Mask): AgentPackageFile[] =>
  input.memory.length
    ? [
        { path: 'memory.json', text: json(memoryEntries(input, mask)) },
        { path: 'memory.md', text: readableMemory(input, mask) },
      ]
    : [];

const LEFT_OUT = ['Its account and login: it runs with those of the computer it comes to.', 'Its sessions, scheduled tasks and trials, a change of its instructions that waits, and the projects it is the default of.'];

const isOfSkill = (file: string): boolean => file === WAITING_SKILLS || file.startsWith('skills/');

export function buildWholePackage(input: WholeInput): AgentExportPreview {
  const { mask, removed } = masking((text, file) => (isOfSkill(file) ? maskSkillText(text) : maskSecretsOnly(text)), input.shipped);
  const files = [...[manifest(input, mask), instructionsFile(input.profile, mask), historyFile(input.revisions, mask)], ...input.skills.filter(({ body }) => body).flatMap((skill) => skillFiles(skill, mask)), ...[...waitingFile(input.skills, mask), ...memoryFiles(input, mask), ...noticeFile(input.notice)]];
  return finished(files, removed(), LEFT_OUT);
}
