// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's own OpenCode commands for the command catalog, read from disk
// the way OpenCode 2 finds them (opencode.ai/docs/commands.md, skills.md,
// mcp-servers.md):
//
//   commands  .md files under <config>/commands/ and the project's
//             .opencode/commands/ (and the old command/ folders), a nested
//             path being a name with `/`; the `commands` key of
//             opencode.json(c). The nearer source replaces the farther one.
//   skills    typed as @id: ~/.claude/skills, .claude/skills, ~/.agents/skills,
//             .agents/skills, <config>/skills, .opencode/skills, the later
//             in that list winning; a <source>/<id>.md file or any
//             <source>/…/<id>/SKILL.md (six levels at most)
//   MCP       mcp.servers of opencode.json(c): /mcps lists them
//
// <config> is $XDG_CONFIG_HOME/opencode, or ~/.config/opencode. Only files are
// read: no process is started.

import fs from 'fs';
import os from 'os';
import path from 'path';
import * as jsonc from 'jsonc-parser';
import { readFrontmatter, projectDirs, readHead, listDir, describe } from './claude-local-commands';
import type { FsImpl, LocalEntry } from './claude-local-commands';
import { slug } from './harnesses/commands/markdown';
import { safeName } from '../../shared/src/command-catalog-model';
import { fieldsOf, isRecord, isList } from '../common/unknown-values';

type Config = Record<string, unknown>;
type Origin = (name: string) => string;
interface CommandInfo {
  name: string;
  description: string;
  source: string;
  origin: string;
  agent?: string | undefined;
  file?: string;
}
interface SkillInfo {
  id: string;
  description: string;
  source: string;
  origin: string;
  file: string;
}

const MAX_ENTRIES = 400;
const MAX_SKILL_DEPTH = 6;
const MAX_COMMAND_DEPTH = 4;

/** A field of a config, as text. */
const asText = (value: unknown): string => String(value);
/** The entries of a map of the config, by name or, written as a list, by place. */
const entriesOf = (map: unknown): [string, unknown][] => Object.entries(isList(map) ? map : fieldsOf(map));

function readJsonc(file: string, fsImpl: FsImpl): Config | null {
  try {
    const value: unknown = jsonc.parse(fsImpl.readFileSync(file, 'utf8'), [], { allowTrailingComma: true });
    return isRecord(value) ? value : null;
  } catch {
    return null;
  }
}

/** The config files of a folder, in the order they load: opencode.json, opencode.jsonc. */
function configFiles(dir: string): string[] {
  return [path.join(dir, 'opencode.json'), path.join(dir, 'opencode.jsonc')];
}

function commandFiles(dir: string, { source, origin, fsImpl }: { source: string; origin: Origin; fsImpl: FsImpl }): CommandInfo[] {
  const out: CommandInfo[] = [];
  const walk = (at: string, parts: string[]): void => {
    if (parts.length > MAX_COMMAND_DEPTH) return;
    for (const d of listDir(at, fsImpl)) {
      if (d.name.startsWith('.') || d.name === 'node_modules') continue;
      const full = path.join(at, d.name);
      if (d.isDirectory()) {
        walk(full, [...parts, d.name]);
        continue;
      }
      if (!/\.md$/i.test(d.name)) continue;
      const name = safeName([...parts, d.name.replace(/\.md$/i, '')].join('/'));
      if (!name) continue;
      const text = readHead(full, fsImpl);
      if (text === null) continue;
      const { data, body } = readFrontmatter(text, { lenient: true });
      out.push({ name, description: describe(data, body), source, origin: origin([...parts, d.name].join('/')), agent: typeof data.agent === 'string' ? data.agent : undefined, file: full });
    }
  };
  walk(dir, []);
  return out;
}

/** What a command of a configuration says it does: its description, else the first line of its template. */
function summaryOf({ description, template }: Record<string, unknown>): string {
  if (typeof description === 'string' && description.trim()) return description;
  return typeof template === 'string' ? template.split(/\r?\n/).find((l) => l.trim()) || '' : '';
}

