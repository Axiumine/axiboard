// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Knowledge tab's scenarios of search, the symbol panel, traces and impact, part of knowledge.fixtures.ts.

import type { Scenario } from './knowledge-steps';
import { ready, searchFor, flush } from './knowledge-steps';
import type { Json } from './knowledge-status';
import { SEARCH_PAGE_1, SEMANTIC, SEARCH_COLS, AMBIGUOUS, SNIPPET, TRACE, TRACE_NOTHING, IMPACT_NONE } from './knowledge-answers';

export const SEARCH_SCENARIOS: Record<string, Scenario> = {
  // --- Search ---
  'search-symbols': {
    async run(d) {
      await ready(d, 'search');
      d.snap('empty');
      await searchFor(d, 'parse config');
      d.snap('results');
      await d.click('[data-kn-act="more"]');
      await flush(d);
      d.snap('more');
    },
  },
  'search-symbols-options': {
    async run(d) {
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'settings');
      await d.change('[data-kn-field="label"]', 'Function');
      await d.toggle('[data-kn-field="meaning"]');
      await d.input('[data-kn-field="namePattern"]', '^read');
      await d.input('[data-kn-field="filePattern"]', 'src/**/*.ts');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('with-options');
    },
  },
  'search-semantic-results': {
    async run(d) {
      d.tool('search_graph', (args: Json) => ({ ...SEARCH_PAGE_1, ...(args.semantic_query ? { semantic: SEMANTIC } : {}) }));
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'read settings');
      await d.toggle('[data-kn-field="meaning"]');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('semantic');
      await d.click('[data-kn-result="s0"]');
      await flush(d);
      d.snap('semantic-symbol');
    },
  },
  'search-code': {
    async run(d) {
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'parse_config');
      await d.click('[data-kn-kind="code"]');
      await flush(d);
      d.snap('code-mode-ran-at-once');
      await d.toggle('[data-kn-field="regex"]');
      await d.input('[data-kn-field="filePattern"]', 'src/*.ts');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('regex-and-files');
      await d.click('[data-kn-act="more"]');
      await flush(d);
      d.snap('more');
      await d.click('[data-kn-raw="0"]');
      await flush(d);
      d.snap('raw-opened-in-files');
    },
  },
  'search-code-then-symbols': {
    async run(d) {
      await ready(d, 'search');
      await d.click('[data-kn-kind="code"]');
      await d.click('[data-kn-kind="code"]');
      d.snap('code-empty');
      await d.click('[data-kn-kind="symbols"]');
      await flush(d);
      d.snap('symbols-empty');
    },
  },
  'search-nothing-and-errors': {
    async run(d) {
      d.tool('search_graph', (args: Json) => (args.query === 'bad' ? { error: 'The search could not run' } : { cols: SEARCH_COLS, rows: [], total: 0, has_more: false }));
      await ready(d, 'search');
      await searchFor(d, 'zzz');
      d.snap('nothing');
      await searchFor(d, 'bad');
      d.snap('error');
      await d.input('[data-kn-field="query"]', '   ');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('blank-query-clears');
    },
  },
  'search-code-nothing': {
    async run(d) {
      d.tool('search_code', { cols: ['qn', 'name', 'label', 'file', 'lines'], rows: [], raw_matches: { cols: ['file', 'line', 'content'], rows: [] }, total_results: 0, total_grep_matches: 0, has_more: false });
      await ready(d, 'search');
      await d.click('[data-kn-kind="code"]');
      await searchFor(d, 'nothing here');
      d.snap('nothing');
    },
  },
  'symbol-panel': {
    async run(d) {
      await ready(d, 'search');
      await searchFor(d, 'parse');
      await d.click('[data-kn-result="0"]');
      d.snap('loading');
      await flush(d);
      d.snap('symbol');
      await d.click('[data-kn-name="run"]');
      await flush(d);
      d.snap('caller-symbol');
      await d.click('[data-kn-outline="1"]');
      await flush(d);
      d.snap('outline-symbol');
      await d.click('[data-kn-act="trace-symbol"]');
      await flush(d);
      d.snap('traced');
    },
  },
  'symbol-panel-states': {
    async run(d) {
      d.tool('get_code_snippet', (args: Json) => {
        if (args.qualified_name === 'work-demo-app.src.config.parse_config') return AMBIGUOUS;
        return args.qualified_name === 'work-demo-app.src.config.ConfigLoader' ? { error: 'The symbol is gone' } : { ...SNIPPET, source_mode: 'outline', caller_names: [], callee_names: [] };
      });
      d.tool('get_file_outline', { error: 'No outline' });
      await ready(d, 'search');
      await searchFor(d, 'parse');
      await d.click('[data-kn-result="0"]');
      await flush(d);
      d.snap('ambiguous');
      await d.click('[data-kn-symbol] [data-kn-result="1"]');
      await flush(d);
      d.snap('picked-from-ambiguous');
      await d.click('[data-kn-result="1"]');
      await flush(d);
      d.snap('error');
      await d.click('[data-kn-result="2"]');
      await flush(d);
      d.snap('outline-source-and-no-outline');
      await d.click('[data-kn-act="close-symbol"]');
      await flush(d);
      d.snap('closed');
    },
  },
  'symbol-panel-out-of-folder-file': {
    async run(d) {
      d.tool('get_code_snippet', { ...SNIPPET, file_path: '/elsewhere/other.ts' });
      await ready(d, 'search');
      await searchFor(d, 'parse');
      await d.click('[data-kn-result="0"]');
      await flush(d);
      d.snap('symbol');
      await d.click('[data-kn-act="open-symbol"]');
      await flush(d);
      d.snap('open-refused');
    },
  },

  // --- Trace ---
  'trace-graph': {
    async run(d) {
      await ready(d, 'trace');
      d.snap('empty');
      await d.input('[data-kn-field="name"]', 'work-demo-app.src.config.parse_config');
      await d.submit('[data-kn-form]');
      d.snap('tracing');
      await flush(d);
      d.snap('graph');
      await d.click('[data-kn-node="c/work-demo-app.src.main.run"]');
      await flush(d);
      d.snap('expanded-caller');
      await d.click('[data-kn-node="e/work-demo-app.src.io.readFile"]');
      await flush(d);
      d.snap('expanded-callee-empty');
      await d.click('[data-kn-node="c/work-demo-app.src.load.load"]');
      await flush(d);
      d.snap('selected-load');
      await d.click('[data-kn-act="node-code"]');
      await flush(d);
      d.snap('read-code');
    },
  },
  'trace-graph-node-bar': {
    async run(d) {
      await ready(d, 'trace');
      await d.input('[data-kn-field="name"]', 'parse_config');
      await d.submit('[data-kn-form]');
      await flush(d);
      await d.click('[data-kn-node="root"]');
      d.snap('root-selected');
      await d.click('[data-kn-node="c/work-demo-app.src.load.load"]');
      d.snap('caller-selected');
      await d.click('[data-kn-act="node-trace"]');
      await flush(d);
      d.snap('trace-from-here');
    },
  },
  'trace-list-options': {
    async run(d) {
      await ready(d, 'trace');
      await d.input('[data-kn-field="name"]', 'parse_config');
      await d.submit('[data-kn-form]');
      await flush(d);
      await d.click('[data-kn-show="list"]');
      await flush(d);
      d.snap('list-ran-at-once');
      await d.change('[data-kn-field="direction"]', 'inbound');
      await d.change('[data-kn-field="mode"]', 'data_flow');
      await d.input('[data-kn-field="depth"]', '5');
      await d.toggle('[data-kn-field="tests"]');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('inbound-data-flow');
      await d.change('[data-kn-field="direction"]', 'outbound');
      await d.input('[data-kn-field="depth"]', '99');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('outbound-depth-capped');
      await d.click('[data-kn-trace="e0"]');
      await flush(d);
      d.snap('list-item-opens-symbol');
    },
  },
  'trace-ambiguous-error-and-blank': {
    async run(d) {
      d.tool('trace_path', (args: Json) => {
        if (args.function_name === 'parse') return AMBIGUOUS;
        return args.function_name === 'boom' ? { error: 'The trace failed' } : TRACE;
      });
      await ready(d, 'trace');
      await d.input('[data-kn-field="name"]', 'boom');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('error');
      await d.input('[data-kn-field="name"]', 'parse');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('ambiguous');
      await d.click('[data-kn-result="a1"]');
      await flush(d);
      d.snap('picked');
      await d.input('[data-kn-field="name"]', '  ');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('blank-name-draws-the-last-graph');
    },
  },
  'trace-raw-answer-in-list': {
    async run(d) {
      d.tool('trace_path', TRACE_NOTHING);
      await ready(d, 'trace');
      await d.click('[data-kn-show="list"]');
      await d.input('[data-kn-field="name"]', 'lonely');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('raw');
    },
  },
  'trace-show-switch': {
    async run(d) {
      await ready(d, 'trace');
      await d.click('[data-kn-show="list"]');
      d.snap('list-no-name');
      await d.input('[data-kn-field="name"]', 'parse_config');
      await d.click('[data-kn-show="graph"]');
      await flush(d);
      d.snap('typed-name-not-read-by-the-switch');
      await d.input('[data-kn-field="name"]', 'parse_config');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('graph-ran');
      await d.click('[data-kn-show="list"]');
      await flush(d);
      d.snap('list-ran-from-graph');
      await d.click('[data-kn-show="list"]');
      d.snap('same-click');
    },
  },
  'trace-import-traces': {
    async run(d) {
      await ready(d, 'trace');
      await d.click('[data-kn-act="import-traces"]');
      await flush(d);
      d.snap('imported');
      d.answer('knowledgeImportTracesFile', { sent: 1, skipped: 0, label: 'one-run' });
      await d.click('[data-kn-act="import-traces"]');
      await flush(d);
      d.snap('imported-one');
      d.answer('knowledgeImportTracesFile', { canceled: true });
      await d.click('[data-kn-act="import-traces"]');
      await flush(d);
      d.snap('canceled');
      d.answer('knowledgeImportTracesFile', { error: 'The file is not JSON' });
      await d.click('[data-kn-act="import-traces"]');
      await flush(d);
      d.snap('error');
    },
  },

  // --- Impact ---
  'impact-uncommitted': {
    async run(d) {
      await ready(d, 'impact');
      d.snap('empty');
      await d.submit('[data-kn-form]');
      d.snap('reading');
      await flush(d);
      d.snap('result');
      await d.click('[data-kn-act="more"]');
      await flush(d);
      d.snap('more');
      await d.click('[data-kn-file="1"]');
      await flush(d);
      d.snap('file-opened');
      await d.open();
      await flush(d);
      d.snap('back-in-the-tab');
      await d.click('[data-kn-impact="0"]');
      await flush(d);
      d.snap('symbol');
    },
  },
  'impact-options': {
    async run(d) {
      await ready(d, 'impact');
      await d.change('[data-kn-field="against"]', 'branch');
      d.snap('branch-form');
      await d.input('[data-kn-field="ref"]', 'main');
      await d.input('[data-kn-field="depth"]', '4');
      await d.toggle('[data-kn-field="fixpoint"]');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('branch');
      await d.change('[data-kn-field="against"]', 'since');
      await d.input('[data-kn-field="ref"]', 'v1.2.0');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('since');
      await d.click('[data-kn-scope="files"]');
      await flush(d);
      d.snap('files-only');
      await d.click('[data-kn-scope="tests"]');
      await flush(d);
      d.snap('tests');
    },
  },
  'impact-none-and-error': {
    async run(d) {
      d.tool('detect_changes', IMPACT_NONE);
      await ready(d, 'impact');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('none');
      d.tool('detect_changes', { error: 'Not a git repository' });
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('error');
    },
  },
  'impact-ask-agent': {
    async run(d) {
      await ready(d, 'impact');
      await d.change('[data-kn-field="against"]', 'branch');
      await d.input('[data-kn-field="ref"]', 'develop');
      await d.click('[data-kn-act="ask-agent"]');
      d.snap('dialog');
      await d.input('[data-kn-field="change"]', 'the cart rewrite');
      await d.dialogSubmit();
      await flush(d);
      d.snap('started');
    },
  },
};
