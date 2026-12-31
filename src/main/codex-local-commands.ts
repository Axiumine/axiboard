// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's own Codex commands for the command catalog, read from disk the
// way Codex finds them (learn.chatgpt.com/docs/build-skills.md and
// custom-prompts.md):
//
//   skills    .agents/skills/<name>/SKILL.md in the session's folder and each
//             parent up to the repository's root, ~/.agents/skills,
//             /etc/codex/skills, and $CODEX_HOME/skills (the old place);
//             typed as `$name`. `[[skills.config]]` in config.toml switches
//             one off by path or name.
//   prompts   $CODEX_HOME/prompts/*.md, typed as /prompts:<name> (deprecated
//             by Codex, still read)
//   MCP       [mcp_servers.<id>] in $CODEX_HOME/config.toml
//
// Only files are read: no process is started. config.toml is read line by
// line for those two tables only, not as full TOML.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { readFrontmatter, projectDirs, readHead, listDir, describe } from './claude-local-commands';
import type { FsImpl, LocalEntry } from './claude-local-commands';
import { slug } from './harnesses/commands/markdown';
import { safeName } from '../../shared/src/command-catalog-model';
import { present } from '../common/present';
import { textOr } from '../common/unknown-values';

type TomlValue = string | boolean;
type TomlTable = Record<string, TomlValue>;

/** One `[[skills.config]]` entry of config.toml. */
export interface SkillRule {
  path?: string;
  name?: string;
  enabled?: boolean;
  [key: string]: TomlValue | undefined;
}

/** What the catalog reads of config.toml. */
export interface CodexConfig {
  skills: SkillRule[];
  servers: Record<string, TomlTable>;
}

const MAX_ENTRIES = 400;

/** A TOML value that is no boolean: a basic or literal string, or the raw text without its comment. */
function tomlText(v: string): string {
  let m = /^"((?:[^"\\]|\\.)*)"/.exec(v);
  if (m) return present(m[1], 'string').replace(/\\(["\\])/g, '$1');
  m = /^'([^']*)'/.exec(v);
  if (m) return present(m[1], 'literal string');
  // The lookbehind tries a run of blanks from its start only, which is where the first match begins anyway.
  return v.replace(/(?<!\s)\s+#.*$/, '');
}

/** A TOML value as written: a string, a boolean, or the raw text. */
function tomlValue(raw: string): TomlValue {
  const v = raw.trim();
  return /^(?:true|false)\b/.test(v) ? v.startsWith('true') : tomlText(v);
}

type OpenTable = Record<string, TomlValue | undefined>;

/** A new table for the server a `[mcp_servers.<id>]` header names; null for any other table. */
function serverTable(header: string, servers: Record<string, TomlTable>): TomlTable | null {
  const m = /^mcp_servers\.(?:"([^"]+)"|'([^']+)'|([\w-]+))$/.exec(header);
  if (!m) return null;
  const table: TomlTable = {};
  servers[present(m[1] || m[2] || m[3], 'server name')] = table;
  return table;
}

/** The table a header line opens, null for one that is not read; undefined for a line that is no header. */
function tableOpened(line: string, { skills, servers }: CodexConfig): OpenTable | null | undefined {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start, and its spaces cannot match what follows them
  if (/^\[\[\s*skills\.config\s*]]/.test(line)) {
    const rule: SkillRule = {};
    skills.push(rule);
    return rule;
  }
  const header = /^\[([^\]]+)]/.exec(line);
  return header ? serverTable(present(header[1], 'table name').trim(), servers) : undefined;
}

/** Puts the value of a `key = value` line in the table; any other line changes nothing. */
function readPair(table: OpenTable, line: string): void {
  const kv = /^([\w-]+)\s*=\s*(\S.*)$/.exec(line);
  if (kv) table[present(kv[1], 'key')] = tomlValue(present(kv[2], 'value'));
}

/**
 * The parts of config.toml the catalog uses: the `[[skills.config]]` entries
 * and the `[mcp_servers.<id>]` tables (their sub-tables, like `.env`, skipped).
 */
export function readCodexConfig(text: unknown): CodexConfig {
  const config: CodexConfig = { skills: [], servers: {} };
  let at: OpenTable | null = null;
  for (const line of textOr(text).split(/\r?\n/)) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const opened = tableOpened(trimmed, config);
    if (opened !== undefined) at = opened;
    else if (at) readPair(at, trimmed);
  }
  return config;
}

/** Is a skill switched off by `[[skills.config]]`: the last entry that matches it wins. */
export function skillOff(rules: SkillRule[], file: string, name: string): boolean {
  let off = false;
  for (const rule of rules) {
    const matches = (rule.path && path.resolve(rule.path) === path.resolve(file)) || (rule.name && rule.name === name);
    if (matches && typeof rule.enabled === 'boolean') off = !rule.enabled;
  }
  return off;
}

function skillsIn(dir: string, { source, origin, rules, fsImpl }: { source: string; origin: (name: string) => string; rules: SkillRule[]; fsImpl: FsImpl }): LocalEntry[] {
  const out: LocalEntry[] = [];
  for (const d of listDir(dir, fsImpl)) {
    if (!d.isDirectory() && !d.isSymbolicLink()) continue;
    const file = path.join(dir, d.name, 'SKILL.md');
    const text = readHead(file, fsImpl);
    if (text === null) continue;
    const { data, body } = readFrontmatter(text, { lenient: true });
    const name = safeName(typeof data.name === 'string' ? data.name.trim() : '') || safeName(d.name);
    if (!name || skillOff(rules, file, name)) continue;
    out.push({
      id: `codex:skill:${slug(source)}:${slug(name)}`,
      cli: 'codex',
      kind: 'skill',
      command: `$${name}`,
      name,
      description: describe(data, body),
      source,
      origin: origin(d.name),
      file,
    });
  }
  return out;
}

