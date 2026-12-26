// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The actions of the widgets of the Node Knowledge tab: a symbol in its Search view, and a folder to index.
import type { Action } from '../../../../shared/src/overview/types';
import { fieldsOf } from '../../../common/unknown-values';
import { knShowSymbol, knState } from '../knowledge/state';
import { done, Gone, showTab, whileHere, type Handlers, type Run } from './action-run';
import { readSourcesAgain } from './use-sources';

/** The tab, on a view and on a folder when they are named; else as it was left. */
export function showKnowledge({ view, repoPath }: Extract<Action, { op: 'open-tab' }>, run: Run): Promise<boolean> {
  return showTab(run, 'knowledge', () => {
    const state = knState(run.project);
    if (view) state.view = view;
    if (repoPath) state.folder = repoPath;
  });
}

/** What a graph answers for a symbol it has not, and for a folder that has no graph any more. */
const NOT_THERE: ReadonlySet<unknown> = new Set(['not-indexed', 'cbm-tool-error']);

/** The tab opens on the symbol only when its graph still has it: the panel would say no more than that it is not there. */
async function openSymbol({ folder, name }: Extract<Action, { op: 'open-symbol' }>, run: Run): Promise<void> {
  const { project } = run;
  const answer = await whileHere(run, window.api.knowledgeQuery(project.id, folder, 'get_code_snippet', { qualified_name: name, source_mode: 'outline', max_lines: 1 }));
  if (NOT_THERE.has(fieldsOf(answer).code)) throw new Gone('This function is no longer in the code graph.');
  done(answer, 'codebase-memory-mcp did not answer.');
  if (await showTab(run, 'knowledge')) knShowSymbol(project, folder, name);
}

export const KNOWLEDGE_ACTIONS = {
  'open-symbol': openSymbol,
  // A folder that is being indexed is not indexed twice: the main process gives the job that runs.
  'index-folder': async ({ folder }, { project }) => {
    done(await window.api.knowledgeIndex(project.id, folder, {}), 'Indexing did not start.');
    await readSourcesAgain(project.id, ['graphs']);
  },
} satisfies Partial<Handlers>;
