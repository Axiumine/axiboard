// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stops an agent or a squad from being written in a repository, where others read it. A secret, a folder of this
// computer and an address of the tailnet stop the write, as a mask would leave a file that is not what the agent says. An
// email address and an id are only told: `git@host` is one of them. The rules are those of an export
// (agent-package-mask.ts), here to find and not to take out. Pure.

import type { SquadFields } from '../../../../shared/src/agent-squads';
import type { RepositoryFinding } from '../../../common/ipc/agents-repository-api';
import { maskPlaces, maskSkillText, type KnownFolder } from '../agent-package-mask';
import { maskSecrets } from '../ask-prompt';
import { hasConflict } from './disk';
import type { TeamAgent } from './layout';

/** What is told and stops nothing. */
const TOLD: ReadonlySet<string> = new Set(['email address', 'id']);

interface Piece {
  file: string;
  text: string;
  /** A text of a skill, which can be a program: there a secret is only what has the shape of one. */
  isOfSkill?: boolean;
}

export interface Checked {
  stops: RepositoryFinding[];
  warnings: RepositoryFinding[];
}

const isText = (value: unknown): value is string => typeof value === 'string';

/** Every text of an agent, by the file it goes in. */
export function agentPieces({ settings, instructions, skills }: TeamAgent, folder: string): Piece[] {
  const { name, role, model, effort } = settings;
  return [
    ...[name, role, model, effort].filter(isText).map((text) => ({ file: `${folder}/agent.json`, text })),
    { file: `${folder}/INSTRUCTIONS.md`, text: instructions },
    ...skills.flatMap((skill) => {
      const at = `${folder}/skills/${skill.name}`;
      const own = [skill.description, skill.body].map((text) => ({ file: `${at}/SKILL.md`, text, isOfSkill: true }));
      // The name of a file is read by others too.
      return [...own, ...skill.files.flatMap(({ path, text }) => [path, text].map((one) => ({ file: `${at}/${path}`, text: one, isOfSkill: true })))];
    }),
  ];
}

export const squadPieces = ({ name, purpose, how, members }: SquadFields, file: string): Piece[] => [name, purpose, how, ...members.map(({ part }) => part)].map((text) => ({ file, text }));

function findingsOf({ file, text, isOfSkill = false }: Piece, folders: readonly KnownFolder[]): RepositoryFinding[] {
  const secrets = isOfSkill ? maskSkillText(text).removed : [{ count: maskSecrets(text).masked }];
  const found = [...secrets.map(({ count }) => ({ what: 'secret or private key', count })), { what: 'marks of a conflict of git', count: Number(hasConflict(text)) }, ...maskPlaces(text, folders).removed];
  return found.filter(({ count }) => count > 0).map(({ what, count }) => ({ file, what, count }));
}

/** Each thing once for a file, with how many times it is there. */
function together(findings: readonly RepositoryFinding[]): RepositoryFinding[] {
  const all = new Map<string, RepositoryFinding>();
  for (const one of findings) {
    const key = `${one.file}\n${one.what}`;
    all.set(key, { ...one, count: one.count + (all.get(key)?.count ?? 0) });
  }
  return [...all.values()];
}

/** `shipped`: the texts that the app brings to everybody, which hold nothing of this user's. */
export function checkPieces(pieces: readonly Piece[], folders: readonly KnownFolder[], shipped: ReadonlySet<string>): Checked {
  const found = together(pieces.filter(({ text }) => !shipped.has(text)).flatMap((piece) => findingsOf(piece, folders)));
  return { stops: found.filter(({ what }) => !TOLD.has(what)), warnings: found.filter(({ what }) => TOLD.has(what)) };
}
