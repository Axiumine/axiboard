// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge-hubs.ts — a folder's most called functions, as answers of query_graph: what the phone's code map draws and
// the terminal lists.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { asText } from './knowledge-symbols';

/** How many functions there are at most. */
const MAP_SIZE = 50;
const HUBS_QUERY = 'MATCH (a)-[:CALLS]->(b) RETURN b.qualified_name AS qn, b.name AS name, b.file_path AS file, COUNT(a) AS calls ORDER BY calls DESC LIMIT 200';
const TEST_FILE = /(^|\/)(tests?|testing|__tests__|__mocks__|fixtures)\/|\.(test|spec)\./;

type Hub = { qn: string; name: string; file: string; calls: number };

/** The rows of HUBS_QUERY, without what tests call. */
function hubs(rows: readonly unknown[][]): Hub[] {
  return rows
    .map(([qn, name, file, calls]) => ({ qn: asText(qn ?? ''), name: asText(name ?? ''), file: asText(file ?? ''), calls: Number(calls) || 0 }))
    .filter((hub) => hub.qn && !TEST_FILE.test(hub.file))
    .slice(0, MAP_SIZE);
}

export { MAP_SIZE, HUBS_QUERY, hubs };
export type { Hub };
