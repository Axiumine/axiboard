// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// graph-tools.ts: what a run may ask of the code graph (codebase-memory-mcp, CBM) through the factory's graph server
// (graph-server.ts), and how a call is checked before CBM sees it. Every CBM tool takes the `project` it reads as a free argument,
// and nothing in CBM limits it to one: the server sets it itself, to the graph of the run's own job, so a caller may never name it.
//
// An allowlist, never a denylist: a tool that is not here is not offered (index_repository, delete_project, manage_adr,
// ingest_traces, list_projects, compare_graphs, detect_changes, index_status), and of a tool offered only the arguments named
// here are passed on, so an argument a newer CBM adds reaches nobody. What was checked with the real CBM 0.13 (a graph of a
// throwaway repository beside the one of another): with `project` set, get_code_snippet, search_code, search_graph, trace_path,
// query_graph (read only, one project's own database) and the others cannot find a symbol, a file or a row of another project;
// a path outside the repository (`..`, an absolute path) is refused by CBM for get_file_outline and found "outside the project"
// by check_index_coverage; a project that is not there gets an answer that lists every project (`available_projects`), which
// the server never passes on. What is checked here besides: the type and the size of each value, no path that leaves the
// repository, trace_path in its modes that stay in the graph, and no edge of a cross-repository link (CROSS_*), no property that names the other project (target_project, target_function, target_file),
// and no answer of query_graph that holds one (a query that returns a whole edge can carry them without naming them).
import { isList } from '../../common/unknown-values';

type Dict = Record<string, unknown>;

/** What a tool takes: the arguments passed on, those that hold a path of the repository, and those that may not name a cross-repository link. */
interface ToolRule {
  args: string[];
  /** Repository-relative paths and globs: never absolute, never `..`. */
  paths?: string[];
  /** Values that may not name a CROSS_* edge (a link to the graph of another folder). */
  noCross?: string[];
  /** Arguments that take only some of the values CBM lists. */
  only?: Record<string, string[]>;
}

const PAGING = ['limit', 'offset', 'max_output_tokens'];

const RULES: Record<string, ToolRule | undefined> = {
  search_graph: {
    args: [
      'query', 'label', 'name_pattern', 'qn_pattern', 'file_pattern', 'relationship', 'min_degree', 'max_degree', 'exclude_entry_points',
      'include_connected', 'semantic_query', 'semantic_limit', 'semantic_offset', 'fields', 'detail', ...PAGING,
    ],
    paths: ['file_pattern'],
  },
  trace_path: {
    args: ['function_name', 'direction', 'depth', 'mode', 'include_overrides', 'parameter_name', 'edge_types', 'risk_labels', 'include_tests', 'include_evidence', 'limit', 'max_output_tokens'],
    noCross: ['edge_types'],
    only: { mode: ['calls', 'data_flow'] },
  },
  get_architecture: { args: ['path', 'aspects', 'entry_node_id', 'target_node_id', 'include_behavior_evidence'], paths: ['path'] },
  get_file_outline: { args: ['file_path', 'labels', 'limit', 'offset'], paths: ['file_path'] },
  check_index_coverage: { args: ['paths', 'path_limit', 'path_offset', 'scopes', 'scope_limit', 'scope_offset'], paths: ['paths', 'scopes'] },
  get_code_snippet: {
    args: ['qualified_name', 'include_neighbors', 'source_mode', 'member_limit', 'member_offset', 'start_line', 'max_lines', 'max_output_tokens'],
  },
  search_code: {
    args: [
      'pattern', 'file_pattern', 'path_filter', 'mode', 'context', 'regex', 'limit', 'result_limit', 'result_offset', 'raw_limit', 'raw_offset',
      'directory_limit', 'directory_offset', 'match_limit', 'source_max_lines', 'max_output_tokens',
    ],
    paths: ['file_pattern'],
  },
  query_graph: { args: ['query', 'graph', 'max_rows', 'offset', 'max_output_tokens'], noCross: ['query'] },
  get_graph_schema: { args: ['limit', 'offset'] },
};

/** The tools a run is offered, in the order the prompt lists them. */
const GRAPH_TOOL_NAMES = Object.keys(RULES);

const MAX_TEXT = 4000;
const MAX_ITEMS = 50;
const MAX_NUMBER = 10_000;
/** The ids of nodes (search_graph's detail:ids gives them) go up to what a graph holds: CBM sets no maximum, and a real graph has over a hundred thousand. */
const MAX_NODE_ID = 2_147_483_647;
const NODE_ID_ARGS: readonly string[] = ['entry_node_id', 'target_node_id'];
/** The most a tool is asked to answer, in CBM's tokens (the server cuts the text itself too). */
const MAX_OUTPUT_TOKENS = 8000;
/** The edge types of a link to another repository, and the properties CBM stores on an edge of any type that name the other project. */
const CROSS_LINK = /cross_|target_(project|function|file)/i;
/** A property of such an edge as it stands in an answer, as a JSON key (escaped when the answer is a text of JSON). */
const LINK_PROPERTY = /\\?"target_(project|function|file)\\?"\s*:/;

/** Whether the answer of a tool carries the properties of a link to another repository: a query that returns an edge can hold them without naming them. */
const namesOtherProject = (tool: string, answer: string): boolean => tool === 'query_graph' && LINK_PROPERTY.test(answer);

