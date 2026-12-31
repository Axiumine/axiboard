// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The user's own Claude Code commands for the command catalog, read from
// disk the way Claude Code finds them (code.claude.com/docs/en/skills.md,
// "Choose where skills load" and "How a skill gets its command name"):
//
//   skills     <config>/skills/<name>/SKILL.md (personal), .claude/skills/ in
//              the session's folder and each parent up to the repository's
//              root (project; in a linked worktree with none of its own, the
//              main checkout's), and in each --add-dir folder
//   synced     <config>/skills/synced/<name>/, downloaded from claude.ai
//   commands   .md files under <config>/commands/ and the projects'
//              .claude/commands/ (a subfolder is a `sub:` prefix)
//   plugins    the skills and commands of the plugins installed in
//              <config>/plugins/installed_plugins.json and not switched off
//              in enabledPlugins, as /plugin:name
//   MCP        the servers of ~/.claude.json (user, and the project's own),
//              of the project's .mcp.json: /mcp reconnect <name>
//
// <config> is CLAUDE_CONFIG_DIR, or ~/.claude. Only files are read: no
// process is started, nothing is written. Every name read from a file must
// be a plain one (command-catalog-model.js, safeName), since a pick types it
// into a terminal.

import fs from 'fs';
import os from 'os';
import path from 'path';
import * as yaml from 'js-yaml';
import { firstSentences, slug } from './harnesses/commands/markdown';
import { safeName } from '../../shared/src/command-catalog-model';
import { fieldsOf, fieldsIn, isRecord, isList, textOr } from '../common/unknown-values';
import type { ActivePlugin, FrontmatterData, FsImpl, LocalEntry, McpSpec, PluginInstall, ScanOptions } from './claude-local-commands-types';
import { present } from '../common/present';
import { readHead, readJson, listDir, isDir, projectDirs } from './local-command-files';

export { readHead, listDir, projectDirs };
export type { FsImpl, LocalEntry };

const MAX_ENTRIES = 600;
const MAX_COMMAND_DEPTH = 4;
const RESERVED = /^(synced|anthropic-skills|anthropic-skills:.*)$/i;

/** A value as text, as String() writes it. */
const written = (value: unknown): string => String(value);

