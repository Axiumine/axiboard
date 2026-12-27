// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Knowledge tab's scenarios of compare, the lens and the settings, part of knowledge.fixtures.ts.

import type { Scenario } from './knowledge-steps';
import { ready, flush } from './knowledge-steps';
import { ROOT, WORKTREE, fullStatus, indexedFolder, folderStatus, APP, API, BINARY, SETTINGS, withFolder } from './knowledge-status';
import { LENS } from './knowledge-answers';

export const SETTINGS_SCENARIOS: Record<string, Scenario> = {
  // --- Compare ---
  'compare-two-folders': {
    async run(d) {
      await ready(d, 'compare');
      d.snap('pick');
      await d.change('[data-kn-field="base"]', ROOT);
      await d.change('[data-kn-field="target"]', WORKTREE);
      await d.submit('[data-kn-form]');
      d.snap('comparing');
      await flush(d);
      d.snap('result');
      await d.change('[data-kn-field="target"]', ROOT);
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('same-folder-ignored');
    },
  },
  'compare-error-and-needs-two': {
    async run(d) {
      d.answer('knowledgeCompare', { error: 'One of the graphs is being rebuilt' });
      await ready(d, 'compare');
      await d.submit('[data-kn-form]');
      await flush(d);
      d.snap('error');
      d.status({ ...fullStatus(), folders: [indexedFolder(ROOT, ['work-demo', 300, 90], { mode: 'project' }), folderStatus(APP, { mode: 'in-place' })] });
      await d.click('[data-kn-view="overview"]');
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      await d.click('[data-kn-view="compare"]');
      await flush(d);
      d.snap('needs-two');
    },
  },

  // --- Lens ---
  'lens-reachable': {
    async run(d) {
      await ready(d, 'lens');
      d.snap('lens-on');
      await d.webviewEvent('dom-ready');
      d.snap('dom-ready');
      await d.tick(1500);
      d.snap('after-1500ms');
      await d.theme({ accent: '#33ccaa' });
      d.snap('accent-changed');
      await d.theme({ name: 'midnight' });
      d.snap('dark-theme');
      await d.theme({ name: 'light' });
      d.snap('light-theme');
      await d.click('[data-kn-act="reload"]');
      await d.click('[data-kn-act="browser"]');
      d.snap('reload-and-browser');
    },
  },
  'lens-show-hide': {
    async run(d) {
      await ready(d, 'lens');
      await d.webviewEvent('dom-ready');
      d.snap('shown');
      await d.click('[data-kn-view="overview"]');
      await flush(d);
      d.snap('view-switched-before-timer');
      await d.tick(300);
      d.snap('hidden-after-timer');
      await d.click('[data-kn-view="lens"]');
      await flush(d);
      d.snap('back-same-webview');
      await d.showTab('overview');
      await d.resize();
      d.snap('other-tab-hidden-on-resize');
      await d.open();
      await flush(d);
      d.snap('tab-reopened');
      d.slot({ left: 10, top: 10, width: 1, height: 1 });
      await d.tick(300);
      d.snap('slot-too-small');
      d.slot({ left: 50, top: 120, width: 700, height: 400 });
      await d.tick(300);
      d.snap('slot-moved-no-timer-left');
      await d.resize();
      d.snap('slot-moved-shown-by-resize');
    },
  },
  'lens-other-folder-reloads': {
    async run(d) {
      await ready(d, 'lens');
      d.snap('app');
      d.answer('knowledgeLens', { ...LENS, port: 9750, url: 'http://127.0.0.1:9750/?project=demo-api', project: 'demo-api' });
      await d.change('.kn-folder-select', API);
      await flush(d);
      d.snap('api-new-src');
    },
  },
  'lens-off-and-enable': {
    async run(d) {
      d.answer('knowledgeLens', { ...LENS, enabled: false });
      await ready(d, 'lens');
      d.snap('off');
      d.answer('knowledgeLens', LENS);
      await d.click('[data-kn-act="enable"]');
      await flush(d);
      d.snap('enabled');
    },
  },
  'lens-enable-error': {
    async run(d) {
      d.answer('knowledgeLens', { ...LENS, enabled: false });
      d.answer('setKnowledgeConfig', { error: 'The setting could not be saved' });
      await ready(d, 'lens');
      await d.tolerate('[data-kn-act="enable"]');
      await d.click('[data-kn-act="enable"]');
      await flush(d);
      d.snap('enable-error');
    },
  },
  'lens-unreachable-and-error': {
    async run(d) {
      d.answer('knowledgeLens', { ...LENS, reachable: false });
      await ready(d, 'lens');
      d.snap('unreachable');
      d.answer('knowledgeLens', { error: 'The daemon does not answer' });
      await d.click('[data-kn-act="retry"]');
      await flush(d);
      d.snap('error');
      d.answer('knowledgeLens', { ...LENS, project: null });
      await d.click('[data-kn-act="retry"]');
      await flush(d);
      d.snap('not-indexed-project');
    },
  },

  // --- Settings ---
  'settings-switches-and-selects': {
    async run(d) {
      await ready(d, 'settings');
      d.snap('settings');
      await d.toggle('#kn-set-enabled');
      d.snap('enabled-off');
      await d.toggle('#kn-set-refresh');
      await d.toggle('#kn-set-cross');
      await d.change('#kn-set-profile', 'scout');
      await d.change('#kn-set-mode', 'fast');
      await flush(d);
      d.snap('after-mode');
      await d.tick(1600);
      d.snap('saved-mark-gone');
    },
  },
  'settings-save-error': {
    async run(d) {
      await ready(d, 'settings');
      d.answer('setKnowledgeSettings', { error: 'The settings file is read-only' });
      await d.toggle('#kn-set-enabled');
      await flush(d);
      d.snap('error');
    },
  },
  'settings-folders-and-actions': {
    async run(d) {
      await ready(d, 'settings');
      await d.toggle(`.kn-set-folder[data-kn-folder="${APP}"] [data-kn-share]`);
      await d.click(`.kn-set-folder[data-kn-folder="${API}"] [data-kn-act="index-folder"]`);
      await flush(d);
      d.snap('folder-actions');
      await d.click('.kn-settings [data-kn-act="index-all"]');
      await flush(d);
      await d.click('[data-kn-act="link"]');
      await flush(d);
      d.snap('linked');
      d.answer('knowledgeLinkCrossRepo', { error: 'Needs two graphs' });
      await d.click('[data-kn-act="link"]');
      await flush(d);
      d.snap('link-error');
      await d.click('.kn-settings [data-kn-act="pick-binary"]');
      await d.click('.kn-settings [data-kn-act="restart"]');
      await flush(d);
      d.snap('restarted');
    },
  },
  'settings-ignore-rules': {
    async run(d) {
      await ready(d, 'settings');
      d.answer('readProjectFile', { content: 'node_modules\n' });
      await d.click(`.kn-set-folder[data-kn-folder="${APP}"] [data-kn-act="ignore"]`);
      await flush(d);
      d.snap('existing-ignore-opened');
      await d.open();
      await flush(d);
      d.answer('readProjectFile', { error: 'ENOENT' });
      await d.click(`.kn-set-folder[data-kn-folder="${API}"] [data-kn-act="ignore"]`);
      await flush(d);
      d.snap('created-and-opened');
    },
  },
  'settings-binary-rows': {
    async run(d) {
      const status = fullStatus();
      status.binary = { ...BINARY, found: { ...BINARY.found, source: 'settings', path: '/opt/mine/cbm' }, latest: '0.13.0', updateAvailable: true };
      await ready(d, 'settings', status);
      d.snap('chosen-binary-and-update');
      await d.click('[data-kn-act="clear-binary"]');
      await flush(d);
      d.snap('cleared');
      await d.click('.kn-settings [data-kn-act="releases"]');
      d.snap('release-notes');
      for (const source of ['override', 'installed', 'other']) {
        d.status({ ...fullStatus(), binary: { ...BINARY, found: { ...BINARY.found, source }, releasePage: undefined } });
        await d.emit('onKnowledgeChanged', { projectId: 'p1' });
        await d.tick(250);
        await flush(d);
        d.snap(`source-${source}`);
      }
    },
  },
  'settings-agents-rows': {
    async run(d) {
      await ready(d, 'settings');
      d.snap('global-and-session');
      d.status({ ...fullStatus(), settings: { ...SETTINGS, enabled: false }, agents: { claude: 'session', codex: undefined, opencode: 'global' } });
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('graph-off');
      d.status({ ...fullStatus(), client: { running: false, error: 'Exited with code 2' }, agents: undefined });
      await d.emit('onKnowledgeChanged', { projectId: 'p1' });
      await d.tick(250);
      await flush(d);
      d.snap('no-agents-and-client-error');
    },
  },
  'settings-delete-graph': {
    async run(d) {
      await ready(d, 'settings');
      await d.click(`.kn-set-folder[data-kn-folder="${API}"] [data-kn-act="delete"]`);
      d.snap('confirm');
      await d.dialogCancel();
      d.snap('cancelled');
      await d.click(`.kn-set-folder[data-kn-folder="${API}"] [data-kn-act="delete"]`);
      d.status(withFolder(fullStatus(), API, (f) => folderStatus(String(f.path), { mode: 'in-place' })));
      await d.dialogSubmit();
      await flush(d);
      d.snap('deleted');
      d.answer('knowledgeDeleteIndex', { error: 'The graph is in use' });
      await d.click(`.kn-set-folder[data-kn-folder="${WORKTREE}"] [data-kn-act="delete"]`);
      await d.dialogSubmit();
      await flush(d);
      d.snap('delete-error');
    },
  },
  'settings-link-disabled-with-one-folder': {
    variant: 'single',
    async run(d) {
      d.status({ ...fullStatus(), folders: [indexedFolder(ROOT, ['work-demo', 300, 90], { mode: 'project' }), indexedFolder(APP, ['work-demo-app', 1200, 5], { mode: 'in-place' })] });
      await d.open('settings');
      await flush(d);
      d.snap('settings');
    },
  },
  'settings-busy-folder': {
    async run(d) {
      await ready(
        d,
        'settings',
        withFolder(fullStatus(), API, (f) => ({ ...f, job: { state: 'running', kind: 'refresh' } })),
      );
      d.snap('busy-folder');
    },
  },
};
