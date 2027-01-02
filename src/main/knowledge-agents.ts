// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents of a project and its code graph (knowledge.ts): the "Code graph" section of the managed block,
// and the MCP server their sessions get.

import fs from 'node:fs';
import path from 'node:path';
import { messageIn } from '../common/unknown-values';
import { currentCbmDir, deps, memory } from './knowledge-state';
import { linkErrors, settingsFor } from './knowledge-settings';
import { isCopy, knowledgeFolders, PROJECT_MODE, samePath } from './knowledge-folders';
import type { AgentsStatus, FolderRow, KnowledgeSettings, ModuleEntry } from './knowledge-types';
import type { GraphLaunch } from './main-types';

// How long the program found and the agents' configs are taken as read.
const AGENTS_TTL_MS = 15_000;

const HOW_TO_READ = [
  'To reach the code a task needs without reading files at random:',
  '1. `search_graph` (or `search_code` for literal text) in the graph of the folder you work in; for a symbol whose folder you do not know, in each code folder\'s graph of the table, one call each, before anything else. For a known name, pass `name_pattern` (`"^parseConfig$"`) and no `query`; for a topic, pass `query` with a `file_pattern` for one subfolder, relative to the graph\'s root (`"src/api/*"`), and a low `limit`: a free query over a whole repository returns mostly tests and namesakes;',
  "2. `trace_path` for who calls it and what it calls, within its graph (`query_graph`, read-only Cypher, for questions over many hops). A call from one folder into another's code (an import across folders, into a folder inside it too) is not an edge of either graph: find its callers with `search_code` for the name in the other folders' graphs. No callers is not proof: confirm with `search_code`, as a function can be called through an object passed in;",
  '3. `get_code_snippet` to read just that symbol;',
  "4. `check_index_coverage` on the files the answer relies on, a few per call (the answer can be very long): read only the line ranges it flags (code CBM's parser could not read) and the files it says are not indexed.",
  '',
  'Grep, glob or read whole files only for what the graphs cannot answer: the rows of this table that say "not indexed", the flagged lines, and text that is not code.',
  '',
  "`get_architecture` gives a graph's layout, `detect_changes` what a change reaches, before a commit and after you change a signature, and `manage_adr` each folder's architecture decisions. A symbol another folder defines is in that folder's graph, not missing from yours; paths in the project folder's plans and notes belong to the folders of this table.",
];

function folderCell(f: FolderRow): string {
  if (f.mode === PROJECT_MODE) return `\`${f.path}\` (project folder: plans, notes, tools)`;
  if (f.mode !== 'worktree') return `\`${f.path}\``;
  const of = f.sourcePath ? ` of \`${f.sourcePath}\`` : '';
  const branch = f.branch ? `, branch \`${f.branch}\`` : '';
  return `\`${f.path}\` (worktree${of}${branch})`;
}

function kindOf(m: ModuleEntry): string {
  if (m.kind === 'submodule') return 'submodule';
  return m.kind === 'checkout' ? 'checkout of another repository' : 'repository';
}

/** Where the code of a repository inside a folder is, `name` being the folder's graph. */
function whereOf(m: ModuleEntry, name: string | undefined): string {
  if (m.state === 'own') return m.graph ? `\`${m.graph}\` (a graph of its own)` : 'a graph of its own';
  if (m.state === 'in') return `in \`${name}\``;
  return m.state === 'out' ? 'not indexed: read its files directly' : 'not indexed yet';
}

/** The repositories inside the folders: in the folder's graph, in a graph of their own, or in none. */
function moduleRows(rows: FolderRow[], names: KnowledgeSettings['names']): string[] {
  const out: string[] = [];
  for (const f of rows) {
    const found = memory.moduleCache.get(f.path);
    for (const m of found ? found.modules : []) {
      if (m.state === 'own' && rows.some((r) => samePath(r.path, m.path))) continue; // a row of the table already
      out.push(`| \`${m.path}\` (${kindOf(m)} inside \`${path.basename(f.path)}\`) | ${whereOf(m, names[f.path])} |`);
    }
  }
  return out;
}

