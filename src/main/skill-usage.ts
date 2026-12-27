// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How often each skill and command of the user's own was used, for the
// Commands window. Only Claude Code keeps a count: `skillUsage` in its
// .claude.json, by name or plugin:name. It is a format of its own, so it is
// read with care, only when Commands opens, and never written: what cannot be
// read is "not tracked", never "not used". Codex and OpenCode keep no count
// (Activity's index has only the skills an agent called, in the projects it
// reads: a part, which would read as the whole).

import fs from 'fs';
import os from 'os';
import { claudeConfigFile } from './claude-local-commands';
import type { SessionContext, CatalogEntry } from './command-catalog';
import type { SkillUse, SkillUsageMap } from '../common/ipc/commands-api';
import { fieldOf, isRecord } from '../common/unknown-values';

interface Deps {
  getSetting: (key: 'global') => { skillUsage?: boolean } | null | undefined;
  ownEntries: (context: SessionContext) => CatalogEntry[];
  env?: NodeJS.ProcessEnv;
  home?: string;
}

type Counts = Record<string, unknown>;

const isCount = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 0;

/** The counts of a .claude.json, or null when it has none that can be read. */
export function readSkillCounts(file: string): Counts | null {
  let counts: unknown;
  try {
    counts = fieldOf(JSON.parse(fs.readFileSync(file, 'utf8')), 'skillUsage');
  } catch {
    return null;
  }
  if (!isRecord(counts)) return null;
  const all = Object.values(counts);
  // Entries, and not one of them as expected: the format changed, so no name can be called unused.
  return all.length && !all.some((one) => isCount(fieldOf(one, 'usageCount'))) ? null : counts;
}

/** The use of one skill, under any of its names; undefined when what is written of it cannot be read. */
export function useOf(counts: Counts, names: string[]): SkillUse | undefined {
  const use: SkillUse = { count: 0 };
  for (const name of names) {
    if (!Object.hasOwn(counts, name)) continue;
    const count = fieldOf(counts[name], 'usageCount');
    const at = fieldOf(counts[name], 'lastUsedAt');
    if (!isCount(count)) return undefined;
    use.count += count;
    if (typeof at === 'number' && at > (use.lastUsedAt ?? 0)) use.lastUsedAt = at;
  }
  return use;
}

/** The names Claude Code may count an entry under: a skill synced from claude.ai has two. */
function namesOf({ name = '', origin }: CatalogEntry): string[] {
  return origin === 'claude.ai' && !name.includes(':') ? [name, `anthropic-skills:${name}`] : [name];
}

/** The environment of the session's account, as the scan of its commands has it. */
function envOf(configDir: string | null | undefined, env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  return configDir === undefined ? env : { ...env, CLAUDE_CONFIG_DIR: configDir ?? undefined };
}

/** By entry id, the file and the use of each skill and command of the session; null when turned off (Settings › Features), with nothing read. */
export function skillUsageOf(context: SessionContext, { getSetting, ownEntries, env = process.env, home = os.homedir() }: Deps): SkillUsageMap | null {
  if (getSetting('global')?.skillUsage === false) return null;
  const entries = ownEntries(context);
  const claude = (context.runtime || 'claude') === 'claude';
  const counts = claude && entries.length ? readSkillCounts(claudeConfigFile(envOf(context.configDir, env), home)) : null;
  return Object.fromEntries(
    entries.map((entry) => {
      const used = counts ? useOf(counts, namesOf(entry)) : undefined;
      const file = typeof entry.file === 'string' ? entry.file : undefined;
      return [String(entry.id), { ...(file ? { file } : {}), ...(used ? { used } : {}) }];
    }),
  );
}
