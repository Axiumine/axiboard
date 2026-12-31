// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is counted of a skill, with no model: how often the sessions of its agent used it (the activity index, and the
// reads through the agent_skills tool), and the steps of its text that are no longer valid: files and npm scripts that
// are gone from the projects the agent worked in, and commands that have been failing for some days.

import type Database from 'better-sqlite3';
import type { AgentSkill } from '../../../shared/src/agent-knowledge';
import { gistOf } from '../activity/targets';
import { codeOfText, diskFs, goneOf, goneText, referencesOfSkill, scriptNames, type CitingSkill, type RefFs } from './references';

/** A command failing this often since it last worked, the first time this long ago, is told. */
const FAILURES = 3;
const FAILING_MS = 2 * 24 * 60 * 60 * 1000;
const RUNNERS = new Set(['npm', 'pnpm', 'yarn', 'npx', 'node', 'make', 'cargo', 'go', 'pytest', 'python', 'python3', 'dotnet', 'gradle']);

/** A line of code that is a command: a program that is known with what it is given, or a script of the folder. */
function isCommand(line: string): boolean {
  const [program = '', ...given] = line.split(' ');
  return program.startsWith('./') || (given.length > 0 && RUNNERS.has(program));
}

export interface SkillFactsDeps {
  db: Database.Database;
  foldersOf(projectId: string): readonly string[];
  nowMs(): number;
  fs?: RefFs;
}

interface Use {
  used: number;
  lastUsedAt: string | null;
}

/** The queries of the activity index, whose tables are not there until it is on. */
function reading<T>(read: () => T, otherwise: T): T {
  try {
    return read();
  } catch (err) {
    if (err instanceof Error && err.message.includes('no such table')) return otherwise;
    throw err;
  }
}

const NO_USE: Use = { used: 0, lastUsedAt: null };

function usesOf({ db }: Pick<SkillFactsDeps, 'db'>, profile: { id: string; slug: string }, name: string): Use {
  const call = `${profile.slug}:${name}`;
  // The name is a whole folder of the path, with either separator: "test" is not counted for "smoke-test".
  const file = `*agent-skills*${profile.id}*[/\\]skills[/\\]${name}[/\\]SKILL.md*`;
  return reading(
    () => ({
      ...NO_USE,
      ...db
        .prepare<[string, string, string], Use>(
          `SELECT COUNT(*) AS used, MAX(a.at) AS lastUsedAt FROM activity_actions a JOIN agent_profile_sessions s ON s.sessionId = a.sessionId
           WHERE s.profileId = ? AND ((a.tool = 'Skill' AND a.target = ?) OR a.target GLOB ?)`,
        )
        .get(profile.id, call, file),
    }),
    NO_USE,
  );
}

const latest = (a: string | null, b: string | null): string | null => ((a ?? '') > (b ?? '') ? a : b);

/** Whether the last runs of a command by the agent's sessions all failed, for some days now. */
function isFailing(deps: SkillFactsDeps, profileId: string, command: string): boolean {
  const runs = reading(
    () =>
      deps.db
        .prepare<[string, string], { state: string; at: string }>(
          `SELECT a.state, a.at FROM activity_actions a JOIN agent_profile_sessions s ON s.sessionId = a.sessionId
           WHERE s.profileId = ? AND a.tool IN ('Bash', 'PowerShell') AND a.gist = ? AND a.state IN ('ok', 'error') ORDER BY a.at DESC LIMIT 20`,
        )
        .all(profileId, gistOf(command)),
    [],
  );
  const worked = runs.findIndex((run) => run.state === 'ok');
  const failed = worked === -1 ? runs : runs.slice(0, worked);
  const first = failed.at(-1);
  return failed.length >= FAILURES && !!first && deps.nowMs() - Date.parse(first.at) >= FAILING_MS;
}

function foldersOfAgent(deps: SkillFactsDeps, profileId: string): string[] {
  const projects = deps.db.prepare<[string], { projectId: string }>('SELECT DISTINCT projectId FROM agent_profile_sessions WHERE profileId = ? AND projectId IS NOT NULL').all(profileId);
  return [...new Set(projects.flatMap(({ projectId }) => deps.foldersOf(projectId)))];
}

/** The steps of the skill that are no longer valid; none when the agent has not worked in a project. */
export function invalidSteps(deps: SkillFactsDeps, profileId: string, skill: CitingSkill): string[] {
  const folders = foldersOfAgent(deps, profileId);
  const fs = deps.fs ?? diskFs;
  const gone = goneOf(referencesOfSkill(skill), { evidence: new Set(), place: { folders }, scripts: () => scriptNames(folders, fs) }, fs).map(goneText);
  const failing = [...new Set(codeOfText(skill.body).filter(isCommand))].filter((command) => isFailing(deps, profileId, command));
  return [...gone, ...failing.map((command) => `command keeps failing: ${command}`)];
}

/** The skills of an agent with what is counted of them. */
export function skillsWithFacts(deps: SkillFactsDeps, profile: { id: string; slug: string }, skills: readonly AgentSkill[]): AgentSkill[] {
  return skills.map((skill) => {
    const use = usesOf(deps, profile, skill.name);
    return { ...skill, used: skill.used + use.used, lastUsedAt: latest(skill.lastUsedAt, use.lastUsedAt), invalid: invalidSteps(deps, profile.id, skill) };
  });
}
