// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// An agent as a folder that can be read and given to somebody else: agent.json, INSTRUCTIONS.md, one SKILL.md for each
// approved skill, and memory.md when the user asks for it. Never its account, permissions, tools, projects or ids, and
// every text goes through the mask (agent-package-mask.ts). Pure.

import { createHash } from 'node:crypto';
import type { AgentAction, AgentMemory, AgentSkill } from '../../../shared/src/agent-knowledge';
import { slugOf, type AgentProfile } from '../../../shared/src/agent-profile';
import type { AgentExportPreview, AgentPackageFile } from '../../common/ipc/agents-package-api';
import { maskForPackage, type KnownFolder } from './agent-package-mask';

export const PACKAGE_FORMAT = 'axiboard-agent';
export const PACKAGE_VERSION = 1;

export interface PackageInput {
  profile: AgentProfile;
  actions: readonly AgentAction[];
  skills: readonly AgentSkill[];
  memory: readonly AgentMemory[];
  includeMemory: boolean;
  folders: readonly KnownFolder[];
}

type Mask = (file: string, text: string) => string;

/** The mask, keeping count of what it takes out of each file. */
function masking(folders: readonly KnownFolder[]): { mask: Mask; removed: () => AgentExportPreview['removed'] } {
  const found = new Map<string, AgentExportPreview['removed'][number]>();
  return {
    mask: (file, text) => {
      const masked = maskForPackage(text, folders);
      for (const { what, count } of masked.removed) {
        const key = `${file}\n${what}`;
        found.set(key, { file, what, count: (found.get(key)?.count ?? 0) + count });
      }
      return masked.text;
    },
    removed: () => [...found.values()],
  };
}

function manifest({ profile, actions }: PackageInput, mask: Mask): AgentPackageFile {
  const path = 'agent.json';
  const of = (text: string): string => mask(path, text);
  const { name, role, cli, model, effort, icon, color } = profile;
  const content = {
    format: PACKAGE_FORMAT,
    version: PACKAGE_VERSION,
    ...{ name: of(name), role: of(role), cli, model: of(model), effort, icon, color },
    actions: actions.map((action) => ({ name: of(action.name), prompt: of(action.prompt), opens: action.opens })),
  };
  return { path, text: `${JSON.stringify(content, null, 2)}\n` };
}

function skillFile({ name, description, body }: AgentSkill, mask: Mask): AgentPackageFile {
  const path = `skills/${name}/SKILL.md`;
  return { path, text: `---\nname: ${JSON.stringify(name)}\ndescription: ${JSON.stringify(mask(path, description))}\n---\n\n${mask(path, body)}\n` };
}

/** A skill is exported when its text is the one the user approved: one that only waits is not. */
const isApproved = ({ approvedHash, body }: AgentSkill): boolean => !!approvedHash && !!body;

/** The entries that hold everywhere: those of a project say things about it. */
const shared = (memory: readonly AgentMemory[]): AgentMemory[] => memory.filter((entry) => entry.state === 'active' && !entry.stale && entry.projectId === null && entry.repository === null);

function memoryFile(memory: readonly AgentMemory[], mask: Mask): AgentPackageFile[] {
  const entries = shared(memory);
  if (!entries.length) return [];
  const path = 'memory.md';
  const lines = entries.map((entry) => `- [${entry.kind}] ${mask(path, entry.text)}`);
  return [{ path, text: `# Memory\n\n${lines.join('\n')}\n` }];
}

function leftOut({ skills, memory, includeMemory }: PackageInput): string[] {
  const unapproved = skills.filter((skill) => !isApproved(skill)).length;
  const active = memory.filter((entry) => entry.state === 'active').length;
  const exported = includeMemory ? shared(memory).length : 0;
  const why = includeMemory ? ' (those of a project or out of date)' : '';
  return [
    'The account, the permissions, the Axiboard tools it may use and the shortcuts of its actions.',
    'Its projects, sessions, scheduled tasks and the history of its instructions.',
    ...(unapproved ? [`Skills that wait for your approval: ${unapproved}.`] : []),
    ...(active > exported ? [`Memories: ${active - exported}${why}.`] : []),
  ];
}

/** The files of an agent's folder, what was taken out of them and what is not in them. */
export function buildPackage(input: PackageInput): AgentExportPreview {
  const { mask, removed } = masking(input.folders);
  const files = [manifest(input, mask), { path: 'INSTRUCTIONS.md', text: `${mask('INSTRUCTIONS.md', input.profile.instructions)}\n` }, ...input.skills.filter(isApproved).map((skill) => skillFile(skill, mask)), ...(input.includeMemory ? memoryFile(input.memory, mask) : [])];
  const hash = createHash('sha256').update(JSON.stringify(files)).digest('hex');
  return { hash, files, removed: removed(), leftOut: leftOut(input) };
}

/** The name of the folder an export makes, from the name as it is written in the package. */
export function folderName(preview: AgentExportPreview): string {
  const { name } = JSON.parse(preview.files[0]?.text ?? '{}') as { name?: string };
  return `${slugOf(name ?? '')}-agent`;
}
