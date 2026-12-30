#!/usr/bin/env node
// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
// Checks what a project's agents are told against what codebase-memory-mcp
// (CBM) holds, without changing anything (list_projects and query_graph only):
//
//   node scripts/knowledge-routing-check.js <project folder>
//
// It reads the "Code graph" table of the project folder's CLAUDE.md (or
// AGENTS.md) and, for every graph it names, the files CBM holds. Then:
//  - one file, one graph: no file is in two graphs of the table;
//  - routing: each file is in the graph of the innermost folder of the table
//    that holds it (the rule the brief gives the agents);
//  - repositories inside: one the table says is "not indexed" has no file in
//    any graph, one it says is "in X" has its files in X;
//  - cross-repo links: how many CROSS_* edges each graph has (for reading).
// Exit code 1 when a file is in two graphs or in the wrong one.

const fs = require('fs');
const os = require('os');
const path = require('path');

/** @typedef {{ path: string, version: string, ok: boolean, source?: string }} FoundCbm */
/**
 * What this script uses of the CBM client (src/main/cbm-client.ts). `call`
 * answers with the tool's data, which each call site reads as the shape it
 * expects.
 * @typedef {{
 *   call(tool: 'query_graph', args: Record<string, unknown>, opts: { timeoutMs: number }): Promise<QueryResult>,
 *   call(tool: 'list_projects', args: { limit: number }): Promise<{ projects?: { name: string, root_path: string }[] }>,
 *   call(tool: 'get_graph_schema', args: { project: string }): Promise<{ edge_types?: EdgeType[] | { rows?: EdgeType[] } }>,
 *   stop(): void }} CbmClient
 */
/** @typedef {{ folder: string, name: string, note: string }} Graph */
/** @typedef {{ path: string, where: 'in' | 'own' | 'out' | 'unknown', graph: string | null }} RepoInside */
/** @typedef {Graph & { error?: string, root?: string, files?: number, cross?: number | null }} GraphReport */
/** @typedef {{ graphs: GraphReport[], duplicates: { file: string, graphs: string[] }[], misrouted: { file: string, in: string[], expected: string }[], modules: (RepoInside & { files: number, holders: string[], ok: boolean })[] }} Report */
/** @typedef {{ rows?: (unknown[] | Record<string, unknown>)[], next_cursor?: string | null }} QueryResult */
/** @typedef {Record<string | number, unknown>} EdgeType */

// The main-process modules are TypeScript: run on its own (`node scripts/...`),
// the script registers tsx for require(); under the tsx test runner it is there
// already (the run was started with it: --import, in NODE_OPTIONS or the arguments).
const tsxLoaded = /(^|[\s=/\\])tsx([\s/\\]|$)/.test([...process.execArgv, process.env.NODE_OPTIONS].join(' '));
if (!tsxLoaded) require('tsx/cjs/api').register();

// The two modules are TypeScript ending in `module.exports = api`, which a
// checked script cannot see through: they are typed here by what it uses.
/** @type {{ createCbmClient: (options: { locate: () => FoundCbm | null, cwd?: string, log?: { warn?: () => void, info?: () => void } }) => CbmClient }} */
const { createCbmClient } = require(path.join(__dirname, '..', 'src', 'main', 'cbm-client'));
/** @type {{ locateCbm: () => FoundCbm | null }} */
const cbmLocator = require(path.join(__dirname, '..', 'src', 'main', 'cbm-locator'));
/** @type {typeof import('../src/common/present')} */
const { present } = require(path.join(__dirname, '..', 'src', 'common', 'present'));

const SAMPLE = 5;

/** @param {string} folder */
function readBrief(folder) {
  for (const file of ['CLAUDE.md', 'AGENTS.md']) {
    try {
      return fs.readFileSync(path.join(folder, file), 'utf8');
    } catch {
      // Not there, or not to be read: the other name is tried.
    }
  }
  throw new Error(`No CLAUDE.md or AGENTS.md in ${folder}`);
}

// What ends a line, of which a cell of the table holds none.
const LINE_END = /[\n\r\u2028\u2029]/;

/**
 * A row of the table, "| `folder` note | graph |", or null for another line. The cells are cut as text: an
 * expression for the whole row would try every cut of a long line again.
 * @param {string} line
 * @returns {{ folder: string, note: string, where: string } | null}
 */
