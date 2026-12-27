// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// graph-tools.ts: what a run may ask of the code graph, and how a call is checked before CBM sees it. The schemas below are cut
// from CBM 0.13's tools/list.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { GRAPH_TOOL_NAMES, MAX_OUTPUT_TOKENS, checkArguments, offeredTool } = require(srcPaths.file('factory/graph-tools'));

const str = { type: 'string' };
const int = { type: 'integer' };
const list = { type: 'array' };
const SCHEMAS = {
  search_graph: { project: str, query: str, label: str, name_pattern: str, file_pattern: str, kind: str, limit: int, offset: int, max_output_tokens: int, format: { type: 'string', enum: ['tree', 'json'] }, semantic_query: list, exclude_entry_points: { type: 'boolean' } },
  trace_path: { function_name: str, project: str, direction: { type: 'string', enum: ['inbound', 'outbound', 'both'] }, mode: { type: 'string', enum: ['calls', 'data_flow', 'cross_service', 'topology'] }, edge_types: list, cursor: str, limit: int, max_output_tokens: int },
  get_architecture: { project: str, path: str, aspects: list, entry_node_id: int, expected_generation: str },
  get_file_outline: { project: str, file_path: str, labels: list, limit: int },
  check_index_coverage: { project: str, paths: list, scopes: list },
  get_code_snippet: { qualified_name: str, project: str, source_mode: { type: 'string', enum: ['auto', 'full', 'outline'] }, max_output_tokens: int },
  search_code: { pattern: str, project: str, file_pattern: str, path_filter: str, regex: { type: 'boolean' }, debug: { type: 'boolean' }, max_output_tokens: int },
  query_graph: { query: str, project: str, graph: { type: 'string', enum: ['code', 'missed'] }, max_rows: int, cursor: str, max_output_tokens: int },
  get_graph_schema: { project: str, limit: int, diagnostics: str },
};
const schemaOf = (tool) => ({ type: 'object', properties: SCHEMAS[tool], required: ['project'] });
const check = (tool, args) => checkArguments(tool, args, schemaOf(tool));

test('the tools offered all read: nothing that indexes, deletes, edits, lists every project or reads two of them', () => {
  assert.deepEqual(GRAPH_TOOL_NAMES, ['search_graph', 'trace_path', 'get_architecture', 'get_file_outline', 'check_index_coverage', 'get_code_snippet', 'search_code', 'query_graph', 'get_graph_schema']);
  for (const tool of ['index_repository', 'delete_project', 'manage_adr', 'ingest_traces', 'list_projects', 'compare_graphs', 'detect_changes', 'index_status']) {
    assert.ok(!GRAPH_TOOL_NAMES.includes(tool), tool);
    assert.deepEqual(checkArguments(tool, {}, { properties: {} }), { error: `The tool ${tool} is not offered.` });
  }
});

test('a call that names a project is refused, whatever the project is', () => {
  for (const tool of GRAPH_TOOL_NAMES) {
    for (const project of ['another-project', '', 'the-own-one', null]) {
      const answer = check(tool, { project });
      assert.match(answer.error, /Do not pass "project"/, `${tool} ${project}`);
    }
  }
});

test('an argument the tool is not offered with is refused, also one CBM lists or a newer CBM may add', () => {
  assert.match(check('search_graph', { kind: 'Deployment' }).error, /"kind" of search_graph is not offered/);
  assert.match(check('search_graph', { format: 'tree' }).error, /"format" of search_graph is not offered/);
  assert.match(check('trace_path', { cursor: 'abc' }).error, /"cursor" of trace_path is not offered/);
  assert.match(check('query_graph', { cursor: 'abc' }).error, /"cursor" of query_graph is not offered/);
  assert.match(check('search_code', { debug: true }).error, /"debug" of search_code is not offered/);
  assert.match(check('get_architecture', { expected_generation: 'x' }).error, /not offered/);
  assert.match(check('get_graph_schema', { diagnostics: 'full' }).error, /not offered/);
  assert.match(check('search_graph', { brand_new_argument: 1 }).error, /"brand_new_argument" of search_graph is not offered/);
  // offered here, but the CBM of the computer does not know it
  assert.match(checkArguments('search_graph', { fields: ['x'] }, schemaOf('search_graph')).error, /"fields" of search_graph is not offered/);
  // a CBM that lists a tool with no arguments at all
  assert.match(checkArguments('search_graph', { query: 'x' }, {}).error, /"query" of search_graph is not offered/);
  assert.deepEqual(checkArguments('search_graph', {}, {}), { args: {} });
});

