// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Knowledge tab's scenarios of the gate, the overview and the folders, part of knowledge.fixtures.ts.

import type { Scenario } from './knowledge-steps';
import { fullStatus, noBinaryStatus, BINARY, SETTINGS, freshStatus, folderStatus, ROOT, APP, API, WORKTREE, indexedFolder, withFolder } from './knowledge-status';
import { flush, ready, searchFor, VIEW_IDS } from './knowledge-steps';
import type { Json } from './knowledge-status';
import { ARCHITECTURE } from './knowledge-answers';

export const GATE_SCENARIOS: Record<string, Scenario> = {
  // --- Before the tab is usable ---
  'gate-loading-then-ready': {
    async run(d) {
      d.status(fullStatus());
      d.hold('getKnowledgeStatus');
      await d.open();
      d.snap('loading');
      d.release('getKnowledgeStatus', fullStatus());
      await flush(d);
      d.snap('ready');
    },
  },
  'gate-no-cbm-setup': {
    async run(d) {
      d.status(noBinaryStatus());
      await d.open();
      await flush(d);
      d.snap('setup');
      await d.click('[data-kn-act="releases"]');
      d.snap('releases');
      await d.click('[data-kn-act="pick-binary"]');
      d.snap('pick-canceled');
    },
  },
  'gate-no-cbm-cannot-download': {
    async run(d) {
      d.status(noBinaryStatus({ canDownload: false, releasePage: undefined }));
      await d.open();
      await flush(d);
      d.snap('setup');
      await d.click('[data-kn-act="releases"]');
      d.snap('releases');
    },
  },
  'gate-download-ok': {
    async run(d) {
      d.status(noBinaryStatus());
      await d.open();
      await flush(d);
      d.hold('knowledgeDownloadBinary');
      await d.click('[data-kn-act="download"]');
      d.status(noBinaryStatus({ download: { step: 'download', error: null } }));
      d.snap('clicked');
      await d.tick(100);
      await flush(d);
      d.snap('downloading');
      d.status(noBinaryStatus({ download: { step: 'install', error: null } }));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('installing');
      d.status(fullStatus());
      d.release('knowledgeDownloadBinary', { ok: true });
      await flush(d);
      d.snap('installed');
    },
  },
  'gate-download-error': {
    async run(d) {
      d.status(noBinaryStatus());
      await d.open();
      await flush(d);
      d.hold('knowledgeDownloadBinary');
      await d.click('[data-kn-act="download"]');
      await d.tick(100);
      await flush(d);
      d.status(noBinaryStatus({ download: { step: 'verify', error: 'The checksum of the download is wrong' } }));
      d.release('knowledgeDownloadBinary', { error: 'The checksum of the download is wrong' });
      await flush(d);
      d.snap('failed');
    },
  },
  'gate-too-old': {
    async run(d) {
      d.status(noBinaryStatus({ found: { path: '/opt/cbm/codebase-memory-mcp', version: '0.11.0', source: 'installed', ok: false } }));
      await d.open();
      await flush(d);
      d.snap('too-old');
      d.answer('knowledgePickBinary', { path: '/opt/other/cbm' });
      d.status(fullStatus());
      await d.click('[data-kn-act="pick-binary"]');
      await flush(d);
      d.snap('picked');
    },
  },
  'gate-pick-binary-error': {
    async run(d) {
      d.status(noBinaryStatus());
      await d.open();
      await flush(d);
      d.answer('knowledgePickBinary', { error: 'This is not an executable file' });
      await d.click('[data-kn-act="pick-binary"]');
      d.snap('alert');
    },
  },
  'gate-status-error-restart': {
    async run(d) {
      d.answer('getKnowledgeStatus', { error: 'The program could not start' });
      await d.open();
      await flush(d);
      d.snap('error');
      await d.click('[data-kn-act="restart"]');
      await flush(d);
      d.snap('still-error');
      d.answer('getKnowledgeStatus', fullStatus());
      await d.click('[data-kn-act="restart"]');
      await flush(d);
      d.snap('recovered');
    },
  },
  'gate-client-halted': {
    async run(d) {
      d.status({ ...fullStatus(), client: { running: false, halted: true, error: 'It stopped 3 times in a minute' } });
      await d.open();
      await flush(d);
      d.snap('halted');
      d.status(fullStatus());
      await d.click('[data-kn-act="restart"]');
      await flush(d);
      d.snap('restarted');
    },
  },
  'gate-no-folders-attach': {
    variant: 'empty',
    async run(d) {
      d.status({ binary: { ...BINARY }, client: {}, settings: { ...SETTINGS }, agents: {}, folders: [] });
      await d.open();
      await flush(d);
      d.snap('no-folders');
      await d.click('[data-kn-act="attach"]');
      d.snap('attach');
    },
  },
  'gate-folder-not-indexed': {
    async run(d) {
      d.status({ ...freshStatus(), folders: [folderStatus(ROOT, { mode: 'project' }), folderStatus(APP, { name: 'work-demo-app', mode: 'in-place' }), folderStatus(API, { mode: 'in-place' }), folderStatus(WORKTREE, { mode: 'worktree', sourcePath: APP, branch: 'feature/cart' })] });
      await d.open();
      await flush(d);
      d.snap('not-indexed');
      await d.change('select[data-kn-field="mode"]', 'fast');
      d.status({ ...fullStatus(), folders: fullStatus().folders.map((f) => (f.path === APP ? { ...f, job: { state: 'running', kind: 'index' }, indexed: false, index: null } : f)) });
      await d.click('[data-kn-act="index"]');
      await flush(d);
      d.snap('index-fast');
    },
  },
  'gate-index-failed-job': {
    variant: 'single',
    async run(d) {
      d.status({ ...freshStatus(), folders: [folderStatus(ROOT, { mode: 'project' }), folderStatus(APP, { name: 'work-demo-app', mode: 'in-place', job: { state: 'failed', kind: 'index', error: 'The disk is full' } })] });
      await d.open();
      await flush(d);
      d.snap('failed');
      await d.click('[data-kn-act="index"]');
      await flush(d);
      d.snap('index-default-mode');
    },
  },
  'gate-index-all': {
    async run(d) {
      d.status({ ...freshStatus(), folders: [folderStatus(ROOT, { mode: 'project' }), folderStatus(APP, { name: 'work-demo-app', mode: 'in-place' }), folderStatus(API, { mode: 'in-place' })] });
      await d.open();
      await flush(d);
      await d.change('select[data-kn-field="mode"]', 'moderate');
      await d.click('[data-kn-act="index-all"]');
      await flush(d);
      d.snap('index-all');
      d.answer('knowledgeIndexAll', { error: 'Another indexing is running' });
      await d.click('[data-kn-act="index-all"]');
      await flush(d);
      d.snap('index-all-error');
    },
  },
  'gate-index-error-alert': {
    variant: 'single',
    async run(d) {
      d.status(freshStatus());
      await d.open();
      await flush(d);
      d.answer('knowledgeIndex', { error: 'Indexing is already running' });
      await d.click('[data-kn-act="index"]');
      await flush(d);
      d.snap('alert');
    },
  },
  'gate-first-indexing-busy': {
    variant: 'single',
    async run(d) {
      const busy = { ...freshStatus(), folders: [folderStatus(ROOT, { mode: 'project' }), folderStatus(APP, { name: 'work-demo-app', mode: 'in-place', job: { state: 'running', kind: 'index' } })] };
      d.status(busy);
      await d.open();
      await flush(d);
      d.snap('busy');
      d.status({ ...fullStatus(), folders: [indexedFolder(ROOT, ['work-demo', 300, 90], { mode: 'project' }), indexedFolder(APP, ['work-demo-app', 1200, 1], { mode: 'in-place' })] });
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('indexed');
    },
  },
  'gate-project-folder-only': {
    variant: 'bare',
    async run(d) {
      d.status(freshStatus('bare'));
      await d.open();
      await flush(d);
      d.snap('not-indexed');
      d.status({ ...fullStatus(), folders: [indexedFolder(ROOT, ['work-demo', 300, 3], { mode: 'project' })] });
      await d.click('[data-kn-act="index"]');
      await flush(d);
      d.snap('indexed');
      await d.click('[data-kn-view="settings"]');
      await flush(d);
      d.snap('settings');
    },
  },

  // --- The tab, its bar and its folders ---
  'overview-ready': {
    async run(d) {
      await ready(d);
      d.snap('overview');
      await d.click('[data-kn-act="cycles"]');
      d.snap('looking-for-cycles');
      await flush(d);
      d.snap('cycles');
      await d.click('[data-kn-qn="work-demo-app.src.a.ping"]');
      await flush(d);
      d.snap('cycle-symbol');
    },
  },
  'overview-cycles-none-and-error': {
    async run(d) {
      d.tool('get_architecture', (args: Json) => (String(args.aspects) === 'cycles' ? { cycles: [], cycles_total: 0 } : ARCHITECTURE));
      await ready(d);
      await d.click('[data-kn-act="cycles"]');
      await flush(d);
      d.snap('no-cycles');
      d.tool('get_architecture', (args: Json) => (String(args.aspects) === 'cycles' ? { error: 'The cycle search timed out' } : ARCHITECTURE));
      await d.click('[data-kn-act="cycles"]');
      await flush(d);
      d.snap('cycles-error');
    },
  },
  'overview-architecture-error': {
    async run(d) {
      d.tool('get_architecture', { error: 'The index is busy' });
      await ready(d);
      d.snap('error');
    },
  },
  'overview-schema-error-only': {
    async run(d) {
      d.tool('get_graph_schema', { error: 'No schema yet' });
      await ready(d);
      d.snap('schema-error');
    },
  },
  'overview-show-symbol': {
    async run(d) {
      await ready(d);
      await d.click('[data-kn-section="hotspots"] [data-kn-row="0"]');
      await flush(d);
      d.snap('symbol-panel');
      await d.click('[data-kn-act="close-symbol"]');
      await flush(d);
      d.snap('closed');
    },
  },
  'overview-open-in-files': {
    async run(d) {
      await ready(d);
      await d.click('[data-kn-section="entry_points"] [data-kn-row="1"]');
      await flush(d);
      await d.click('[data-kn-act="open-symbol"]');
      await flush(d);
      d.snap('opened-in-files');
    },
  },
  'overview-open-in-files-late-editor': {
    async run(d) {
      d.editorAppears('late');
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'parse');
      await d.submit('[data-kn-form]');
      await flush(d);
      await d.click('[data-kn-result="0"]');
      await flush(d);
      await d.click('[data-kn-act="open-symbol"]');
      await d.tick(600);
      await flush(d);
      d.snap('late-editor');
    },
  },
  'overview-open-in-files-never': {
    async run(d) {
      d.editorAppears('never');
      await ready(d, 'search');
      await d.input('[data-kn-field="query"]', 'parse');
      await d.submit('[data-kn-form]');
      await flush(d);
      await d.click('[data-kn-result="0"]');
      await flush(d);
      await d.click('[data-kn-act="open-symbol"]');
      await d.tick(4500);
      await flush(d);
      d.snap('never-appears');
    },
  },
  'overview-refresh-and-reindex': {
    async run(d) {
      await ready(d);
      await d.click('[data-kn-act="reindex"]');
      await flush(d);
      d.snap('refresh');
      d.status(withFolder(fullStatus(), APP, (f) => ({ ...f, job: { state: 'running', kind: 'refresh' } })));
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('refreshing');
      await d.click('.kn-folder-card[data-kn-folder="/work/demo-api"] [data-kn-act="index-folder"]');
      await flush(d);
      d.snap('card-refresh');
    },
  },
  'folder-switch': {
    async run(d) {
      await ready(d);
      d.snap('app');
      await d.change('.kn-folder-select', API);
      await flush(d);
      d.snap('api-by-select');
      await d.click(`.kn-folder-card[data-kn-folder="${WORKTREE}"]`);
      await flush(d);
      d.snap('worktree-by-card');
      await d.click(`.kn-folder-card[data-kn-folder="${ROOT}"]`);
      await flush(d);
      d.snap('project-folder');
    },
  },
  'folder-switch-keeps-views': {
    async run(d) {
      await ready(d, 'search');
      await searchFor(d, 'parse');
      d.snap('app-results');
      await d.change('.kn-folder-select', API);
      await flush(d);
      d.snap('api-empty-search');
      await d.change('.kn-folder-select', APP);
      await flush(d);
      d.snap('app-results-kept');
    },
  },
  'single-folder': {
    variant: 'single',
    async run(d) {
      d.status({ ...fullStatus(), folders: [indexedFolder(ROOT, ['work-demo', 300, 90], { mode: 'project' }), indexedFolder(APP, ['work-demo-app', 1200, 5], { mode: 'in-place' })] });
      await d.open();
      await flush(d);
      d.snap('overview');
      await d.click('[data-kn-view="settings"]');
      await flush(d);
      d.snap('settings');
    },
  },
  'views-tour': {
    async run(d) {
      await ready(d);
      for (const view of VIEW_IDS) {
        await d.click(`[data-kn-view="${view}"]`);
        await flush(d);
        d.snap(view);
      }
      await d.click('[data-kn-view="overview"]');
      await flush(d);
      d.snap('back-to-overview');
    },
  },
  'tab-redrawn-keeps-state': {
    async run(d) {
      await ready(d, 'search');
      await searchFor(d, 'parse');
      await d.click('[data-kn-result="0"]');
      await flush(d);
      d.snap('before');
      await d.redraw();
      await flush(d);
      d.snap('after-redraw');
      await d.showTab('overview');
      d.snap('other-tab');
    },
  },
  'subnav-scrolled-and-same-view-click': {
    async run(d) {
      await ready(d);
      await d.click('[data-kn-view="overview"]');
      d.snap('same-view-click');
      await d.click('[data-kn-view="query"]');
      await flush(d);
      d.snap('query');
    },
  },
};