function promptsIn(dir: string, fsImpl: FsImpl): LocalEntry[] {
  const out: LocalEntry[] = [];
  for (const d of listDir(dir, fsImpl)) {
    if (!d.isFile() || !/\.md$/i.test(d.name)) continue;
    const base = safeName(d.name.replace(/\.md$/i, ''));
    if (!base) continue;
    const file = path.join(dir, d.name);
    const text = readHead(file, fsImpl);
    if (text === null) continue;
    const { data, body } = readFrontmatter(text, { lenient: true });
    const hint = typeof data['argument-hint'] === 'string' ? data['argument-hint'].trim() : '';
    out.push({
      id: `codex:custom:${slug(base)}`,
      cli: 'codex',
      kind: 'custom',
      command: `/prompts:${base}`,
      name: `prompts:${base}`,
      ...(hint ? { inputArgs: hint.slice(0, 200) } : {}),
      description: describe(data, body),
      source: 'user',
      origin: `~/.codex/prompts/${d.name}`,
      file,
    });
  }
  return out;
}

/** What config.toml holds for the catalog; nothing when it cannot be read. */
function configIn(codexHome: string, fsImpl: FsImpl): CodexConfig {
  try {
    return readCodexConfig(fsImpl.readFileSync(path.join(codexHome, 'config.toml'), 'utf8'));
  } catch {
    return { skills: [], servers: {} };
  }
}

/** Where one scan reads the skills and prompts from. */
interface ScanPlace {
  dirs: string[];
  home: string;
  codexHome: string;
  etc: string;
  rules: SkillRule[];
  fsImpl: FsImpl;
}

/** The skills of every folder Codex reads them from, then the prompts: the most specific first. */
function ownEntries({ dirs, home, codexHome, etc, rules, fsImpl }: ScanPlace): LocalEntry[] {
  const projectDir = dirs[0] || null;
  const found: LocalEntry[] = [];
  for (const dir of dirs) {
    const skills = path.join(dir, '.agents', 'skills');
    found.push(...skillsIn(skills, { source: 'project', origin: (n) => path.relative(String(projectDir), path.join(skills, n)) || '.', rules, fsImpl }));
  }
  found.push(...skillsIn(path.join(home, '.agents', 'skills'), { source: 'user', origin: (n) => `~/.agents/skills/${n}`, rules, fsImpl }));
  found.push(...skillsIn(path.join(codexHome, 'skills'), { source: 'user', origin: (n) => `~/.codex/skills/${n}`, rules, fsImpl }));
  if (etc) found.push(...skillsIn(etc, { source: 'config', origin: (n) => `${etc}/${n}`, rules, fsImpl }));
  found.push(...promptsIn(path.join(codexHome, 'prompts'), fsImpl));
  return found;
}

/**
 * Codex lists two skills of the same name side by side; the catalog keeps the
 * first (the most specific folder), as `$name` picks one anyway.
 */
function firstOfEach(found: LocalEntry[]): LocalEntry[] {
  const out: LocalEntry[] = [];
  const taken = new Set<string>();
  for (const entry of found) {
    if (taken.has(entry.command) || out.length >= MAX_ENTRIES) continue;
    taken.add(entry.command);
    out.push(entry);
  }
  return out;
}

/** How a server is reached, as its description says it; empty when its table does not say. */
function serverTarget(spec: TomlTable): string {
  if (spec.url) return `http ${spec.url}`;
  return spec.command ? `stdio: ${spec.command}` : '';
}

/** An MCP server of config.toml, as the catalog lists it. */
function serverEntry(name: string, spec: TomlTable): LocalEntry {
  const off = spec.enabled === false ? ', switched off' : '';
  const what = serverTarget(spec);
  const reached = what ? `: ${what.slice(0, 160)}` : '';
  return {
    id: `codex:mcp:${slug(name)}`,
    cli: 'codex',
    kind: 'mcp',
    command: '/mcp',
    name,
    description: `MCP server${off}${reached}.`,
    outputBehavior: `/mcp lists the tools of every server; /mcp login ${name} signs in to one that uses OAuth.`,
    source: 'config',
    origin: '~/.codex/config.toml',
  };
}

/** Every command of the user's own for a Codex session in `cwd`. */
export function scanCodexLocal({ cwd, home = os.homedir(), env = process.env, fsImpl = fs, etc = '/etc/codex/skills' }: { cwd?: string | null; home?: string; env?: NodeJS.ProcessEnv; fsImpl?: FsImpl; etc?: string } = {}): LocalEntry[] {
  const codexHome = env.CODEX_HOME ? path.resolve(env.CODEX_HOME) : path.join(home, '.codex');
  const config = configIn(codexHome, fsImpl);
  const dirs = projectDirs(cwd, fsImpl, { mainFallback: false });
  const out = firstOfEach(ownEntries({ dirs, home, codexHome, etc, rules: config.skills, fsImpl }));
  for (const [id, spec] of Object.entries(config.servers)) {
    const name = safeName(id);
    if (name && out.length < MAX_ENTRIES) out.push(serverEntry(name, spec));
  }
  return out;
}