/** The `key: value` lines at the top level of a frontmatter, as written (quotes taken off). */
function plainFields(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const m = /^([A-Za-z_][\w-]*):(.*)$/.exec(line);
    // The blanks around the value go; the lookbehind tries a run of them from its start only.
    const value = m
      ? present(m[2], 'value')
          .replace(/^[ \t]+/, '')
          .replace(/(?<![ \t])[ \t]+$/, '')
      : '';
    if (!m || !value) continue;
    out[present(m[1], 'key')] = value.replace(/^(["'])(.*)\1$/, '$2');
  }
  return out;
}

/** The YAML of a frontmatter as an object; null when it does not parse or is no object. */
function yamlFields(front: string): FrontmatterData | null {
  try {
    const parsed = yaml.load(front, { json: true });
    return isRecord(parsed) ? parsed : null;
  } catch {
    return null;
  }
}

/**
 * The YAML frontmatter of a skill or command file, as an object, only when
 * `---` is the first line, and {} when it does not parse (Claude Code then
 * loads the skill with no fields set). `argument-hint` is taken as written:
 * unquoted, `[env]` is a YAML list. `lenient` reads the plain `key: value`
 * lines when the YAML does not parse, as Codex does with its prompts (its own
 * example, `argument-hint: [FILES=<paths>] [PR_TITLE="<title>"]`, is no YAML).
 */
export function readFrontmatter(text: unknown, { lenient = false }: { lenient?: boolean } = {}): { data: FrontmatterData; body: string } {
  // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start, one lazy run to the first closing line; the spaces after it cannot match a line end
  const source = textOr(text);
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(source);
  if (!m) return { data: {}, body: source };
  const front = present(m[1], 'frontmatter');
  const plain = plainFields(front);
  const body = source.slice(m[0].length);
  const parsed = yamlFields(front);
  if (!parsed) return { data: lenient ? plain : {}, body };
  const data = { ...parsed };
  if (plain['argument-hint']) data['argument-hint'] = plain['argument-hint'];
  return { data, body };
}

/** A frontmatter boolean: true, false, yes, no, on, off, 1, 0, in any case; undefined otherwise. */
export function boolField(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') {
    if (value === 1) return true;
    return value === 0 ? false : undefined;
  }
  const v = written(value ?? '')
    .trim()
    .toLowerCase();
  if (['true', 'yes', 'on', '1'].includes(v)) return true;
  if (['false', 'no', 'off', '0'].includes(v)) return false;
  return undefined;
}

const oneLine = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** What the skill says it does: its description, or the first line of its text. */
export function describe(data: FrontmatterData, body: string): string {
  const text = oneLine(data.description) || oneLine((body.split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#')) || '').replace(/^[-*>\s]+/, ''));
  return firstSentences(text, 2) || 'No description.';
}

function skillEntry({ dir, name: folder, source, origin, prefix = '', fsImpl }: { dir: string; name: string; source: string; origin: string; prefix?: string | undefined; fsImpl: FsImpl }): LocalEntry | null {
  const file = path.join(dir, folder, 'SKILL.md');
  const text = readHead(file, fsImpl);
  if (text === null) return null;
  const { data, body } = readFrontmatter(text);
  if (boolField(data['user-invocable']) === false) return null;
  const own = typeof data.name === 'string' && safeName(data.name.trim()) ? data.name.trim() : folder;
  return makeEntry({ kind: 'skill', name: prefix + own, data, body, source, origin, file });
}

function makeEntry({ kind, name, data, body, source, origin, file }: { kind: string; name: string; data: FrontmatterData; body: string; source: string; origin: string; file: string }): LocalEntry | null {
  const safe = safeName(name);
  if (!safe) return null;
  const hint = oneLine(data['argument-hint']);
  return { id: `claude:${kind}:${slug(source)}:${slug(safe)}`, cli: 'claude', kind, command: `/${safe}`, name: safe, ...(hint ? { inputArgs: hint.slice(0, 200) } : {}), description: describe(data, body), source, origin, file };
}

/** The skills in a `skills/` folder: one per subfolder with a SKILL.md. */
function scanSkills(dir: string, { source, origin, prefix, fsImpl, skip = RESERVED }: ScanOptions): LocalEntry[] {
  const out: LocalEntry[] = [];
  for (const d of listDir(dir, fsImpl)) {
    if (skip && skip.test(d.name)) continue;
    if (!d.isDirectory() && !d.isSymbolicLink()) continue;
    const entry = skillEntry({ dir, name: d.name, source, origin: origin(d.name), prefix, fsImpl });
    if (entry) out.push(entry);
  }
  return out;
}

/** The command files under a `commands/` folder; a subfolder becomes a `sub:` prefix. */
function scanCommands(dir: string, { source, origin, prefix = '', fsImpl }: ScanOptions): LocalEntry[] {
  const out: LocalEntry[] = [];
  const walk = (at: string, parts: string[]): void => {
    if (parts.length > MAX_COMMAND_DEPTH) return;
    for (const d of listDir(at, fsImpl)) {
      const full = path.join(at, d.name);
      if (d.isDirectory()) {
        walk(full, [...parts, d.name]);
        continue;
      }
      if (!/\.md$/i.test(d.name)) continue;
      const base = d.name.replace(/\.md$/i, '');
      if (RESERVED.test(base)) continue;
      const text = readHead(full, fsImpl);
      if (text === null) continue;
      const { data, body } = readFrontmatter(text);
      if (boolField(data['user-invocable']) === false) continue;
      const name = prefix + [...parts, base].join(':');
      const entry = makeEntry({ kind: 'custom', name, data, body, source, origin: origin([...parts, d.name].join('/')), file: full });
      if (entry) out.push(entry);
    }
  };
  walk(dir, []);
  return out;
}

/** enabledPlugins merged the way Claude Code merges it: user, then project, then local. */
export function enabledPlugins({ configDir, projectDir, fsImpl }: { configDir: string; projectDir: string | null; fsImpl: FsImpl }): Record<string, unknown> {
  const merged: Record<string, unknown> = {};
  const files = [path.join(configDir, 'settings.json')];
  if (projectDir) files.push(path.join(projectDir, '.claude', 'settings.json'), path.join(projectDir, '.claude', 'settings.local.json'));
  for (const file of files) {
    const map = fieldsIn(readJson(file, fsImpl)).enabledPlugins;
    if (map && typeof map === 'object') Object.assign(merged, map);
  }
  return merged;
}

/** A record of an install, whatever it holds: its fields are looked at one by one. */
const isInstall = (record: unknown): record is PluginInstall => !!record;

/** The install of a plugin that counts here: a user-wide one, else this project's own (it counts only there). */
function installFor(installs: unknown, projectDir: string | null): PluginInstall | null | undefined {
  const list = (isList(installs) ? installs : []).filter(isInstall);
  return list.find((i) => i.scope !== 'project') || list.find((i) => i.projectPath && projectDir && path.resolve(i.projectPath) === path.resolve(projectDir));
}

/** What the manifest of the plugin in `dir` holds, whatever that is. */
function manifestIn(dir: string, fsImpl: FsImpl): unknown {
  return readJson(path.join(dir, '.claude-plugin', 'plugin.json'), fsImpl);
}

/** The plugin of an install, when its folder is there and it has a name. */
function installedPlugin(key: string, install: PluginInstall | null | undefined, fsImpl: FsImpl): ActivePlugin | null {
  if (!install || !install.installPath || !isDir(install.installPath, fsImpl)) return null;
  const manifest = fieldsIn(manifestIn(install.installPath, fsImpl));
  const name = safeName(textOr(manifest.name, key.split('@')[0]));
  return name ? { key, name, dir: install.installPath, manifest } : null;
}

/** A synced plugin, when its manifest names it and it is not switched off. */
function syncedPlugin(dir: string, enabled: Record<string, unknown>, fsImpl: FsImpl): ActivePlugin | null {
  const manifest = fieldsIn(manifestIn(dir, fsImpl));
  const name = safeName(textOr(manifest.name));
  return name && enabled[`${name}@synced`] !== false ? { key: `${name}@synced`, name, dir, manifest } : null;
}

const foldersIn = (dir: string, fsImpl: FsImpl): string[] =>
  listDir(dir, fsImpl)
    .filter((d) => d.isDirectory())
    .map((d) => d.name);

/**
 * Adds the plugins synced from a claude.ai organisation: <config>/plugins/synced/<org>/<plugin>/, switched off one
 * by one with "<name>@synced": false (settings-reference.md). Their layout is not documented further, so a folder
 * without a readable manifest is skipped.
 */
function addSynced(out: ActivePlugin[], synced: string, enabled: Record<string, unknown>, fsImpl: FsImpl): void {
  for (const org of foldersIn(synced, fsImpl)) {
    for (const folder of foldersIn(path.join(synced, org), fsImpl)) {
      const plugin = syncedPlugin(path.join(synced, org, folder), enabled, fsImpl);
      if (plugin && !out.some((p) => p.name === plugin.name)) out.push(plugin);
    }
  }
}

/** The installed plugins that are on, each with its folder and name. */
function activePlugins({ configDir, projectDir, fsImpl }: { configDir: string; projectDir: string | null; fsImpl: FsImpl }): ActivePlugin[] {
  const installed = fieldsIn(readJson(path.join(configDir, 'plugins', 'installed_plugins.json'), fsImpl));
  const enabled = enabledPlugins({ configDir, projectDir, fsImpl });
  const out: ActivePlugin[] = [];
  for (const [key, installs] of Object.entries(fieldsIn(installed.plugins))) {
    if (enabled[key] === false) continue;
    const plugin = installedPlugin(key, installFor(installs, projectDir), fsImpl);
    if (plugin) out.push(plugin);
  }
  addSynced(out, path.join(configDir, 'plugins', 'synced'), enabled, fsImpl);
  return out;
}

const asList = (v: unknown): string[] => (isList(v) ? v : [v]).filter((p): p is string => typeof p === 'string');

/** What one of a plugin's skill paths holds: the path can name one skill's folder as well as a folder of skills. */
function skillsAt(skills: string, name: string, prefix: string, fsImpl: FsImpl): LocalEntry[] {
  const source = 'plugin';
  if (!fsImpl.existsSync(path.join(skills, 'SKILL.md'))) return scanSkills(skills, { source, origin: () => name, prefix, fsImpl, skip: null });
  const one = skillEntry({ dir: path.dirname(skills), name: path.basename(skills), source, origin: name, prefix, fsImpl });
  return one ? [one] : [];
}

function scanPlugin(plugin: ActivePlugin, fsImpl: FsImpl): LocalEntry[] {
  const { name, dir, manifest } = plugin;
  const source = 'plugin';
  const origin = () => name;
  const prefix = `${name}:`;
  const out: LocalEntry[] = [];
  const skillDirs = [path.join(dir, 'skills'), ...asList(manifest.skills).map((p) => path.resolve(dir, p))];
  for (const skills of new Set(skillDirs)) out.push(...skillsAt(skills, name, prefix, fsImpl));
  // A single skill at the plugin's root.
  const rootFile = path.join(dir, 'SKILL.md');
  const root = readHead(rootFile, fsImpl);
  if (root !== null) {
    const { data, body } = readFrontmatter(root);
    const own = typeof data.name === 'string' && data.name.trim() ? data.name.trim() : path.basename(dir);
    const entry = makeEntry({ kind: 'skill', name: own.startsWith(prefix) ? own : prefix + own, data, body, source, origin: name, file: rootFile });
    if (entry) out.push(entry);
  }
  const commandDirs = [path.join(dir, 'commands'), ...asList(manifest.commands).map((p) => path.resolve(dir, p))];
  for (const commands of new Set(commandDirs)) out.push(...scanCommands(commands, { source, origin, prefix, fsImpl }));
  return out;
}

/** How a server is reached, as its description says it; empty when its entry does not say. */
function serverTarget(spec: unknown): string {
  const { url, type, command } = fieldsIn(spec) as McpSpec;
  if (url) return `${type || 'http'} ${url}`;
  return command ? `stdio: ${command}` : '';
}

/** A server as the catalog lists it, under the /mcp command that reconnects it. */
function mcpEntry(safe: string, spec: unknown, scope: string, origin: string): LocalEntry {
  const what = serverTarget(spec);
  const reached = what ? `: ${what.slice(0, 160)}` : '';
  return {
    id: `claude:mcp:${slug(safe)}`,
    cli: 'claude',
    kind: 'mcp',
    command: `/mcp reconnect ${safe}`,
    name: safe,
    acceptedValues: ['reconnect', 'enable', 'disable'],
    description: `MCP server (${scope})${reached}.`,
    outputBehavior: `Also /mcp enable ${safe} and /mcp disable ${safe}; /mcp alone lists every server with its state.`,
    source: scope === 'user' || scope === 'project' ? scope : 'config',
    origin,
  };
}

/** The MCP servers Claude Code would load for a project: the user's, the project's own in ~/.claude.json, its .mcp.json. */
function mcpServers({ configFile, shownFile, projectDirs: dirs, fsImpl }: { configFile: string; shownFile: string; projectDirs: string[]; fsImpl: FsImpl }): LocalEntry[] {
  const out: LocalEntry[] = [];
  const seen = new Set<string>();
  const add = (servers: unknown, scope: string, origin: string): void => {
    for (const [name, spec] of Object.entries(isList(servers) ? servers : fieldsOf(servers))) {
      const safe = safeName(name);
      if (!safe || seen.has(safe)) continue;
      seen.add(safe);
      out.push(mcpEntry(safe, spec, scope, origin));
    }
  };
  const config = fieldsIn(readJson(configFile, fsImpl));
  const projects = fieldsIn(config.projects);
  for (const dir of dirs) {
    const key = process.platform === 'win32' ? dir.replace(/\\/g, '/') : dir;
    add(fieldsIn(projects[key]).mcpServers, 'local', shownFile);
  }
  for (const dir of dirs) {
    add(fieldsIn(readJson(path.join(dir, '.mcp.json'), fsImpl)).mcpServers, 'project', '.mcp.json');
  }
  add(config.mcpServers, 'user', shownFile);
  return out;
}

/** Claude Code's own file of settings and state: in CLAUDE_CONFIG_DIR, or in the home folder. */
export function claudeConfigFile(env: NodeJS.ProcessEnv, home: string): string {
  return path.join(env.CLAUDE_CONFIG_DIR || home, '.claude.json');
}

/** Where one scan reads, and how it names what it finds on the screen. */
interface ScanPlace {
  configDir: string;
  /** The configuration folder and its file as the screen shows them: ~/.claude, or another account's. */
  shown: string;
  shownFile: string;
  dirs: string[];
  addDirs: string[];
  fsImpl: FsImpl;
}

function shownFolders(home: string, configDir: string, env: NodeJS.ProcessEnv): { shown: string; shownFile: string } {
  const homeRel = path.relative(home, configDir);
  const shown = homeRel && !homeRel.startsWith('..') && !path.isAbsolute(homeRel) ? `~/${homeRel.split(path.sep).join('/')}` : configDir;
  const shownFile = env.CLAUDE_CONFIG_DIR ? `${shown}/.claude.json` : '~/.claude.json';
  return { shown, shownFile };
}

/** The skills of the user, the project and the added folders, personal over project. */
function ownSkills({ configDir, shown, dirs, addDirs, fsImpl }: ScanPlace): LocalEntry[] {
  const projectDir = dirs[0] || null;
  const skills: LocalEntry[] = [];
  // Personal over project (an enterprise folder is not read: it belongs to the organisation's setup).
  skills.push(...scanSkills(path.join(configDir, 'skills'), { source: 'user', origin: (n) => `${shown}/skills/${n}`, fsImpl }));
  for (const dir of dirs) {
    skills.push(...scanSkills(path.join(dir, '.claude', 'skills'), { source: 'project', origin: (n) => path.relative(String(projectDir), path.join(dir, '.claude', 'skills', n)) || '.', fsImpl }));
  }
  // An added folder's skill gets the folder's name as a prefix when its name is taken.
  for (const added of addDirs) {
    const prefix = `${path.basename(added)}:`;
    for (const entry of scanSkills(path.join(added, '.claude', 'skills'), { source: 'project', origin: (n) => `${path.basename(added)}/.claude/skills/${n}`, fsImpl })) {
      skills.push(entry);
      entry._addedPrefix = prefix;
    }
  }
  return skills;
}

/** The command files of the user, the project and the added folders. */
function ownCommands({ configDir, shown, dirs, addDirs, fsImpl }: ScanPlace): LocalEntry[] {
  const commands: LocalEntry[] = [];
  commands.push(...scanCommands(path.join(configDir, 'commands'), { source: 'user', origin: (f) => `${shown}/commands/${f}`, fsImpl }));
  for (const dir of [...dirs, ...addDirs]) {
    commands.push(...scanCommands(path.join(dir, '.claude', 'commands'), { source: 'project', origin: (f) => `${path.basename(dir)}/.claude/commands/${f}`, fsImpl }));
  }
  return commands;
}

/** Adds an entry to `out` unless there is no room or its name is taken already. */
function takerOf(out: LocalEntry[], taken: Set<string>): (entry: LocalEntry | null) => void {
  return (entry) => {
    if (!entry || out.length >= MAX_ENTRIES) return;
    let e: LocalEntry | null = entry;
    if (taken.has(e.name) && e._addedPrefix) {
      const name = safeName(e._addedPrefix + e.name);
      e = name ? { ...e, name, command: `/${name}`, id: `${e.id}:${slug(e._addedPrefix)}` } : null;
    }
    if (!e || taken.has(e.name)) return;
    delete e._addedPrefix;
    taken.add(e.name);
    out.push(e);
  };
}

/** A synced skill as listed: under its short name only while no other command has it. */
function syncedEntry(entry: LocalEntry, taken: Set<string>): LocalEntry {
  return taken.has(entry.name) ? { ...entry, name: `anthropic-skills:${entry.name}`, command: `/anthropic-skills:${entry.name}`, id: `${entry.id}:synced` } : entry;
}

/** The synced skills and the plugins' entries, after the user's own. */
function takeShared({ configDir, dirs, fsImpl }: ScanPlace, take: (entry: LocalEntry) => void, taken: Set<string>): void {
  // Synced skills keep their short name only while no other command has it.
  for (const entry of scanSkills(path.join(configDir, 'skills', 'synced'), { source: 'user', origin: () => 'claude.ai', fsImpl, skip: null })) {
    take(syncedEntry(entry, taken));
  }
  // Plugin skills are namespaced, so they never clash.
  for (const plugin of activePlugins({ configDir, projectDir: dirs[0] || null, fsImpl })) scanPlugin(plugin, fsImpl).forEach(take);
}

/**
 * Every command of the user's own for a Claude session, most specific first
 * where Claude Code says one replaces another. `cwd` is the session's folder,
 * `addDirs` the folders given with --add-dir.
 */
export function scanClaudeLocal({ cwd, addDirs = [], home = os.homedir(), env = process.env, fsImpl = fs }: { cwd?: string | null; addDirs?: string[]; home?: string; env?: NodeJS.ProcessEnv; fsImpl?: FsImpl } = {}): LocalEntry[] {
  const configDir = env.CLAUDE_CONFIG_DIR ? path.resolve(env.CLAUDE_CONFIG_DIR) : path.join(home, '.claude');
  const configFile = claudeConfigFile(env, home);
  const dirs = projectDirs(cwd, fsImpl);
  const place: ScanPlace = { configDir, ...shownFolders(home, configDir, env), dirs, addDirs, fsImpl };
  const skills = ownSkills(place);
  const commands = ownCommands(place);

  const out: LocalEntry[] = [];
  const taken = new Set<string>();
  const take = takerOf(out, taken);
  skills.forEach(take);
  // A skill wins over a command file of the same name.
  commands.forEach(take);
  takeShared(place, take, taken);
  for (const server of mcpServers({ configFile, shownFile: place.shownFile, projectDirs: dirs, fsImpl })) if (out.length < MAX_ENTRIES) out.push(server);
  return out;
}