function jsonCommands(config: Config | null, { source, origin }: { source: string; origin: string }): CommandInfo[] {
  const out: CommandInfo[] = [];
  for (const [key, value] of entriesOf(config && (config.commands || config.command))) {
    const name = safeName(key);
    if (!name || !value || typeof value !== 'object') continue;
    out.push({ name, description: describe({ description: summaryOf(fieldsOf(value)) }, ''), source, origin });
  }
  return out;
}

/** The skills of one source folder: <id>.md at its root, or …/<id>/SKILL.md below it. */
function skillsIn(root: string, { source, origin, fsImpl }: { source: string; origin: Origin; fsImpl: FsImpl }): SkillInfo[] {
  const out: SkillInfo[] = [];
  for (const d of listDir(root, fsImpl)) {
    if (d.name.startsWith('.') || d.name === 'node_modules') continue;
    if (d.isFile() && /\.md$/i.test(d.name)) {
      const id = safeName(d.name.replace(/\.md$/i, ''));
      const file = path.join(root, d.name);
      const text = id && readHead(file, fsImpl);
      if (text) out.push(skillEntry(id, text, { source, origin: origin(d.name), file }));
    }
  }
  const walk = (at: string, depth: number): void => {
    if (depth > MAX_SKILL_DEPTH) return;
    for (const d of listDir(at, fsImpl)) {
      if (!d.isDirectory() || d.name.startsWith('.') || d.name === 'node_modules') continue;
      const dir = path.join(at, d.name);
      const file = path.join(dir, 'SKILL.md');
      const text = readHead(file, fsImpl);
      if (text !== null) {
        // A folder with SKILL.md is one skill: nothing below it is searched.
        const id = safeName(d.name);
        if (id) out.push(skillEntry(id, text, { source, origin: origin(path.relative(root, dir)), file }));
        continue;
      }
      walk(dir, depth + 1);
    }
  };
  walk(root, 1);
  return out;
}

function skillEntry(id: string, text: string, { source, origin, file }: { source: string; origin: string; file: string }): SkillInfo {
  const { data, body } = readFrontmatter(text, { lenient: true });
  return { id, description: describe(data, body), source, origin, file };
}

/** Where one scan reads: the user's folder of OpenCode's configuration, and the project's folders. */
interface ScanPlace {
  configDir: string;
  home: string;
  /** From the project's root to the session's folder: the nearer replaces the farther. */
  dirs: string[];
  rel: (p: string) => string;
  fsImpl: FsImpl;
}

/** Commands, lower to higher precedence, with the project's configurations read on the way. */
function ownCommands({ configDir, dirs, rel, fsImpl }: ScanPlace, globalConfig: Config[]): { commands: Map<string, CommandInfo>; projectConfigs: Config[] } {
  const commands = new Map<string, CommandInfo>();
  const addCommands = (list: CommandInfo[]): void => {
    for (const c of list) commands.set(c.name, c);
  };
  for (const config of globalConfig) addCommands(jsonCommands(config, { source: 'user', origin: '~/.config/opencode/opencode.json' }));
  for (const folder of ['command', 'commands']) {
    addCommands(commandFiles(path.join(configDir, folder), { source: 'user', origin: (f) => `~/.config/opencode/${folder}/${f}`, fsImpl }));
  }
  const projectConfigs: Config[] = [];
  for (const dir of dirs) {
    for (const file of [...configFiles(dir), ...configFiles(path.join(dir, '.opencode'))]) {
      const config = readJsonc(file, fsImpl);
      if (config) projectConfigs.push(config);
      if (config) addCommands(jsonCommands(config, { source: 'project', origin: rel(file) }));
    }
    for (const folder of ['command', 'commands']) {
      const at = path.join(dir, '.opencode', folder);
      addCommands(commandFiles(at, { source: 'project', origin: (f) => rel(path.join(at, f)), fsImpl }));
    }
  }
  return { commands, projectConfigs };
}

