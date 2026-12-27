// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists the Node Knowledge tab offers to choose from (part of knowledge-model.ts).
import type { Choice } from './knowledge-types';

const VIEWS: readonly Choice[] = Object.freeze([
  { id: 'overview', label: 'Overview' },
  { id: 'search', label: 'Search' },
  { id: 'trace', label: 'Trace' },
  { id: 'impact', label: 'Impact' },
  { id: 'query', label: 'Query' },
  { id: 'adr', label: 'ADR' },
  { id: 'coverage', label: 'Coverage' },
  { id: 'compare', label: 'Compare' },
  { id: 'lens', label: 'Lens', desktopOnly: true },
  { id: 'settings', label: 'Settings' },
]);

const LENS_WORKSPACES: readonly Choice[] = Object.freeze([
  { id: 'galaxy', label: 'Galaxy' },
  { id: 'explore', label: 'Explore' },
  { id: 'architecture', label: 'Architecture' },
  { id: 'adr', label: 'ADR' },
  { id: 'coverage', label: 'Coverage' },
  { id: 'system', label: 'System' },
]);

const TRACE_MODES: readonly Choice[] = Object.freeze([
  { id: 'calls', label: 'Calls', hint: 'Who calls it and what it calls' },
  { id: 'data_flow', label: 'Data flow', hint: 'Where its values go' },
  { id: 'cross_service', label: 'Across services', hint: 'HTTP, gRPC and queue calls between services' },
  { id: 'topology', label: 'Topology', hint: 'From a route or a resource' },
  { id: 'deploy', label: 'Deploy', hint: 'What a CI job, script or Make rule deploys' },
  { id: 'run', label: 'Run', hint: 'From a service to the program it starts' },
]);

const INDEX_MODES: readonly Choice[] = Object.freeze([
  { id: 'full', label: 'Full', hint: 'Everything, with semantic links and docs' },
  { id: 'moderate', label: 'Moderate', hint: 'Code and calls, fewer extras' },
  { id: 'fast', label: 'Fast', hint: 'Structure and calls only' },
]);

const TOOL_PROFILES: readonly Choice[] = Object.freeze([
  { id: 'all', label: 'All tools' },
  { id: 'analysis', label: 'Analysis', hint: 'Read and analyse; no indexing or deleting' },
  { id: 'scout', label: 'Scout', hint: 'Search, trace and read code only' },
]);

const CYPHER_EXAMPLES: readonly { name: string; query: string }[] = Object.freeze([
  { name: 'What a function calls', query: "MATCH (f:Function)-[:CALLS]->(g) WHERE f.name = 'main' RETURN g.name, g.file_path LIMIT 50" },
  { name: 'Most called functions', query: 'MATCH (f)-[:CALLS]->(g:Function) RETURN g.name, g.file_path, count(f) AS callers ORDER BY callers DESC LIMIT 25' },
  { name: 'Functions nobody calls', query: 'MATCH (f:Function) WHERE NOT EXISTS { (f)<-[:CALLS]-() } RETURN f.name, f.file_path LIMIT 50' },
  { name: 'HTTP routes and handlers', query: 'MATCH (r:Route) OPTIONAL MATCH (h)-[:HANDLES]->(r) RETURN r.name, h.name, h.file_path LIMIT 100' },
  { name: 'Calls into other repositories', query: 'MATCH (a)-[r:CROSS_HTTP_CALLS]->(b) RETURN a.name, a.file_path, b.name, properties(r) LIMIT 50' },
  { name: 'Classes and what they inherit', query: 'MATCH (c:Class)-[:INHERITS]->(p) RETURN c.name, p.name, c.file_path LIMIT 50' },
  { name: 'Environment variables used', query: 'MATCH (n)-[:USAGE]->(e:EnvVar) RETURN e.name, count(n) AS uses ORDER BY uses DESC LIMIT 50' },
  { name: 'Files changed together', query: 'MATCH (a:File)-[r:FILE_CHANGES_WITH]->(b:File) RETURN a.file_path, b.file_path, properties(r) LIMIT 50' },
  { name: 'Tests of a function', query: "MATCH (t)-[:TESTS]->(f:Function) WHERE f.name = 'main' RETURN t.name, t.file_path" },
]);

export { VIEWS, LENS_WORKSPACES, TRACE_MODES, INDEX_MODES, TOOL_PROFILES, CYPHER_EXAMPLES };
