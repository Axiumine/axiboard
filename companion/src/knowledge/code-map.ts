// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The map of a folder's code graph, drawn from answers of query_graph: its most called functions and the calls between them.

/** How many functions the map draws. */
export const MAP_SIZE = 50;
export const HUBS_QUERY = 'MATCH (a)-[:CALLS]->(b) RETURN b.qualified_name AS qn, b.name AS name, b.file_path AS file, COUNT(a) AS calls ORDER BY calls DESC LIMIT 200';
const TEST_FILE = /(^|\/)(tests?|testing|__tests__|__mocks__|fixtures)\/|\.(test|spec)\./;

export type Hub = { qn: string; name: string; file: string; calls: number };
export type MapNode = Hub & { x: number; y: number };
export type MapEdge = { from: number; to: number };

/** The rows of HUBS_QUERY, without what tests call. */
export function hubs(rows: unknown[][]): Hub[] {
  return rows
    .map(([qn, name, file, calls]) => ({ qn: String(qn ?? ''), name: String(name ?? ''), file: String(file ?? ''), calls: Number(calls) || 0 }))
    .filter((hub) => hub.qn && !TEST_FILE.test(hub.file))
    .slice(0, MAP_SIZE);
}

export function edgesQuery(nodes: Hub[]): string {
  const list = JSON.stringify(nodes.map((node) => node.qn));
  return `MATCH (a)-[:CALLS]->(b) WHERE a.qualified_name IN ${list} AND b.qualified_name IN ${list} RETURN a.qualified_name AS a, b.qualified_name AS b LIMIT 500`;
}

export function edges(nodes: Hub[], rows: unknown[][]): MapEdge[] {
  const at = new Map(nodes.map((node, i) => [node.qn, i]));
  return rows.flatMap(([a, b]) => {
    const from = at.get(String(a));
    const to = at.get(String(b));
    return from === undefined || to === undefined || from === to ? [] : [{ from, to }];
  });
}

/** A force layout in a square of `size`: functions push each other apart and calls pull them together. Always the same for the same graph. */
export function layout(nodes: Hub[], links: MapEdge[], size: number): MapNode[] {
  const centre = size / 2;
  const placed = nodes.map((node, i) => {
    const angle = i * 2.4;
    const radius = (centre * 0.85 * Math.sqrt(i + 1)) / Math.sqrt(nodes.length || 1);
    return { ...node, x: centre + radius * Math.cos(angle), y: centre + radius * Math.sin(angle) };
  });
  const ideal = size / Math.sqrt(nodes.length || 1);
  for (let step = 0; step < 200; step++) {
    const moves = placed.map((node) => ({ x: (centre - node.x) * 0.02, y: (centre - node.y) * 0.02 }));
    const pull = (i: number, j: number, force: (distance: number) => number) => {
      const dx = placed[j].x - placed[i].x;
      const dy = placed[j].y - placed[i].y;
      const distance = Math.max(Math.hypot(dx, dy), 1);
      const f = force(distance) / distance;
      moves[i].x += dx * f;
      moves[i].y += dy * f;
      moves[j].x -= dx * f;
      moves[j].y -= dy * f;
    };
    placed.forEach((_, i) => {
      for (let j = i + 1; j < placed.length; j++) pull(i, j, (d) => -(ideal * ideal) / d);
    });
    for (const { from, to } of links) pull(from, to, (d) => (d * d) / ideal / 3);
    const limit = ideal * (1 - step / 200);
    placed.forEach((node, i) => {
      const length = Math.max(Math.hypot(moves[i].x, moves[i].y), 1);
      const by = Math.min(length, limit) / length;
      node.x = Math.min(size - 50, Math.max(50, node.x + moves[i].x * by));
      node.y = Math.min(size - 30, Math.max(30, node.y + moves[i].y * by));
    });
  }
  return placed;
}