test('a node id is a whole number up to 2147483647: a real graph has far more than 10000 nodes, and the paging arguments keep their 10000', () => {
  const schema = { properties: { entry_node_id: { type: 'integer' }, target_node_id: { type: 'integer' }, limit: { type: 'integer' } } };
  for (const name of ['entry_node_id', 'target_node_id']) {
    assert.deepEqual(checkArguments('get_architecture', { [name]: 50000 }, schema).args[name], 50000);
    assert.deepEqual(checkArguments('get_architecture', { [name]: 2147483647 }, schema).args[name], 2147483647);
    for (const bad of [-1, 2147483648, 1.5, '7']) assert.match(checkArguments('get_architecture', { [name]: bad }, schema).error, /must be a whole number from 0 to 2147483647/, `${name} ${bad}`);
  }
  assert.match(check('search_graph', { limit: 10001 }).error, /from 0 to 10000/);
});

test('the values are checked by the type CBM declares: short texts, whole numbers up to 10000, booleans, lists of at most 50 texts', () => {
  assert.deepEqual(check('search_graph', { query: 'parse', limit: 20, exclude_entry_points: true, semantic_query: ['a', 'b'] }).args, {
    query: 'parse',
    limit: 20,
    exclude_entry_points: true,
    semantic_query: ['a', 'b'],
    max_output_tokens: MAX_OUTPUT_TOKENS,
  });
  assert.match(check('search_graph', { query: 5 }).error, /"query" must be a text/);
  assert.match(check('search_graph', { query: 'x'.repeat(4001) }).error, /"query" must be a text/);
  assert.match(check('search_graph', { query: 'a\0b' }).error, /"query" must be a text/);
  assert.match(check('search_graph', { limit: -1 }).error, /"limit" must be a whole number/);
  assert.match(check('search_graph', { limit: 10001 }).error, /"limit" must be a whole number/);
  assert.match(check('search_graph', { limit: 1.5 }).error, /"limit" must be a whole number/);
  assert.match(check('search_graph', { limit: '5' }).error, /"limit" must be a whole number/);
  assert.match(check('search_graph', { exclude_entry_points: 'yes' }).error, /"exclude_entry_points" must be true or false/);
  assert.match(check('search_graph', { semantic_query: 'a' }).error, /"semantic_query" must be a list/);
  assert.match(check('search_graph', { semantic_query: [1] }).error, /"semantic_query" must be a list/);
  assert.match(check('search_graph', { semantic_query: Array(51).fill('a') }).error, /"semantic_query" must be a list/);
  assert.match(checkArguments('search_graph', { query: 'x' }, { properties: { query: { type: 'object' } } }).error, /"query" is not offered/);
  assert.match(checkArguments('search_graph', { query: 'x' }, { properties: { query: {} } }).error, /"query" is not offered/);
});

test('a value that CBM lists (an enum) must be one of them', () => {
  assert.deepEqual(check('get_code_snippet', { qualified_name: 'a.b', source_mode: 'outline' }).args.source_mode, 'outline');
  assert.match(check('get_code_snippet', { qualified_name: 'a.b', source_mode: 'everything' }).error, /"source_mode" must be one of auto, full, outline/);
  assert.match(check('trace_path', { function_name: 'f', direction: 'sideways' }).error, /"direction" must be one of inbound, outbound, both/);
});

test('a path or a glob that leaves the repository is refused: absolute, from home, with a drive, or with ..', () => {
  const bad = ['/etc/hosts', '\\windows', '~/.ssh/id', 'C:/x', 'c:\\x', '../other', 'a/../../b', 'a/..', '..', 'a\\..\\b'];
  for (const value of bad) {
    assert.match(check('get_file_outline', { file_path: value }).error, /path inside the repository/, value);
    assert.match(check('get_architecture', { path: value }).error, /path inside the repository/, value);
    assert.match(check('search_code', { pattern: 'x', file_pattern: value }).error, /path inside the repository/, value);
    assert.match(check('search_graph', { file_pattern: value }).error, /path inside the repository/, value);
  }
  assert.match(check('check_index_coverage', { paths: ['src/a.ts', '/etc/hosts'] }).error, /"paths" must be a path inside the repository/);
  assert.match(check('check_index_coverage', { scopes: ['../x'] }).error, /"scopes"/);
  for (const value of ['src/a.ts', 'src/**/*.ts', '**/*.js', 'a..b/c', 'src/...']) {
    assert.deepEqual(check('get_file_outline', { file_path: value }).args.file_path, value);
  }
  // a regex is matched against the paths of the repository, so ".." in it names nothing outside
  assert.equal(check('search_code', { pattern: 'x', path_filter: '\\.\\./' }).args.path_filter, '\\.\\./');
});