/** Skills, lower to higher precedence (skills.md, "Precedence"). */
function ownSkills({ configDir, home, dirs, rel, fsImpl }: ScanPlace): Map<string, SkillInfo> {
  const skills = new Map<string, SkillInfo>();
  const addSkills = (root: string, source: string, origin: Origin): void => {
    for (const s of skillsIn(root, { source, origin, fsImpl })) skills.set(s.id, s);
  };
  addSkills(path.join(home, '.claude', 'skills'), 'user', (p) => `~/.claude/skills/${p}`);
  for (const dir of dirs) addSkills(path.join(dir, '.claude', 'skills'), 'project', (p) => rel(path.join(dir, '.claude', 'skills', p)));
  addSkills(path.join(home, '.agents', 'skills'), 'user', (p) => `~/.agents/skills/${p}`);
  for (const dir of dirs) addSkills(path.join(dir, '.agents', 'skills'), 'project', (p) => rel(path.join(dir, '.agents', 'skills', p)));
  addSkills(path.join(configDir, 'skills'), 'user', (p) => `~/.config/opencode/skills/${p}`);
  for (const dir of dirs) addSkills(path.join(dir, '.opencode', 'skills'), 'project', (p) => rel(path.join(dir, '.opencode', 'skills', p)));
  return skills;
}

function commandEntry(c: CommandInfo): LocalEntry {
  return {
    id: `opencode:custom:${slug(c.name)}`,
    cli: 'opencode',
    kind: 'custom',
    command: `/${c.name}`,
    name: c.name,
    inputArgs: '[args]',
    description: c.description,
    ...(c.agent ? { outputBehavior: `Runs with the ${c.agent} agent.` } : {}),
    source: c.source,
    origin: c.origin,
    ...(c.file ? { file: c.file } : {}),
  };
}

const skillListed = (s: SkillInfo): LocalEntry => ({ id: `opencode:skill:${slug(s.id)}`, cli: 'opencode', kind: 'skill', command: `@${s.id}`, name: s.id, description: s.description, source: s.source, origin: s.origin, file: s.file });

/** The MCP servers of the configurations, the later over the earlier. */
function configuredServers(configs: Config[]): Map<string, Record<string, unknown>> {
  const servers = new Map<string, Record<string, unknown>>(); // name → its spec
  for (const config of configs) {
    for (const [key, spec] of entriesOf(fieldsOf(config.mcp).servers)) if (safeName(key) && spec && typeof spec === 'object') servers.set(key, fieldsOf(spec));
  }
  return servers;
}

/** How a server is reached, as its description says it; empty when its entry does not say. */
function serverTarget(spec: Record<string, unknown>): string {
  if (spec.url) return `${asText(spec.type || 'remote')} ${asText(spec.url)}`;
  return isList(spec.command) ? `local: ${spec.command.join(' ')}` : '';
}

function serverEntry([name, spec]: [string, Record<string, unknown>]): LocalEntry {
  const what = serverTarget(spec);
  const off = spec.disabled ? ', switched off' : '';
  const reached = what ? `: ${what.slice(0, 160)}` : '';
  return {
    id: `opencode:mcp:${slug(name)}`,
    cli: 'opencode',
    kind: 'mcp',
    command: '/mcps',
    name,
    description: `MCP server${off}${reached}.`,
    outputBehavior: '/mcps lists the servers and their state.',
    source: 'config',
    origin: 'opencode.json',
  };
}

/** Every command of the user's own for an OpenCode 2 session in `cwd`. */
export function scanOpencodeLocal({ cwd, home = os.homedir(), env = process.env, fsImpl = fs }: { cwd?: string | null; home?: string; env?: NodeJS.ProcessEnv; fsImpl?: FsImpl } = {}): LocalEntry[] {
  const configDir = path.join(env.XDG_CONFIG_HOME ? path.resolve(env.XDG_CONFIG_HOME) : path.join(home, '.config'), 'opencode');
  const dirs = projectDirs(cwd, fsImpl, { mainFallback: false }).reverse();
  const projectDir = dirs[dirs.length - 1] ?? ''; // rel() is only called for what is inside one of dirs
  const place: ScanPlace = { configDir, home, dirs, rel: (p) => path.relative(projectDir, p), fsImpl };

  const globalConfig = configFiles(configDir)
    .map((f) => readJsonc(f, fsImpl))
    .filter((c): c is Config => Boolean(c));
  const { commands, projectConfigs } = ownCommands(place, globalConfig);
  const skills = ownSkills(place);
  // MCP servers: the project's over the user's.
  const servers = configuredServers([...globalConfig, ...projectConfigs]);
  return [...[...commands.values()].map(commandEntry), ...[...skills.values()].map(skillListed), ...[...servers].map(serverEntry)].slice(0, MAX_ENTRIES);
}