/** What the section says of the links between the folders, when they are linked. */
function linkLines(projectId: string, rows: FolderRow[], settings: KnowledgeSettings): string[] {
  const named = rows.filter((f) => f.mode !== PROJECT_MODE && !isCopy(projectId, f));
  if (named.length <= 1 || !settings.crossRepo) return [];
  const lines = ['', 'The folders are linked with each other: `query_graph(project, "MATCH (a)-[r:CROSS_HTTP_CALLS]->(b) RETURN a.name, a.file_path, b.name, properties(r)")` finds the calls one makes into another.'];
  const failed = Object.keys(linkErrors(projectId)).filter((p) => rows.some((f) => f.path === p));
  if (failed.length) {
    const folders = failed.map((p) => `\`${p}\``).join(', ');
    lines.push(`The last link could not read ${folders}: calls from there into the other folders may be missing, so look for them with \`search_code\` too.`);
  }
  return lines;
}

/** The hint for sessions that start in the project folder, whose own graph is not the code's. */
function rootHint(rows: FolderRow[], names: KnowledgeSettings['names']): string[] {
  const root = rows.find((f) => f.mode === PROJECT_MODE);
  if (!root) return [];
  return ['', `Sessions start in the project folder, so CBM's own hints (its session hook, its skill's "the project whose root_path contains your working directory") point at \`${names[root.path]}\`: that graph holds plans, notes and tools, not the code. Look for code in the other graphs of this table first.`];
}

/**
 * The "Code graph" section of the project's managed block (CLAUDE.md,
 * AGENTS.md), for projects with the graph on: the CBM name of each indexed
 * folder and how to use the tools. projects.js asks for it at every sync.
 */
export function briefSection(projectId: string): string {
  const s = settingsFor(projectId);
  if (!s.enabled) return '';
  const rows = knowledgeFolders(projectId).filter((f) => s.names[f.path] && s.indexed[f.path]);
  // Nothing to name yet (a new project, CBM missing): the section comes with the first graph.
  if (!rows.length) return '';
  const table = [...rows.map((f) => `| ${folderCell(f)} | \`${s.names[f.path]}\` |`), ...moduleRows(rows, s.names)];
  const worktreeLines = rows.some((f) => f.mode === 'worktree') ? ['', "A worktree has a graph of its own, of its branch: when you work in a worktree, pass its name, not the main checkout's. Axiboard deletes that graph when the worktree leaves the project."] : [];
  const lines = [
    '## Code graph (codebase-memory-mcp)',
    "These folders are indexed by codebase-memory-mcp (CBM), each as a graph of its own, and Axiboard keeps the graphs fresh. A file belongs to one graph: the one of the innermost folder of this table that holds it. Pass that graph's name as `project` to every CBM tool.",
    ...rootHint(rows, s.names),
    '',
    '| Folder | CBM project |',
    '|---|---|',
    ...table,
    '',
    ...HOW_TO_READ,
    ...worktreeLines,
    ...linkLines(projectId, rows, s),
  ];
  return lines.join('\n') + '\n';
}

// The block the cbm-setup kit writes under the managed block; the section
// above takes its place, so it goes when the graph is on.
// It takes the newlines before it too, from the first of them.
const KIT_BLOCK = /(?<!\n)\n*<!-- cbm:start -->[\s\S]*?<!-- cbm:end -->[ \t]*\n?/;

function removeKitBlock(root: string): void {
  for (const file of ['CLAUDE.md', 'AGENTS.md']) {
    const target = path.join(root, file);
    let text: string;
    try {
      // One character a byte (the block is ASCII): what is not the block is written back as it was.
      text = fs.readFileSync(target, 'latin1');
    } catch {
      continue;
    }
    if (!KIT_BLOCK.test(text)) continue;
    const next = text.replace(KIT_BLOCK, '\n').replace(/(?<!\n)\n{3,}$/, '\n');
    if (next !== text) fs.writeFileSync(target, next, 'latin1');
  }
}

export function briefChanged(projectId: string): void {
  const project = deps.db.getProject(projectId);
  if (!project) return;
  if (settingsFor(projectId).enabled && project.root) {
    try {
      removeKitBlock(project.root);
    } catch (err) {
      deps.log.warn?.('[knowledge] could not tidy the brief', messageIn(err));
    }
  }
  Promise.resolve(deps.syncBrief(projectId)).catch((err: unknown) => deps.log.warn?.('[knowledge] brief sync failed', messageIn(err)));
}

