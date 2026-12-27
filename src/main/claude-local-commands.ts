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
import { fieldsOf, isRecord, isList } from '../common/unknown-values';

/** The parts of `fs` this module reads with (a fake can stand in for it). */
export type FsImpl = Pick<typeof fs, 'openSync' | 'readSync' | 'closeSync' | 'readFileSync' | 'readdirSync' | 'statSync' | 'existsSync'>;

/** A frontmatter as an object: anything a YAML file can hold. */
export type FrontmatterData = Record<string, unknown>;

/** One command of the user's own, as the catalog shows it. */
export interface LocalEntry {
  id: string;
  cli: string;
  kind: string;
  command: string;
  name: string;
  inputArgs?: string;
  acceptedValues?: string[];
  description: string;
  outputBehavior?: string;
  source: string;
  origin?: string;
  /** The file on this computer: never part of the catalog, which a phone reads too. */
  file?: string;
  _addedPrefix?: string;
}

interface ScanOptions {
  source: string;
  origin: (name: string) => string;
  prefix?: string;
  fsImpl: FsImpl;
  skip?: RegExp | null;
}

interface PluginManifest { name?: unknown; skills?: unknown; commands?: unknown }
interface ActivePlugin { key: string; name: string; dir: string; manifest: PluginManifest }
interface PluginInstall { scope?: string; projectPath?: string; installPath?: string }
interface InstalledPlugins { plugins?: Record<string, unknown> }
interface Settings { enabledPlugins?: unknown }
interface ClaudeConfig { projects?: Record<string, { mcpServers?: unknown } | undefined>; mcpServers?: unknown }
interface McpSpec { url?: string; type?: string; command?: string }

const HEAD_BYTES = 16 * 1024;
const MAX_ENTRIES = 600;
const MAX_COMMAND_DEPTH = 4;
const RESERVED = /^(synced|anthropic-skills(:.*)?)$/i;

export function readHead(file: string, fsImpl: FsImpl): string | null {
  let fd: number | undefined;
  try {
    fd = fsImpl.openSync(file, 'r');
    const buffer = Buffer.alloc(HEAD_BYTES);
    const read = fsImpl.readSync(fd, buffer, 0, HEAD_BYTES, 0);
    return buffer.toString('utf8', 0, read);
  } catch {
    return null;
  } finally {
    if (fd !== undefined) try { fsImpl.closeSync(fd); } catch {}
  }
}

function readJson<T = unknown>(file: string, fsImpl: FsImpl): T | null {
  try { return JSON.parse(fsImpl.readFileSync(file, 'utf8')) as T; } catch { return null; }
}

export function listDir(dir: string, fsImpl: FsImpl): fs.Dirent[] {
  try { return fsImpl.readdirSync(dir, { withFileTypes: true }); } catch { return []; }
}

function isDir(p: string, fsImpl: FsImpl): boolean {
  try { return fsImpl.statSync(p).isDirectory(); } catch { return false; }
}

