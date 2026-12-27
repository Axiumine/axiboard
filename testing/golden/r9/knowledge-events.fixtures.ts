// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Knowledge tab's scenarios of agents, links from outside, status changes and IPC errors, part of knowledge.fixtures.ts.

import type { Scenario } from './knowledge-steps';
import { ready, flush } from './knowledge-steps';
import type { Json } from './knowledge-status';
import { fullStatus, APP, API, withFolder, ago } from './knowledge-status';

export const EVENT_SCENARIOS: Record<string, Scenario> = {
  // --- Agents ---
  'agents-ask-explore': {
    async run(d) {
      await ready(d);
      await d.click('[data-kn-act="ask-agent"]');
      d.snap('dialog');
      await d.dialogSubmit();
      d.snap('empty-question');
      await d.input('[data-kn-field="question"]', 'How does a request reach the database?');
      await d.change('[data-kn-field="cli"]', 'codex');
      await d.dialogSubmit();
      await flush(d);
      d.snap('started');
    },
  },
  'agents-ask-error': {
    async run(d) {
      await ready(d);
      d.answer('knowledgePrompt', { error: 'The prompt is not available' });
      await d.click('[data-kn-act="ask-agent"]');
      await d.input('[data-kn-field="question"]', 'Where is it?');
      await d.dialogSubmit();
      await flush(d);
      d.snap('prompt-error');
      await d.dialogCancel();
      d.snap('cancelled');
    },
  },
  'agents-install': {
    async run(d) {
      await d.knInstallAgents();
      await flush(d);
      d.snap('preview');
      await d.dialogSubmit();
      await flush(d);
      d.snap('installed');
    },
  },
  'agents-install-errors': {
    async run(d) {
      d.answer('knowledgeInstallAgents', (opts: Json) => (opts.dryRun ? { error: 'The installer is missing' } : { ok: true }));
      await d.knInstallAgents();
      await flush(d);
      d.snap('preview-error-alert');
      d.answer('knowledgeInstallAgents', (opts: Json) => (opts.dryRun ? { output: '' } : { error: 'The agent config is read-only', output: `${'x'.repeat(700)}tail of the output` }));
      await d.knInstallAgents();
      await flush(d);
      await d.dialogSubmit();
      await flush(d);
      d.snap('install-error');
    },
  },

  // --- The tab reached from the rest of the page ---
  'links-open-impact-from-outside': {
    async run(d) {
      d.status(fullStatus());
      await d.knIsAttached(APP);
      await d.knIsAttached('/work/not-attached');
      await d.knImpactButtonHtml();
      await d.knOpenImpact('/work/not-attached', 'branch', '');
      d.snap('refused-not-attached');
      await d.showTab('git');
      await d.knOpenImpact(APP, 'since', 'abc1234');
      await flush(d);
      d.snap('impact-since');
      await d.knOpenImpact(API, 'uncommitted');
      await flush(d);
      d.snap('impact-uncommitted-in-tab');
      await d.knOpenImpact(APP, 'branch');
      await flush(d);
      d.snap('impact-branch-default-ref');
    },
  },
  'links-open-file-symbols': {
    async run(d) {
      d.status(fullStatus());
      await d.knOpenFileSymbols(APP, '');
      await d.knOpenFileSymbols('/work/not-attached', 'src/a.ts');
      d.snap('refused');
      await d.showTab('files');
      await d.knOpenFileSymbols(APP, 'src/config.ts');
      await flush(d);
      d.snap('symbols-of-file');
      await d.knOpenFileSymbols(API, 'lib/index.ts');
      await flush(d);
      d.snap('symbols-in-tab');
    },
  },
  'links-git-menu': {
    async run(d) {
      d.status(fullStatus());
      await d.knGitMenuItems('uncommitted');
      await d.knGitMenuItems('commit', 'abc1234');
      await d.knGitMenuItems('commit');
      await d.knGitMenuItems('other');
      await d.knGitMenuItems('uncommitted', undefined, '/work/not-attached');
      await d.knGitMenuItems('commit', 'abc1234', API);
      await d.showTab('git');
      await d.menuClick('Impact of the changes since this Commit');
      await flush(d);
      d.snap('menu-opened-impact');
      await d.menuClick('Impact of the uncommitted changes');
      await flush(d);
      d.snap('menu-item-uncommitted');
    },
  },

  // --- Live updates ---
  'changed-status-redraws-views': {
    async run(d) {
      await ready(d);
      d.status(withFolder(fullStatus(), APP, (f) => ({ ...f, index: { ...f.index, nodes: 1300, indexed_at: ago(0) } })));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      d.snap('before-debounce');
      await d.tick(250);
      await flush(d);
      d.snap('overview-redrawn');
    },
  },
  'changed-bar-only-keeps-typing-and-focus': {
    async run(d) {
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'half typed');
      d.snap('typed');
      d.status(withFolder(fullStatus(), APP, (f) => ({ ...f, job: { state: 'running', kind: 'refresh' } })));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('bar-only-refreshing');
      d.status(withFolder(fullStatus(), APP, (f) => ({ ...f, index: { ...f.index, nodes: 1500, indexed_at: ago(0) } })));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('bar-only-refreshed');
    },
  },
  'changed-gate-changes-redraw-view': {
    async run(d) {
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'half typed');
      d.status({ ...fullStatus(), client: { running: false, halted: true, error: 'It keeps stopping' } });
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('halted');
      d.status(fullStatus());
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('recovered');
    },
  },
  'changed-nothing-new': {
    async run(d) {
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'kept');
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('same-status');
    },
  },
  'changed-debounce-other-project-and-hidden-tab': {
    async run(d) {
      await ready(d);
      await d.emit('onKnowledgeChanged', { projectId: 'other' });
      await d.tick(250);
      await flush(d);
      d.snap('other-project-ignored');
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(100);
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.emit('onKnowledgeChanged', undefined);
      await d.tick(250);
      await flush(d);
      d.snap('debounced-one-status-call');
      await d.showTab('settings');
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('tab-not-showing-no-call');
    },
  },
  'changed-traces-and-deleted-reasons': {
    async run(d) {
      await ready(d, 'adr');
      await d.emit('onKnowledgeChanged', { projectId: 'p1', folderPath: APP, reason: 'traces' });
      await d.tick(250);
      await flush(d);
      d.snap('traces');
      await d.emit('onKnowledgeChanged', { projectId: 'p1', folderPath: APP, reason: 'deleted' });
      await d.tick(250);
      await flush(d);
      d.snap('deleted');
      await d.emit('onKnowledgeChanged', { folderPath: API, reason: 'adr' });
      await d.tick(250);
      await flush(d);
      d.snap('no-project-id');
    },
  },
  'status-request-superseded': {
    async run(d) {
      d.status(fullStatus());
      d.hold('getKnowledgeStatus');
      await d.open();
      d.snap('first-pending');
      await d.redraw();
      d.snap('second-pending');
      d.release('getKnowledgeStatus', fullStatus());
      await flush(d);
      d.snap('settled');
    },
  },

  // --- IPC errors ---
  'ipc-errors-index-and-settings': {
    async run(d) {
      await ready(d, 'settings');
      d.answer('knowledgeIndex', { error: 'Indexing is already running' });
      await d.click(`.kn-set-folder[data-kn-folder="${API}"] [data-kn-act="index-folder"]`);
      d.answer('knowledgeIndexAll', { error: 'Another indexing is running' });
      await d.click('.kn-settings [data-kn-act="index-all"]');
      d.answer('knowledgePickBinary', { error: 'Not an executable file' });
      await d.click('.kn-settings [data-kn-act="pick-binary"]');
      await flush(d);
      d.snap('alerts');
    },
  },
};
