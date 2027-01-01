// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// knowledge-words.ts — what the Node Knowledge views say of a folder's graph, its architecture, the repositories inside
// it and the Lens.
//
// Shared by the desktop app and the terminal: no DOM, no Node.
import { ago } from './knowledge-model';
import type { IndexSummary, KnowledgeModule } from './knowledge-model';

const counted = (n: number): string => (n || 0).toLocaleString('en-US');

/** The size of a graph, and when it was read. */
function graphSize(sum: Pick<IndexSummary, 'nodes' | 'edges' | 'indexedAt'>, now?: number): string {
  const when = sum.indexedAt ? ` · indexed ${ago(sum.indexedAt, now)}` : '';
  return `${counted(sum.nodes)} nodes · ${counted(sum.edges)} links${when}`;
}

/** What was left out of a graph or read in part, in one line: empty when nothing was. */
function gapLine(gaps: IndexSummary['gaps']): string {
  const files = gaps.files ? `${counted(gaps.files)} files left out` : '';
  const between = gaps.files ? ' · ' : '';
  const partial = gaps.partial ? `${between}${counted(gaps.partial)} read in part` : '';
  const unusable = gaps.unusable ? ` · ${counted(gaps.unusable)} unreadable` : '';
  return `${files}${partial}${unusable}`;
}

/** What the last link across repositories found, when one ran. */
function crossLine(cross: IndexSummary['crossRepo']): string {
  if (cross.status !== 'ran') return '';
  const targets = cross.targets.length ? cross.targets.join(', ') : 'nothing';
  return `Linked with ${targets} · ${counted(cross.edges)} cross-repo calls`;
}

/** What is said of the other graphs of folders inside this one: empty when there are none. */
function innerLine(count: number | undefined): string {
  if (!count) return '';
  return `${counted(count)} other graph${count === 1 ? '' : 's'} of folders inside it repeat${count === 1 ? 's' : ''} part of this one`;
}

/** What a repository's row says after where its code is: the gaps flagged in it, or the name of its own graph. */
function moduleExtra(m: Pick<KnowledgeModule, 'state' | 'gaps' | 'graph'>): string {
  if (m.state === 'in' && m.gaps) return ` · ${counted(m.gaps)} gap${m.gaps === 1 ? '' : 's'} flagged`;
  return m.state === 'own' && m.graph ? ` · ${m.graph}` : '';
}

const ARCH_HINTS: Readonly<Record<string, string>> = {
  languages: 'Files per language',
  packages: 'Packages by size, with the calls into and out of them',
  entry_points: 'Where the program starts',
  hotspots: 'The most called code: a change here reaches far',
  routes: 'HTTP routes and their handlers',
  layers: 'How the code splits into layers',
  boundaries: 'Calls between packages',
  clusters: 'Groups of code that call each other most',
};

const COLUMN_LABELS: Readonly<Record<string, string>> = { qn: 'symbol', fan_in: 'called by', fan_out: 'calls out', top_nodes: 'main symbols' };

const LENS_WARNING = 'The Lens has no login: any program on this computer can open it, and through it read every indexed project and start or delete indexes. It listens on 127.0.0.1 only; never publish its port through a tunnel.';

const LENS_ABOUT = "The Lens is codebase-memory-mcp's own view of the graph: a 3D map of the whole codebase (Galaxy), the architecture, the decision record, coverage and the daemon.";

const LENS_SILENT = "codebase-memory-mcp's daemon serves it, and reads this setting when it starts. The daemon is shared with your agents' sessions: it starts again, with the Lens, once they have all ended. Another program may also hold the port; change it in Settings › Node Knowledge.";

export { graphSize, gapLine, crossLine, innerLine, moduleExtra, ARCH_HINTS, COLUMN_LABELS, LENS_WARNING, LENS_ABOUT, LENS_SILENT };