function profileArgs(profile: string): string[] {
  return profile === 'analysis' || profile === 'scout' ? [`--tool-profile=${profile}`] : [];
}

/**
 * How each agent gets CBM: 'global' (its own config has it), 'session'
 * (Axiboard adds it), or null (no CBM to run). OpenCode's own config is
 * the user's; a project's is read for each folder (opencode-graph.js).
 */
export function agentsStatus(): AgentsStatus {
  // ~/.claude.json can be large and is read again only every few seconds.
  if (memory.agentsCache && deps.now() - memory.agentsCache.at < AGENTS_TTL_MS) return memory.agentsCache.value;
  const found = deps.client.refresh();
  const usable = !!(found && found.ok);
  const way = (registered: unknown): string | null => {
    if (registered) return 'global';
    return usable ? 'session' : null;
  };
  const value: AgentsStatus = {
    claude: way(deps.locator.registeredServer()),
    codex: way(deps.locator.codexRegistered()),
    opencode: way(deps.locator.opencodeRegistered()),
  };
  memory.agentsCache = { at: deps.now(), value };
  return value;
}

/** Writes the file unless it holds that text already; false when it could not. */
function writeConfig(dir: string, file: string, text: string): boolean {
  try {
    fs.mkdirSync(dir, { recursive: true });
    let current: string | null = null;
    try {
      current = fs.readFileSync(file, 'utf8');
    } catch {
      // Not written yet.
    }
    if (current !== text) fs.writeFileSync(file, text, { mode: 0o600 });
    return true;
  } catch (err) {
    deps.log.warn?.('[knowledge] could not write the MCP config', messageIn(err));
    return false;
  }
}

interface LaunchAsk {
  command: string;
  args: string[];
  agents: AgentsStatus;
}

function claudeLaunch(toolProfile: string, { command, args, agents }: LaunchAsk, claudeConfigFile: string | undefined): GraphLaunch {
  if (claudeConfigFile ? deps.locator.registeredServer({ configPath: claudeConfigFile }) : agents.claude === 'global') return {};
  const dir = currentCbmDir();
  if (!dir) return {};
  const file = path.join(dir, `mcp-${toolProfile}.json`);
  const config = { mcpServers: { [deps.locator.SERVER_NAME]: { type: 'stdio', command, args } } };
  if (!writeConfig(dir, file, JSON.stringify(config, null, 2) + '\n')) return {};
  return { mcpConfig: file, claudeServers: config.mcpServers };
}

function otherLaunch(harnessId: string, { command, args, agents }: LaunchAsk): GraphLaunch {
  const name = deps.locator.SERVER_NAME;
  if (harnessId === 'codex') return agents.codex === 'global' ? {} : { mcpServers: [{ name, command, args }] };
  if (harnessId === 'opencode') return agents.opencode === 'global' ? {} : { opencodeServer: { name, config: { type: 'local', command: [command, ...args] } } };
  return {};
}

/**
 * What a session of the project needs for CBM's MCP server, for the harness
 * that starts it: nothing when the graph is off or the agent already has the
 * server in its own config; else { mcpConfig, claudeServers } (Claude: a JSON
 * file for --mcp-config, and its servers, for a config that has others too:
 * session-mcp-config.js), { mcpServers } (Codex: -c overrides) or
 * { opencodeServer } (OpenCode: added to its shared service for the session's
 * folder, opencode-graph.js). `claudeConfigFile` is the config of the Claude
 * account the session should have, when it is not the app's own.
 */
export function sessionLaunch(projectId: string | null | undefined, harnessId: string, claudeConfigFile?: string): GraphLaunch {
  if (!projectId) return {};
  const s = settingsFor(projectId);
  if (!s.enabled) return {};
  const found = deps.client.refresh();
  if (!found || !found.ok) return {};
  const ask: LaunchAsk = { command: found.path, args: profileArgs(s.toolProfile), agents: agentsStatus() };
  return harnessId === 'claude' ? claudeLaunch(s.toolProfile, ask, claudeConfigFile) : otherLaunch(harnessId, ask);
}
