// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "N references no longer valid" (Activity of a project): the paths and npm scripts that its CLAUDE.md and AGENTS.md
// files, and the memories and skills of its agents, cite and that are gone. No model, and only what is certain
// (references.ts). Memories cite symbols too: those are the ones already marked stale.

import path from 'node:path';
import type Database from 'better-sqlite3';
import { diskFs, goneOf, goneText, referencesIn, referencesOfSkill, scriptNames, type CitingSkill, type Reference, type RefFs } from './references';

const FILES = ['CLAUDE.md', 'AGENTS.md', path.join('.claude', 'CLAUDE.md')];
const MOST = 200;

export interface ReportDeps {
  db: Database.Database;
  foldersOf(projectId: string): readonly string[];
  repositoryKeys(projectId: string): string[];
  fs?: RefFs;
}

export interface InvalidReference {
  /** The file, or the agent with its memory or skill. */
  where: string;
  /** The agent to open, for a memory or a skill. */
  profileId: string | null;
  tab: 'memory' | 'skills' | null;
  /** "file not found: src/a.ts". */
  text: string;
}

interface Cited {
  where: string;
  profileId: string | null;
  tab: InvalidReference['tab'];
  cites: Reference[];
  from?: string;
}

function instructionFiles(folders: readonly string[], fs: RefFs): Cited[] {
  const seen = new Set<string>();
  return folders.flatMap((folder) =>
    FILES.flatMap((name) => {
      const body = fs.read(path.join(folder, name));
      // One file linked under both names is told once.
      if (body === null || seen.has(`${folder}\0${body}`)) return [];
      seen.add(`${folder}\0${body}`);
      return [{ where: `${path.basename(folder)}/${name}`, profileId: null, tab: null, cites: referencesIn(body), from: path.dirname(path.join(folder, name)) }];
    }),
  );
}

function skillsOfProject(db: Database.Database, projectId: string): Cited[] {
  return db
    .prepare<[string], Omit<CitingSkill, 'files'> & { profileId: string; agent: string; name: string; files: string }>(
      `SELECT k.profileId, p.name AS agent, k.name, k.body, k.source, k.files FROM agent_profile_skills k JOIN agent_profiles p ON p.id = k.profileId
       WHERE k."on" = 1 AND k.body <> '' AND k.profileId IN (SELECT profileId FROM agent_profile_sessions WHERE projectId = ?) ORDER BY p.name, k.name`,
    )
    .all(projectId)
    .map(({ profileId, agent, name, files, ...skill }) => ({
      where: `${agent}, skill ${name}`,
      profileId,
      tab: 'skills',
      cites: referencesOfSkill({ ...skill, files: JSON.parse(files) as CitingSkill['files'] }),
    }));
}

/** The entries that are marked stale, of this project and of its repositories. */
function staleMemories(deps: ReportDeps, projectId: string): InvalidReference[] {
  return deps.db
    .prepare<[string, string], { profileId: string; agent: string; staleReason: string }>(
      `SELECT m.profileId, p.name AS agent, m.staleReason FROM agent_profile_memory m JOIN agent_profiles p ON p.id = m.profileId
       WHERE m.state = 'active' AND m.stale = 1 AND (m.projectId = ? OR m.repository IN (SELECT value FROM json_each(?))) ORDER BY p.name, m.updatedAt DESC`,
    )
    .all(projectId, JSON.stringify(deps.repositoryKeys(projectId)))
    .map(({ profileId, agent, staleReason }) => ({ where: `${agent}, memory`, profileId, tab: 'memory', text: staleReason }));
}

export function invalidReferences(deps: ReportDeps, projectId: string): InvalidReference[] {
  const fs = deps.fs ?? diskFs;
  const folders = deps.foldersOf(projectId);
  let names: Set<string> | null | undefined;
  const scripts = (): Set<string> | null => {
    if (names === undefined) names = scriptNames(folders, fs);
    return names;
  };
  const inTexts = [...instructionFiles(folders, fs), ...skillsOfProject(deps.db, projectId)].flatMap(({ where, profileId, tab, cites, from }) => {
    const place = { folders, ...(from !== undefined && { from }) };
    return goneOf(cites, { evidence: new Set(), place, scripts }, fs).map((one) => ({ where, profileId, tab, text: goneText(one) }));
  });
  return [...inTexts, ...staleMemories(deps, projectId)].slice(0, MOST);
}