/** The `key: value` lines at the top level of a frontmatter, as written (quotes taken off). */
function plainFields(block: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const line of block.split(/\r?\n/)) {
    const m = /^([A-Za-z_][\w-]*):[ \t]*(.*?)[ \t]*$/.exec(line);
    if (!m || !m[2]) continue;
    out[m[1]] = m[2].replace(/^(["'])(.*)\1$/, '$2');
  }
  return out;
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
  const m = /^---\r?\n([\s\S]*?)\r?\n---[ \t]*(?:\r?\n|$)/.exec(String(text || ''));
  if (!m) return { data: {}, body: String(text || '') };
  const plain = plainFields(m[1]);
  let data: FrontmatterData | null = null;
  try {
    const parsed = yaml.load(m[1], { json: true });
    if (isRecord(parsed)) data = parsed;
  } catch {}
  if (!data) return { data: lenient ? plain : {}, body: String(text).slice(m[0].length) };
  data = { ...data };
  if (plain['argument-hint']) data['argument-hint'] = plain['argument-hint'];
  return { data, body: String(text).slice(m[0].length) };
}

/** A frontmatter boolean: true, false, yes, no, on, off, 1, 0, in any case; undefined otherwise. */
export function boolField(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  if (typeof value === 'number') return value === 1 ? true : value === 0 ? false : undefined;
  const v = String(value ?? '').trim().toLowerCase();
  if (['true', 'yes', 'on', '1'].includes(v)) return true;
  if (['false', 'no', 'off', '0'].includes(v)) return false;
  return undefined;
}

const oneLine = (value: unknown): string => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim() : '');

/** What the skill says it does: its description, or the first line of its text. */
export function describe(data: FrontmatterData, body: string): string {
  const text = oneLine(data.description) || oneLine((String(body).split(/\r?\n/).find((l) => l.trim() && !l.startsWith('#')) || '').replace(/^[-*>\s]+/, ''));
  return firstSentences(text, 2) || 'No description.';
}

/**
 * Where a folder sits in git, from the `.git` entries alone: the repository's
 * root (or the linked worktree's), and for a linked worktree the main
 * checkout's root.
 */
export function repoOf(dir: string, fsImpl: FsImpl = fs): { root: string | null; mainRoot: string | null } {
  let at = path.resolve(dir);
  for (;;) {
    const dotGit = path.join(at, '.git');
    let stat: fs.Stats | null = null;
    try { stat = fsImpl.statSync(dotGit); } catch {}
    if (stat && stat.isDirectory()) return { root: at, mainRoot: null };
    if (stat && stat.isFile()) {
      const m = /gitdir:\s*(.+)/.exec(readHead(dotGit, fsImpl) || '');
      const gitdir = m ? path.resolve(at, m[1].trim()) : '';
      const w = gitdir.split(/[\\/]\.git[\\/]worktrees[\\/]/);
      return { root: at, mainRoot: w.length > 1 ? w[0] : null };
    }
    const parent = path.dirname(at);
    if (parent === at) return { root: null, mainRoot: null };
    at = parent;
  }
}

/**
 * The project folders whose .claude/ load: the session's and each parent up
 * to the repository's root; with `mainFallback`, a linked worktree without
 * .claude/skills of its own adds the main checkout (Claude Code's rule).
 */
export function projectDirs(cwd: string | null | undefined, fsImpl: FsImpl, { mainFallback = true }: { mainFallback?: boolean } = {}): string[] {
  if (!cwd) return [];
  const start = path.resolve(cwd);
  const { root, mainRoot } = repoOf(start, fsImpl);
  const dirs: string[] = [];
  let at = start;
  for (;;) {
    dirs.push(at);
    if (!root || at === root) break;
    at = path.dirname(at); // root is `start` or one of its parents: the loop ends there
  }
  // A linked worktree without skills of its own loads the main checkout's.
  if (mainFallback && root && mainRoot && !isDir(path.join(root, '.claude', 'skills'), fsImpl)) dirs.push(mainRoot);
  return dirs;
}

function skillEntry({ dir, name: folder, source, origin, prefix = '', fsImpl }: { dir: string; name: string; source: string; origin: string; prefix?: string; fsImpl: FsImpl }): LocalEntry | null {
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
  return {
    id: `claude:${kind}:${slug(source)}:${slug(safe)}`,
    cli: 'claude',
    kind,
    command: `/${safe}`,
    name: safe,
    ...(hint ? { inputArgs: hint.slice(0, 200) } : {}),
    description: describe(data, body),
    source,
    origin,
    file,
  };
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
      if (d.isDirectory()) { walk(full, [...parts, d.name]); continue; }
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
    const settings = readJson<Settings>(file, fsImpl);
    const map = settings && settings.enabledPlugins;
    if (map && typeof map === 'object') Object.assign(merged, map);
  }
  return merged;
}