const isDict = (value: unknown): value is Dict => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether a path or glob leaves the repository: absolute, from the home folder, with a drive, or with a `..` step. */
function leavesRepository(value: string): boolean {
  return /^([/\\~]|[A-Za-z]:)/.test(value) || /(^|[/\\])\.\.([/\\]|$)/.test(value);
}

const isText = (value: unknown): value is string => typeof value === 'string' && value.length <= MAX_TEXT && !value.includes('\0');

const isWhole = (value: unknown, max: number): boolean => typeof value === 'number' && Number.isInteger(value) && value >= 0 && value <= max;

/** What CBM's types come to here: the problem with a value, or null. */
const TYPE_CHECKS: Record<string, (value: unknown, max: number) => string | null> = {
  string: (value) => (isText(value) ? null : 'must be a text of at most 4000 characters'),
  integer: (value, max) => (isWhole(value, max) ? null : `must be a whole number from 0 to ${max}`),
  boolean: (value) => (typeof value === 'boolean' ? null : 'must be true or false'),
  array: (value) => (isList(value) && value.length <= MAX_ITEMS && value.every(isText) ? null : 'must be a list of at most 50 short texts'),
};

/** Why a value does not fit the type CBM declares for its argument, or null. */
function typeProblem(value: unknown, declared: unknown, name: string): string | null {
  const check = typeof declared === 'string' ? TYPE_CHECKS[declared] : undefined;
  if (check === undefined) return 'is not offered';
  const max = NODE_ID_ARGS.includes(name) ? MAX_NODE_ID : MAX_NUMBER;
  return check(value, max);
}

/** Why a value is not one CBM lists for an argument that has a list (an enum), or null. */
function enumProblem(value: unknown, prop: Dict, only: string[] | undefined): string | null {
  const listed = isList(prop.enum) ? prop.enum : null;
  const allowed = only ?? listed;
  return allowed === null || (typeof value === 'string' && allowed.includes(value)) ? null : `must be one of ${allowed.join(', ')}`;
}

const textsOf = (value: unknown): string[] => (Array.isArray(value) ? (value as string[]) : [String(value)]);

/** Why an argument may not be passed, or null. */
function problemWith(name: string, value: unknown, prop: Dict, rule: ToolRule): string | null {
  const problem = typeProblem(value, prop.type, name) ?? enumProblem(value, prop, rule.only?.[name]);
  if (problem !== null) return problem;
  if (rule.paths?.includes(name) && textsOf(value).some(leavesRepository)) return 'must be a path inside the repository, without ".." and not absolute';
  if (rule.noCross?.includes(name) && textsOf(value).some((text) => CROSS_LINK.test(text))) return 'may not name a link to another repository (CROSS_*, target_project)';
  return null;
}

const NAMES_A_PROJECT = 'Do not pass "project": this code graph is bound to the repository of the run, and a call that names a project is refused.';

/** Why one argument may not be passed, in words for the run, or null. */
function argumentError(tool: string, rule: ToolRule, argument: [string, unknown], prop: unknown): string | null {
  const [name, value] = argument;
  if (name === 'project') return NAMES_A_PROJECT;
  if (!rule.args.includes(name) || !isDict(prop)) return `The argument "${name}" of ${tool} is not offered.`;
  const problem = problemWith(name, value, prop, rule);
  return problem === null ? null : `The argument "${name}" ${problem}.`;
}

/** The arguments of a call, checked: only those the tool is offered with, none that names a project. `error` says why not. */
function checkArguments(tool: string, given: Dict, schema: Dict): { args: Dict } | { error: string } {
  const rule = RULES[tool];
  if (rule === undefined) return { error: `The tool ${tool} is not offered.` };
  const props = isDict(schema.properties) ? schema.properties : {};
  for (const argument of Object.entries(given)) {
    const error = argumentError(tool, rule, argument, props[argument[0]]);
    if (error !== null) return { error };
  }
  const args: Dict = { ...given };
  if ('max_output_tokens' in props && rule.args.includes('max_output_tokens')) {
    args.max_output_tokens = Math.min(typeof args.max_output_tokens === 'number' ? args.max_output_tokens : MAX_OUTPUT_TOKENS, MAX_OUTPUT_TOKENS);
  }
  return { args };
}

/**
 * The tool as the run sees it: CBM's own description and schema, cut to the arguments it is offered with and without `project`
 * (the server sets it). A tool CBM does not list, or lists without an object schema, is not offered.
 */
function offeredTool(listed: unknown): (Dict & { name: string; inputSchema: Dict }) | null {
  if (!isDict(listed) || typeof listed.name !== 'string' || !isDict(listed.inputSchema)) return null;
  const rule = RULES[listed.name];
  const props = isDict(listed.inputSchema.properties) ? listed.inputSchema.properties : {};
  if (rule === undefined) return null;
  const kept = Object.fromEntries(Object.entries(props).filter(([name]) => rule.args.includes(name) && name !== 'project'));
  const needed = listed.inputSchema.required;
  const required = isList(needed) ? needed.filter((name) => typeof name === 'string' && name in kept) : [];
  const description = typeof listed.description === 'string' ? listed.description : '';
  return {
    name: listed.name,
    description: `Reads the code graph of this repository (no "project" argument). ${description}`.trim(),
    inputSchema: { type: 'object', properties: kept, required, additionalProperties: false },
  };
}

export { GRAPH_TOOL_NAMES, MAX_OUTPUT_TOKENS, checkArguments, namesOtherProject, offeredTool };