test('trace_path stays in the graph: its modes calls and data_flow only, and no edge of a link to another repository', () => {
  assert.equal(check('trace_path', { function_name: 'f', mode: 'calls' }).args.mode, 'calls');
  assert.equal(check('trace_path', { function_name: 'f', mode: 'data_flow' }).args.mode, 'data_flow');
  for (const mode of ['cross_service', 'topology', 'deploy', 'run']) assert.match(check('trace_path', { function_name: 'f', mode }).error, /"mode" must be one of calls, data_flow/, mode);
  assert.match(check('trace_path', { function_name: 'f', edge_types: ['CALLS', 'CROSS_HTTP_CALLS'] }).error, /link to another repository/);
  assert.match(check('trace_path', { function_name: 'f', edge_types: ['cross_grpc_calls'] }).error, /link to another repository/);
  assert.deepEqual(check('trace_path', { function_name: 'f', edge_types: ['CALLS', 'USAGE'] }).args.edge_types, ['CALLS', 'USAGE']);
});

test('a Cypher query may not name a link to another repository', () => {
  assert.match(check('query_graph', { query: 'MATCH (a)-[r:CROSS_HTTP_CALLS]->(b) RETURN b.name' }).error, /link to another repository/);
  assert.match(check('query_graph', { query: 'MATCH (a)-[r:`cross_async_calls`]->(b) RETURN b' }).error, /link to another repository/);
  // the link is also stored as properties of an edge of any type: they name the other project, its function and its file
  for (const name of ['target_project', 'target_function', 'target_file', 'TARGET_PROJECT']) {
    const query = `MATCH (a)-[r]->(b) WHERE r.${name} IS NOT NULL RETURN a.name, r.${name} LIMIT 3`;
    assert.match(check('query_graph', { query }).error, /link to another repository/, name);
  }
  assert.equal(check('query_graph', { query: 'MATCH (a)-[r]->(b) RETURN r.url_path LIMIT 3' }).args.query, 'MATCH (a)-[r]->(b) RETURN r.url_path LIMIT 3');
  assert.equal(check('query_graph', { query: 'MATCH (n:Function) RETURN n.name LIMIT 5', graph: 'code', max_rows: 10 }).args.graph, 'code');
  assert.match(check('query_graph', { query: 'MATCH (n) RETURN n', graph: 'other' }).error, /"graph" must be one of code, missed/);
});

test('the answer is never asked to be longer than the cap, and the cap is set when the call gives none', () => {
  assert.equal(check('search_graph', { query: 'a' }).args.max_output_tokens, MAX_OUTPUT_TOKENS);
  assert.equal(check('search_graph', { query: 'a', max_output_tokens: 100 }).args.max_output_tokens, 100);
  assert.equal(check('search_graph', { query: 'a', max_output_tokens: 10000 }).args.max_output_tokens, MAX_OUTPUT_TOKENS);
  // a tool that has no such argument is not given one
  assert.ok(!('max_output_tokens' in check('get_file_outline', { file_path: 'a.ts' }).args));
  assert.ok(!('max_output_tokens' in check('get_graph_schema', {}).args));
});

test("a tool as the run sees it: CBM's description and schema, without project and without the arguments that are not offered", () => {
  const listed = {
    name: 'search_graph',
    description: 'Find symbols.',
    inputSchema: { type: 'object', properties: SCHEMAS.search_graph, required: ['project', 'query', 'kind'] },
  };
  const tool = offeredTool(listed);
  assert.equal(tool.name, 'search_graph');
  assert.equal(tool.description, 'Reads the code graph of this repository (no "project" argument). Find symbols.');
  assert.deepEqual(Object.keys(tool.inputSchema.properties).sort(), ['exclude_entry_points', 'file_pattern', 'label', 'limit', 'max_output_tokens', 'name_pattern', 'offset', 'query', 'semantic_query']);
  assert.deepEqual(tool.inputSchema.required, ['query']);
  assert.equal(tool.inputSchema.additionalProperties, false);
  const bare = offeredTool({ name: 'get_graph_schema', inputSchema: { type: 'object' } });
  assert.equal(bare.description, 'Reads the code graph of this repository (no "project" argument).');
  assert.deepEqual(bare.inputSchema, { type: 'object', properties: {}, required: [], additionalProperties: false });
  assert.equal(offeredTool({ name: 'trace_path', description: 'd', inputSchema: { type: 'object', properties: SCHEMAS.trace_path } }).inputSchema.required.length, 0);
});

test('a tool CBM lists that is not offered, or lists in a shape that cannot be read, is left out', () => {
  assert.equal(offeredTool({ name: 'delete_project', description: 'd', inputSchema: { type: 'object', properties: { project: str } } }), null);
  assert.equal(offeredTool({ name: 'search_graph', description: 'd' }), null);
  assert.equal(offeredTool({ description: 'd', inputSchema: {} }), null);
  assert.equal(offeredTool('search_graph'), null);
  assert.equal(offeredTool(null), null);
});
