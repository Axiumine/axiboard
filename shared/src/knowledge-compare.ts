// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What differs between two graphs of codebase-memory-mcp (part of
// knowledge-model.ts). No DOM, no Node.
import { asList, asRecord, asText, shortName, symbol, textOrNull } from './knowledge-symbols';
import type { Raw } from './knowledge-symbols';
import type { Comparison, KnowledgeSymbol } from './knowledge-types';

function withoutProject(qn: unknown, project: string): string {
  const text = asText(qn || '');
  if (project && text === project) return '';
  if (project && text.startsWith(project + '.')) return text.slice(project.length + 1);
  return text;
}

/**
 * compare_graphs between two CBM projects. Its identities carry each
 * project's name, so two projects differ everywhere: the names are taken off
 * and what is left on both sides is dropped. When CBM cut its lists short
 * the result is partial.
 */
function compareModel(result: unknown): Comparison {
  const r = asRecord(result);
  const base = asRecord(r.base),
    target = asRecord(r.target);
  const nodes = asRecord(r.nodes),
    edges = asRecord(r.edges);
  const baseName = asText(base.project || ''),
    targetName = asText(target.project || '');
  const end = (e: Raw, side: 'source' | 'target', project: string) => withoutProject(asRecord(e[side]).qualified_name, project);
  const nodeKey = (n: Raw, project: string) => `${asText(n.label || '')}|${withoutProject(n.qualified_name, project)}`;
  const edgeKey = (e: Raw, project: string) => `${asText(e.type || '')}|${end(e, 'source', project)}|${end(e, 'target', project)}`;
  const list = (block: unknown): Raw[] => asList(asRecord(block).items).map(asRecord);
  const nodesAdded = list(nodes.added);
  const nodesRemoved = list(nodes.removed);
  const edgesAdded = list(edges.added);
  const edgesRemoved = list(edges.removed);
  const removedNodeKeys = new Set(nodesRemoved.map((n) => nodeKey(n, baseName)));
  const addedNodeKeys = new Set(nodesAdded.map((n) => nodeKey(n, targetName)));
  const removedEdgeKeys = new Set(edgesRemoved.map((e) => edgeKey(e, baseName)));
  const addedEdgeKeys = new Set(edgesAdded.map((e) => edgeKey(e, targetName)));
  const node = (n: Raw, project: string): KnowledgeSymbol => ({ ...symbol({ qn: withoutProject(n.qualified_name, project) || project, label: n.label, file: n.file_path === '{}' ? null : n.file_path }) });
  const edge = (e: Raw, project: string) => ({ type: textOrNull(e.type), from: shortName(end(e, 'source', project)), to: shortName(end(e, 'target', project)), fromFile: asRecord(e.source).file_path === '{}' ? null : textOrNull(asRecord(e.source).file_path) });
  const isStructural = (n: Raw) => n.label === 'Project' || n.label === 'Branch';
  const partial = [nodes.added, nodes.removed, edges.added, edges.removed].some((b) => asRecord(b).truncated);
  return {
    base: { project: baseName, nodes: Number(base.node_count) || 0, edges: Number(base.edge_count) || 0, generation: textOrNull(base.generation) },
    target: { project: targetName, nodes: Number(target.node_count) || 0, edges: Number(target.edge_count) || 0, generation: textOrNull(target.generation) },
    addedNodes: nodesAdded.filter((n) => !isStructural(n) && !removedNodeKeys.has(nodeKey(n, targetName))).map((n) => node(n, targetName)),
    removedNodes: nodesRemoved.filter((n) => !isStructural(n) && !addedNodeKeys.has(nodeKey(n, baseName))).map((n) => node(n, baseName)),
    addedEdges: edgesAdded.filter((e) => !removedEdgeKeys.has(edgeKey(e, targetName)) && e.type !== 'HAS_BRANCH').map((e) => edge(e, targetName)),
    removedEdges: edgesRemoved.filter((e) => !addedEdgeKeys.has(edgeKey(e, baseName)) && e.type !== 'HAS_BRANCH').map((e) => edge(e, baseName)),
    partial,
  };
}

export { compareModel };