/** The installed plugins that are on, each with its folder and name. */
function activePlugins({ configDir, projectDir, fsImpl }: { configDir: string; projectDir: string | null; fsImpl: FsImpl }): ActivePlugin[] {
  const installed = readJson<InstalledPlugins>(path.join(configDir, 'plugins', 'installed_plugins.json'), fsImpl);
  const enabled = enabledPlugins({ configDir, projectDir, fsImpl });
  const out: ActivePlugin[] = [];
  for (const [key, installs] of Object.entries((installed && installed.plugins) || {})) {
    if (enabled[key] === false) continue;
    const list = (Array.isArray(installs) ? installs : []) as (PluginInstall | null)[];
    // A project-scope install counts only in its project.
    const install = list.find((i) => i && i.scope !== 'project') || list.find((i) => i && i.projectPath && projectDir && path.resolve(i.projectPath) === path.resolve(projectDir));
    if (!install || !install.installPath || !isDir(install.installPath, fsImpl)) continue;
    const manifest = readJson<PluginManifest>(path.join(install.installPath, '.claude-plugin', 'plugin.json'), fsImpl) || {};
    const name = safeName(String(manifest.name || key.split('@')[0]));
    if (!name) continue;
    out.push({ key, name, dir: install.installPath, manifest });
  }
  // Plugins synced from a claude.ai organisation: <config>/plugins/synced/<org>/<plugin>/,
  // switched off one by one with "<name>@synced": false (settings-reference.md). Their
  // layout is not documented further, so a folder without a readable manifest is skipped.
  const synced = path.join(configDir, 'plugins', 'synced');
  for (const org of listDir(synced, fsImpl)) {
    if (!org.isDirectory()) continue;
    for (const d of listDir(path.join(synced, org.name), fsImpl)) {
      if (!d.isDirectory()) continue;
      const dir = path.join(synced, org.name, d.name);
      const manifest = readJson<PluginManifest>(path.join(dir, '.claude-plugin', 'plugin.json'), fsImpl);
      const name = manifest && safeName(String(manifest.name || ''));
      if (!manifest || !name || enabled[`${name}@synced`] === false || out.some((p) => p.name === name)) continue;
      out.push({ key: `${name}@synced`, name, dir, manifest });
    }
  }
  return out;
}

const asList = (v: unknown): string[] => (isList(v) ? v : [v]).filter((p): p is string => typeof p === 'string');

function scanPlugin(plugin: ActivePlugin, fsImpl: FsImpl): LocalEntry[] {
  const { name, dir, manifest } = plugin;
  const source = 'plugin';
  const origin = () => name;
  const prefix = `${name}:`;
  const out: LocalEntry[] = [];
  const skillDirs = [path.join(dir, 'skills'), ...asList(manifest.skills).map((p) => path.resolve(dir, p))];
  for (const skills of new Set(skillDirs)) {
    // A path in the manifest can name one skill's folder as well as a folder of skills.
    if (fsImpl.existsSync(path.join(skills, 'SKILL.md'))) {
      const one = skillEntry({ dir: path.dirname(skills), name: path.basename(skills), source, origin: name, prefix, fsImpl });
      if (one) out.push(one);
    } else {
      out.push(...scanSkills(skills, { source, origin, prefix, fsImpl, skip: null }));
    }
  }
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

/** The MCP servers Claude Code would load for a project: the user's, the project's own in ~/.claude.json, its .mcp.json. */
function mcpServers({ configFile, shownFile, projectDirs: dirs, fsImpl }: { configFile: string; shownFile: string; projectDirs: string[]; fsImpl: FsImpl }): LocalEntry[] {
  const out: LocalEntry[] = [];
  const seen = new Set<string>();
  const add = (servers: unknown, scope: string, origin: string): void => {
    for (const [name, spec] of Object.entries(isList(servers) ? servers : fieldsOf(servers))) {
      const safe = safeName(name);
      if (!safe || seen.has(safe)) continue;
      seen.add(safe);
      const what = spec && typeof spec === 'object' ? ((spec as McpSpec).url ? `${(spec as McpSpec).type || 'http'} ${(spec as McpSpec).url}` : (spec as McpSpec).command ? `stdio: ${(spec as McpSpec).command}` : '') : '';
      out.push({
        id: `claude:mcp:${slug(safe)}`,
        cli: 'claude',
        kind: 'mcp',
        command: `/mcp reconnect ${safe}`,
        name: safe,
        acceptedValues: ['reconnect', 'enable', 'disable'],
        description: `MCP server (${scope})${what ? `: ${what.slice(0, 160)}` : ''}.`,
        outputBehavior: `Also /mcp enable ${safe} and /mcp disable ${safe}; /mcp alone lists every server with its state.`,
        source: scope === 'user' ? 'user' : scope === 'project' ? 'project' : 'config',
        origin,
      });
    }
  };
  const config = readJson<ClaudeConfig>(configFile, fsImpl);
  const projects = (config && config.projects) || {};
  for (const dir of dirs) {
    const key = process.platform === 'win32' ? dir.replace(/\\/g, '/') : dir;
    add(projects[key] && projects[key].mcpServers, 'local', shownFile);
  }
  for (const dir of dirs) {
    const mcp = readJson<{ mcpServers?: unknown }>(path.join(dir, '.mcp.json'), fsImpl);
    add(mcp && mcp.mcpServers, 'project', '.mcp.json');
  }
  add(config && config.mcpServers, 'user', shownFile);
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
