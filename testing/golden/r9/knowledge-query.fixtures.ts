// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Knowledge tab's scenarios of queries, ADRs and coverage, part of knowledge.fixtures.ts.

import type { Scenario } from './knowledge-steps';
import { ready, flush } from './knowledge-steps';
import { fullStatus, APP, API, withFolder, ago } from './knowledge-status';
import type { Json } from './knowledge-status';
import { ADR_OUTLINE, ADR_TEXT, GAPS, MODULES, GAPS_CLEAN } from './knowledge-answers';

export const QUERY_SCENARIOS: Record<string, Scenario> = {
  // --- Query ---
  'query-run-textarea': {
    async run(d) {
      await ready(d, 'query');
      d.snap('empty');
      await d.click('[data-kn-act="run"]');
      d.snap('running');
      await flush(d);
      d.snap('result');
      await d.click('[data-kn-act="more"]');
      await flush(d);
      d.snap('more');
      await d.input('[data-kn-editor] textarea', 'MATCH (n) RETURN n LIMIT 3');
      await d.keydown('[data-kn-editor] textarea', 'Enter', { metaKey: true });
      await flush(d);
      d.snap('run-by-keyboard');
    },
  },
  'query-examples-graph-and-chips': {
    async run(d) {
      await ready(d, 'query');
      await d.change('[data-kn-field="example"]', 'e2');
      d.snap('example-picked');
      await d.click('[data-kn-insert=":Function"]');
      d.snap('chip-inserted');
      await d.click('[data-kn-graph="missed"]');
      await flush(d);
      d.snap('gaps-graph');
      await d.click('[data-kn-graph="code"]');
      await flush(d);
      d.snap('code-graph');
    },
  },
  'query-schema-loads-late': {
    async run(d) {
      await ready(d, 'query');
      d.snap('query-with-chips-from-overview');
    },
  },
  'query-error-and-empty': {
    async run(d) {
      d.tool('query_graph', { error: 'Syntax error near RETURN' });
      await ready(d, 'query');
      await d.click('[data-kn-act="run"]');
      await flush(d);
      d.snap('error');
      d.tool('query_graph', { columns: ['name'], rows: [], total: 0 });
      await d.click('[data-kn-act="run"]');
      await flush(d);
      d.snap('no-rows');
      await d.input('[data-kn-editor] textarea', '   ');
      await d.click('[data-kn-act="run"]');
      await flush(d);
      d.snap('blank');
    },
  },
  'query-save-and-forget': {
    async run(d) {
      await ready(d, 'query');
      await d.click('[data-kn-act="save"]');
      d.snap('naming');
      await d.input('[data-kn-field="save-name"]', 'Mine');
      await d.click('[data-kn-act="save-ok"]');
      await flush(d);
      d.snap('saved');
      await d.change('[data-kn-field="example"]', 's0');
      await d.click('[data-kn-act="forget"]');
      await flush(d);
      d.snap('forgotten');
      await d.click('[data-kn-act="save"]');
      await d.click('[data-kn-act="save-cancel"]');
      d.snap('cancelled');
      await d.click('[data-kn-act="save"]');
      await d.click('[data-kn-act="save-ok"]');
      await flush(d);
      d.snap('saved-with-default-name');
      d.answer('setKnowledgeSettings', { error: 'The settings file is read-only' });
      await d.click('[data-kn-act="save"]');
      await d.click('[data-kn-act="save-ok"]');
      await flush(d);
      d.snap('save-error');
    },
  },
  'query-saved-queries-listed': {
    async run(d) {
      const status = fullStatus();
      status.settings.savedQueries = [
        { name: 'Callers of <main>', query: 'MATCH (a)-[:CALLS]->(b) RETURN a.name' },
        { name: 'Routes', query: 'MATCH (r:Route) RETURN r.name' },
      ];
      await ready(d, 'query', status);
      await d.change('[data-kn-field="example"]', 's1');
      d.snap('saved-picked');
      await d.click('[data-kn-act="forget"]');
      await flush(d);
      d.snap('forgot-one');
      await d.change('[data-kn-field="example"]', 'e1');
      await d.click('[data-kn-act="forget"]');
      d.snap('forget-ignored-for-an-example');
    },
  },
  'query-editor': {
    async run(d) {
      d.editors(true);
      await ready(d, 'query');
      d.snap('with-editor');
      await d.editorType('[data-kn-editor]', 'MATCH (n:Class) RETURN n.name');
      await d.keydown('[data-kn-editor] .fake-editor', 'Enter', { ctrlKey: true });
      await flush(d);
      d.snap('run');
      await d.change('[data-kn-field="example"]', 'e0');
      await d.click('[data-kn-insert="[:CALLS]"]');
      d.snap('picked-and-inserted');
    },
  },

  // --- ADR ---
  'adr-read-and-edit': {
    async run(d) {
      await ready(d, 'adr');
      d.snap('loaded');
      await d.click('[data-kn-act="edit"]');
      d.snap('editing');
      await d.input('[data-kn-field="draft"]', 'A new decision <b>record</b>\n');
      d.snap('typed');
      await d.click('[data-kn-act="save"]');
      await flush(d);
      d.snap('saved');
      await d.click('[data-kn-act="edit"]');
      await d.click('[data-kn-act="cancel"]');
      d.snap('cancelled');
    },
  },
  'adr-empty-and-template': {
    async run(d) {
      d.answer('knowledgeAdr', (_p: string, _f: string, opts: Json) => (opts.mode === 'outline' ? { headings: [], total_lines: 0 } : { content: '' }));
      await ready(d, 'adr');
      d.snap('empty');
      await d.click('[data-kn-act="start"]');
      d.snap('template');
      await d.click('[data-kn-act="save"]');
      await flush(d);
      d.snap('saved-template');
    },
  },
  'adr-too-long-and-save-error': {
    async run(d) {
      await ready(d, 'adr');
      await d.click('[data-kn-act="edit"]');
      await d.input('[data-kn-field="draft"]', 'x'.repeat(8001));
      d.snap('too-long');
      await d.input('[data-kn-field="draft"]', 'é'.repeat(100));
      d.snap('multibyte');
      d.answer('knowledgeAdr', (_p: string, _f: string, opts: Json) => {
        if (opts.mode === 'update') return { error: 'The record is locked' };
        return opts.mode === 'outline' ? ADR_OUTLINE : { content: ADR_TEXT };
      });
      await d.tolerate('[data-kn-act="save"]');
      await d.click('[data-kn-act="save"]');
      await flush(d);
      d.snap('save-error');
    },
  },
  'adr-error': {
    async run(d) {
      d.answer('knowledgeAdr', (_p: string, _f: string, opts: Json) => (opts.mode === 'outline' ? { error: 'No outline' } : { error: 'The record could not be read' }));
      await ready(d, 'adr');
      d.snap('error');
    },
  },
  'adr-no-outline': {
    async run(d) {
      d.answer('knowledgeAdr', (_p: string, _f: string, opts: Json) => (opts.mode === 'outline' ? { error: 'No outline' } : { content: ADR_TEXT }));
      await ready(d, 'adr');
      d.snap('no-toc');
    },
  },
  'adr-editor': {
    async run(d) {
      d.editors(true);
      await ready(d, 'adr');
      await d.click('[data-kn-act="edit"]');
      d.snap('editing-in-editor');
      await d.editorType('.kn-adr-editor', '# Decisions\n\nLonger text.\n');
      d.snap('typed');
      await d.event('.kn-adr-editor', 'cm-save');
      await flush(d);
      d.snap('saved-by-keyboard');
    },
  },
  'adr-changed-from-outside': {
    async run(d) {
      await ready(d, 'adr');
      d.answer('knowledgeAdr', (_p: string, _f: string, opts: Json) => (opts.mode === 'outline' ? ADR_OUTLINE : { content: '# Decisions\n\nNew text.\n' }));
      await d.emit('onKnowledgeChanged', { projectId: 'p1', folderPath: APP, reason: 'adr' });
      await d.tick(250);
      await flush(d);
      d.snap('after-adr-change');
    },
  },

  // --- Coverage ---
  'coverage-ready': {
    async run(d) {
      d.tool('index_status', GAPS);
      await ready(d, 'coverage');
      d.snap('coverage');
      await d.click('[data-kn-gap="Read in part"][data-kn-i="1"]');
      await flush(d);
      d.snap('gap-opened');
      await d.open();
      await flush(d);
      await d.click('[data-kn-gap="Could not read"][data-kn-i="0"]');
      await flush(d);
      d.snap('unreadable-opened');
    },
  },
  'coverage-check-files': {
    async run(d) {
      await ready(d, 'coverage');
      await d.input('[data-kn-field="paths"]', 'src/a.ts, src/gen/big.ts\nsrc/routes/');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('checked');
      await d.input('[data-kn-field="paths"]', ' , ');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('nothing-to-check');
      d.tool('check_index_coverage', { error: 'The path is outside the folder' });
      await d.input('[data-kn-field="paths"]', '../x.ts');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('check-error');
    },
  },
  'coverage-modules-and-inner': {
    async run(d) {
      await ready(d, 'coverage');
      d.snap('with-modules');
      await d.click('[data-kn-module-attach="0"]');
      await flush(d);
      d.snap('attached');
      d.answer('attachProjectFolder', { error: 'That folder is already attached' });
      d.answer('knowledgeModules', MODULES);
      await d.click('[data-kn-module-attach="0"]');
      await flush(d);
      d.snap('attach-error');
      await d.click('[data-kn-inner-delete="0"]');
      await flush(d);
      d.snap('inner-deleted');
      d.answer('knowledgeDeleteInnerGraph', { error: 'The graph is in use' });
      await d.click('[data-kn-inner-delete="0"]');
      await flush(d);
      d.snap('inner-delete-error');
    },
  },
  'coverage-clean-and-errors': {
    async run(d) {
      d.tool('index_status', GAPS_CLEAN);
      d.answer('knowledgeModules', { modules: [], limited: false });
      await ready(d, 'coverage');
      d.snap('clean');
      d.tool('index_status', { error: 'The index is busy' });
      d.answer('knowledgeModules', { error: 'The folder could not be searched' });
      await d.click('[data-kn-view="overview"]');
      await d.change('.kn-folder-select', API);
      await flush(d);
      await d.click('[data-kn-view="coverage"]');
      await flush(d);
      d.snap('errors');
    },
  },
  'coverage-ignore-rules': {
    async run(d) {
      await ready(d, 'coverage');
      d.answer('readProjectFile', { error: 'ENOENT' });
      await d.click('[data-kn-act="ignore"]');
      await flush(d);
      d.snap('created-and-opened');
      await d.open();
      await flush(d);
      d.answer('createProjectEntry', { error: 'Permission denied' });
      await d.click('[data-kn-act="ignore"]');
      await flush(d);
      d.snap('create-error-alert');
      d.answer('createProjectEntry', { error: 'The entry already exists' });
      await d.click('[data-kn-act="ignore"]');
      await flush(d);
      d.snap('exists-opened');
    },
  },
  'coverage-reloads-after-reindex': {
    async run(d) {
      await ready(d, 'coverage');
      d.status(withFolder(fullStatus(), APP, (f) => ({ ...f, index: { ...f.index, indexed_at: ago(1) } })));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('generation-changed');
    },
  },
};