function tableRow(line) {
  const head = /^\|\s*`([^`]+)`/.exec(line);
  const rest = head ? line.slice(head[0].length).trimEnd() : '';
  if (!head || !rest.endsWith('|')) return null;
  const cells = rest.slice(0, -1);
  // The note ends at the first bar after which there is a graph on one line.
  for (let bar = cells.indexOf('|'); bar >= 0 && !LINE_END.test(cells.slice(0, bar)); bar = cells.indexOf('|', bar + 1)) {
    const cell = cells.slice(bar + 1);
    const where = cell.trim();
    if (/[^\n\r\u2028\u2029]/.test(cell) && !LINE_END.test(where)) return { folder: present(head[1], 'folder of a table row'), note: cells.slice(0, bar), where };
  }
  return null;
}

/**
 * What the table says of a repository inside another folder: where its files are.
 * @param {string} folder
 * @param {string} where the row's graph cell
 * @returns {RepoInside}
 */
function repositoryInside(folder, where) {
  const inName = /^in `([^`]+)`/.exec(where);
  if (inName) return { path: folder, where: 'in', graph: present(inName[1], 'graph of a repository inside') };
  const own = /^`([^`]+)` \(a graph of its own\)/.exec(where);
  if (own) return { path: folder, where: 'own', graph: present(own[1], 'graph of its own') };
  return { path: folder, where: /not indexed/.test(where) ? 'out' : 'unknown', graph: null };
}

/**
 * The table rows: graphs (folder → name) and repositories inside (path → where).
 * @param {string} text
 * @returns {{ graphs: Graph[], modules: RepoInside[] }}
 */
function parseTable(text) {
  const start = text.indexOf('## Code graph (codebase-memory-mcp)');
  if (start < 0) throw new Error('The brief has no "Code graph" section: is the code graph on for this project?');
  /** @type {Graph[]} */
  const graphs = [];
  /** @type {RepoInside[]} */
  const modules = [];
  for (const line of text.slice(start).split('\n')) {
    const row = tableRow(line);
    if (!row) continue;
    const { folder, note, where } = row;
    if (/\binside `/.test(note)) {
      modules.push(repositoryInside(folder, where));
    } else {
      const name = /^`([^`]+)`$/.exec(where)?.[1];
      if (name !== undefined) graphs.push({ folder, name, note: note.trim() });
    }
  }
  return { graphs, modules };
}

/**
 * @param {string} child
 * @param {string} parent
 */
function inside(child, parent) {
  const rel = path.relative(parent, child);
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
}

/**
 * @param {CbmClient} client
 * @param {string} project
 * @param {string} query
 */
async function allRows(client, project, query) {
  /** @type {unknown[][]} */
  const rows = [];
  /** @type {string | null} */
  let cursor = null;
  for (let page = 0; page < 200; page++) {
    /** @type {Record<string, unknown>} */
    const args = { project, query, max_rows: 5000, max_output_tokens: 1000000 };
    if (cursor) args.cursor = cursor;
    const r = await client.call('query_graph', args, { timeoutMs: 120000 });
    for (const row of r.rows || []) rows.push(Array.isArray(row) ? row : Object.values(row));
    cursor = r.next_cursor || null;
    if (!cursor || !(r.rows || []).length) break;
  }
  return rows;
}

/**
 * The edge types of a graph's schema, which gives them as a list or as the rows of a table.
 * @param {{ edge_types?: EdgeType[] | { rows?: EdgeType[] } }} schema
 * @returns {EdgeType[]}
 */
function edgeTypes({ edge_types: types }) {
  if (Array.isArray(types)) return types;
  return Array.isArray(types?.rows) ? types.rows : [];
}

/**
 * CROSS_* edges by type, from the schema (CBM's Cypher has no type() in WHERE); null when the schema cannot be read.
 * @param {CbmClient} client
 * @param {string} project
 */
async function countCrossLinks(client, project) {
  let /** @type {number | null} */ cross = null;
  try {
    const schema = await client.call('get_graph_schema', { project });
    cross = edgeTypes(schema)
      .filter((t) => String(t.type || t[0] || '').startsWith('CROSS_'))
      .reduce((n, t) => n + (Number(t.count ?? t[1]) || 0), 0);
  } catch {
    // A schema that cannot be read: how many links there are stays unknown.
  }
  return cross;
}

/**
 * Reads every graph of the table into the report, and notes which graphs hold each file.
 * @param {CbmClient} client
 * @param {Graph[]} graphs
 * @param {Report} report
 * @returns {Promise<Map<string, string[]>>} absolute file → [graph names]
 */
async function readGraphs(client, graphs, report) {
  const listed = (await client.call('list_projects', { limit: 500 })).projects || [];
  /** @type {Map<string, string[]>} */
  const owners = new Map();
  for (const g of graphs) {
    const entry = listed.find((p) => p.name === g.name);
    if (!entry) {
      report.graphs.push({ ...g, error: 'not in CBM' });
      continue;
    }
    const root = entry.root_path;
    const files = (await allRows(client, g.name, 'MATCH (f:File) RETURN f.file_path')).map((r) => path.join(root, String(r[0])));
    for (const f of files) owners.set(f, [...(owners.get(f) || []), g.name]);
    const cross = await countCrossLinks(client, g.name);
    report.graphs.push({ ...g, root, files: files.length, cross });
  }
  return owners;
}

/**
 * The files in two graphs, and those in another graph than the brief's rule says.
 * @param {Graph[]} graphs
 * @param {Map<string, string[]>} owners
 * @param {Report} report
 */
function checkRouting(graphs, owners, report) {
  const folders = graphs.map((g) => ({ ...g, real: path.resolve(g.folder) }));
  for (const [file, names] of owners) {
    if (names.length > 1) report.duplicates.push({ file, graphs: names });
    // The innermost folder of the table that holds the file.
    /** @type {(Graph & { real: string }) | null} */
    let best = null;
    for (const f of folders) if (inside(file, f.real) && (!best || inside(f.real, best.real))) best = f;
    if (best && !names.includes(best.name)) report.misrouted.push({ file, in: names, expected: best.name });
  }
}

/**
 * Whether the files a repository inside has, and the graphs that hold them, are what its row says.
 * @param {RepoInside} m
 * @param {number} count
 * @param {Set<string>} holders
 */
function fits(m, count, holders) {
  if (m.where === 'out') return count === 0;
  if (m.where === 'in') return holders.has(String(m.graph)) && holders.size === 1;
  return m.where !== 'own' || holders.size <= 1;
}

/**
 * Whether a repository inside is where the brief says.
 * @param {RepoInside} m
 * @param {Map<string, string[]>} owners
 */
function checkModule(m, owners) {
  /** @type {Set<string>} */
  const holders = new Set();
  let count = 0;
  for (const [file, names] of owners)
    if (inside(file, m.path)) {
      count += 1;
      names.forEach((n) => holders.add(n));
    }
  return { ...m, files: count, holders: [...holders], ok: fits(m, count, holders) };
}

/** @param {Report} report */
function printShared(report) {
  const shared = report.duplicates.length ? `${report.duplicates.length} files in two graphs or more` : 'yes';
  console.log(`\nOne file, one graph: ${shared}`);
  for (const d of report.duplicates.slice(0, SAMPLE)) console.log(`  ${d.file}: ${d.graphs.join(', ')}`);
  const routing = report.misrouted.length ? `${report.misrouted.length} files in another graph` : 'every file where the brief says';
  console.log(`Routing (innermost folder of the table): ${routing}`);
  for (const d of report.misrouted.slice(0, SAMPLE)) console.log(`  ${d.file}: in ${d.in.join(', ')}, the brief says ${d.expected}`);
}

/**
 * What the report says of one graph.
 * @param {GraphReport} g
 */
function graphSummary(g) {
  if (g.error) return g.error;
  const links = g.cross != null ? `, ${g.cross} cross-repo links` : '';
  return `${g.files} files${links}`;
}

/**
 * @param {Report} report
 * @param {number} graphCount
 * @param {number} moduleCount
 */
function printReport(report, graphCount, moduleCount) {
  console.log(`Brief: ${graphCount} graphs, ${moduleCount} repositories inside\n`);
  for (const g of report.graphs) console.log(`  ${g.name.padEnd(40)} ${graphSummary(g)}  ${g.folder}`);
  printShared(report);
  if (report.modules.length) console.log('Repositories inside:');
  for (const m of report.modules) {
    const graph = m.graph ? ` (${m.graph})` : '';
    console.log(`  ${m.ok ? 'ok ' : 'BAD'} ${m.path}: the brief says ${m.where}${graph}; ${m.files} files in ${m.holders.join(', ') || 'no graph'}`);
  }
}

/** @param {Report} report a file in two graphs or in the wrong one, or a repository inside that is not where the brief says */
function isBad(report) {
  return report.duplicates.length || report.misrouted.length || report.modules.some((m) => !m.ok);
}

/** @param {string[]} [args] the command line after the script's name */
async function main(args = process.argv.slice(2)) {
  const folder = args[0] ? path.resolve(args[0]) : null;
  if (!folder) {
    console.error('Usage: node scripts/knowledge-routing-check.js <project folder>');
    process.exit(2);
  }
  const { graphs, modules } = parseTable(readBrief(folder));
  const found = cbmLocator.locateCbm();
  if (!found || !found.ok) throw new Error('No codebase-memory-mcp recent enough on this computer');
  // Started in the home folder, which CBM never indexes: this check makes no graph.
  const client = createCbmClient({ locate: () => found, cwd: os.homedir(), log: { warn() {}, info() {} } });
  try {
    /** @type {Report} */
    const report = { graphs: [], duplicates: [], misrouted: [], modules: [] };
    const owners = await readGraphs(client, graphs, report);
    checkRouting(graphs, owners, report);
    for (const m of modules) report.modules.push(checkModule(m, owners));

    printReport(report, graphs.length, modules.length);
    if (process.env.ROUTING_JSON) fs.writeFileSync(process.env.ROUTING_JSON, JSON.stringify(report, null, 2));
    process.exitCode = isBad(report) ? 1 : 0;
  } finally {
    client.stop();
  }
}

if (require.main === module) {
  main().catch((/** @type {Error} */ err) => {
    console.error(err.message);
    process.exit(2);
  });
}

module.exports = { parseTable, readBrief, inside, allRows, main };
