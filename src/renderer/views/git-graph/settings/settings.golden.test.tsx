// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph settings (settings.ts): the Repository Settings
// drawer and the Global Preferences panel in several states, and what every control
// does when changed (the window.api calls, the state of the tab, the dialogs and
// repaints it asks for). The rest is in settings-data.golden.test.tsx.
// The legacy outputs are the goldens in testing/golden/r12b/__goldens__/settings-*.json:
// the TS module must give them again, input for input.
// Run: npx vitest run src/renderer/views/git-graph/settings
/// <reference types="node" />
process.env.TZ = 'UTC';

import { describe, expect, test } from 'vitest';
import * as settings from './settings';
import { GIT_GRAPH_SETTINGS_GLOBALS, GIT_GRAPH_SETTINGS_VALUES, installGitGraphSettings } from './island';
import { byId, first } from '../../../../../testing/must';
import { golden } from '../../../../../testing/git-graph/kit';
import { plain, flush, norm, CONFIG, PREFS, makeState, withDrawer } from './settings.scenarios';
import { installSettingsPage, settingsCase as t, call, rec } from './settings-page.scenarios';
import { fieldsIn } from '../../../../common/unknown-values';
import { wireGitGraph } from '../../../app/wire/git-graph';
import { wireProjectPage } from '../../../app/wire/project-page';
import { wireShell } from '../../../app/wire/shell';

wireProjectPage();
wireShell();

wireGitGraph();

type Json = Record<string, unknown>;
type Action = 'click' | 'check' | 'uncheck' | 'value' | 'change';
type Step = [selector: string, action: Action, arg?: string];

/** What a step does to the element it names. */
function perform(el: HTMLInputElement, action: Action, arg: string | undefined): void {
  if (action === 'click') {
    el.click();
    return;
  }
  if (action === 'check') el.checked = true;
  else if (action === 'uncheck') el.checked = false;
  else if (action === 'value') el.value = String(arg);
  el.dispatchEvent(new Event('change', { bubbles: true }));
}

describe('Git Graph settings goldens', () => {
  installSettingsPage();

  test('the island publishes every global of git-graph-settings.js, and the constants', () => {
    installGitGraphSettings();
    for (const name of GIT_GRAPH_SETTINGS_GLOBALS) {
      expect(typeof Reflect.get(window, name), name).toBe('function');
    }
    for (const name of GIT_GRAPH_SETTINGS_VALUES) expect(Reflect.get(window, name), name).toBe(Reflect.get(settings, name));
    for (const name of [...GIT_GRAPH_SETTINGS_GLOBALS, ...GIT_GRAPH_SETTINGS_VALUES]) Reflect.deleteProperty(window, name);
  });

  /** The drawer opened on `state`, then each interaction: the drawer, the calls and the state after it. */
  const drive = async (state: Json, steps: Step[], opts: { top?: number; height?: number; project?: Json } = {}) => {
    const body = withDrawer(opts.top === undefined ? undefined : { top: opts.top, height: opts.height ?? 40 });
    const project = opts.project || { id: 'p1' };
    const drawer = first(body, '#gg-settings-drawer');
    rec.calls = [];
    call('gitGraphRenderSettingsDrawer', project, state, body);
    // Per step the drawer is compared without the live state of its controls (the toggles are in the calls and the state).
    const structure = () => golden.normalizeHtml(drawer, { inner: true, formState: false });
    let previous = structure();
    const log: Json[] = [{ step: 'opened', html: norm(drawer), style: { display: drawer.style.display, top: drawer.style.top, maxHeight: drawer.style.maxHeight }, calls: rec.calls }];
    rec.calls = [];
    for (const [selector, action, arg] of steps) {
      const el = drawer.querySelector<HTMLInputElement>(selector);
      if (!el) {
        log.push({ step: `${selector} missing` });
        continue;
      }
      perform(el, action, arg);
      await flush();
      const html = structure();
      // The drawer's HTML is kept when a step changed it (a tab, a reload after a dialog); unchanged, only that is said.
      const named = [action, selector, ...(arg === undefined ? [] : [arg])].join(' ');
      log.push({ step: named, ...(html === previous ? { htmlSame: true } : { html }), calls: rec.calls, state: plain({ ...state, rawCommits: undefined }) });
      previous = html;
      rec.calls = [];
    }
    return log;
  };

  t('drawer-repository', () => drive(makeState(), [], { top: 41, height: 46 }));
  t('drawer-repository-defaults', () => drive(makeState({ repoConfig: undefined, remotes: undefined, globalPrefs: undefined }), []));
  t('drawer-repository-empty-config', () => drive(makeState({ repoConfig: {}, remotes: [] }), []));
  t('drawer-repository-multi', () => drive(makeState({ selectedRepo: '/work/api' }), []), { multi: true });
  t('drawer-global', () => drive(makeState({ settingsTab: 'global' }), []));
  t('drawer-global-defaults', () => drive(makeState({ settingsTab: 'global', globalPrefs: undefined }), []));
  t('drawer-global-empty-prefs', () => drive(makeState({ settingsTab: 'global', globalPrefs: { commitDetailsView: {}, columnVisibility: {} } }), []));
  t('drawer-no-repository', () => drive(makeState({ selectedRepo: null }), []));
  t('drawer-no-toolbar', () => {
    document.body.innerHTML = '<div id="body"><div id="gg-settings-drawer"></div></div>';
    const body = byId('body');
    call('gitGraphRenderSettingsDrawer', { id: 'p1' }, makeState(), body);
    return { html: norm(body), style: first(body, '#gg-settings-drawer').getAttribute('style') };
  });
  t('drawer-no-drawer', () => {
    document.body.innerHTML = '<div id="body"></div>';
    return { result: call('gitGraphRenderSettingsDrawer', { id: 'p1' }, makeState(), document.getElementById('body')) ?? null };
  });

  t('drawer-tabs-and-close', () =>
    drive(makeState(), [
      ['[data-tab="global"]', 'click'],
      ['[data-tab="repository"]', 'click'],
      ['#gg-settings-close', 'click'],
    ]),
  );

  t('drawer-repository-controls', () => {
    rec.apiAnswers = {
      setGitGraphRepoConfig: (_p: unknown, _r: unknown, patch: unknown) => ({ ok: true, config: { ...CONFIG, ...fieldsIn(patch) } }),
      getGitGraphUserDetails: { ok: true, details: { name: 'Demo', email: 'd@x' } },
      exportGitGraphRepoConfig: { ok: true },
      clearGitGraphAvatarCache: { ok: true },
    };
    rec.dialogAnswers = {
      gitGraphShowIssueLinkingDialog: { regex: 'ISS-(\\d+)', url: 'https://i/$1', useGlobally: true },
      gitGraphShowPullRequestConfigDialog: { kind: 'gitlab' },
    };
    return drive(makeState(), [
      ['#gg-setting-display-name', 'value', '  New name  '],
      ['#gg-setting-display-name', 'value', '   '],
      ['#gg-remote-add', 'click'],
      ['.gg-remote-edit[data-remote="origin"]', 'click'],
      ['.gg-remote-delete[data-remote="fork"]', 'click'],
      ['.gg-remote-fetch[data-remote="bare"]', 'click'],
      ['.gg-remote-visible[data-remote="fork"]', 'check'],
      ['.gg-remote-visible[data-remote="origin"]', 'uncheck'],
      ['#gg-user-details-btn', 'click'],
      ['#gg-issue-linking-btn', 'click'],
      ['#gg-pr-config-btn', 'click'],
      ['#gg-export-config-btn', 'click'],
      ['#gg-clear-avatar-cache-btn', 'click'],
    ]);
  });

  t('drawer-repository-toggles', () => {
    rec.apiAnswers = { setGitGraphRepoConfig: (_p: unknown, _r: unknown, patch: unknown) => ({ ok: true, config: { ...CONFIG, ...fieldsIn(patch) } }) };
    const ids = ['show-remote-heads', 'show-tag-only', 'show-untracked', 'mailmap', 'sign-commits', 'sign-tags', 'signature-status', 'onload-scroll', 'onload-checked-out', 'fetch-prune', 'fetch-prune-tags'];
    const reload = ['show-remote', 'show-stashes', 'show-tags', 'first-parent', 'reflogs', 'show-uncommitted'];
    return drive(makeState(), [
      ...ids.flatMap(
        (id) =>
          [
            [`#gg-setting-${id}`, 'check'],
            [`#gg-setting-${id}`, 'uncheck'],
          ] as [string, 'check' | 'uncheck'][],
      ),
      ...reload.flatMap(
        (id) =>
          [
            [`#gg-setting-${id}`, 'uncheck'],
            [`#gg-setting-${id}`, 'check'],
          ] as [string, 'check' | 'uncheck'][],
      ),
      ['#gg-setting-mute-merge', 'check'],
      ['#gg-setting-mute-merge', 'uncheck'],
      ['#gg-setting-mute-non-ancestor', 'check'],
      ['#gg-setting-mute-non-ancestor', 'uncheck'],
      ['#gg-setting-order', 'value', 'author-date'],
      ['#gg-setting-order', 'value', 'topo'],
      ['#gg-setting-onload-specific', 'value', ' dev, ,release ,, '],
      ['#gg-setting-onload-specific', 'value', ''],
      ['#gg-setting-fetch-avatars', 'value', 'on'],
      ['#gg-setting-fetch-avatars', 'value', 'off'],
      ['#gg-setting-fetch-avatars', 'value', ''],
    ]);
  });

  t('drawer-global-controls', () => {
    rec.apiAnswers = {
      setGitGraphGlobalPreferences: (patch: unknown) => ({ ok: true, preferences: { ...PREFS, ...fieldsIn(patch) } }),
      clearGitGraphAvatarCache: { ok: true },
    };
    return drive(makeState({ settingsTab: 'global' }), [
      ['#gg-pref-date-format', 'value', 'relative'],
      ['#gg-pref-date-type', 'value', 'author'],
      ['#gg-pref-graph-style', 'value', 'rounded'],
      ['#gg-pref-uncommitted-style', 'value', 'openAtUncommitted'],
      ['#gg-pref-colours', 'value', '#aaa\n\n  #bbb  \n'],
      ['#gg-pref-colours', 'value', '\n \n'],
      ['#gg-pref-col-date', 'check'],
      ['#gg-pref-col-author', 'uncheck'],
      ['#gg-pref-col-commit', 'uncheck'],
      ['#gg-pref-ref-alignment', 'value', 'graph-aligned'],
      ['#gg-pref-combine-labels', 'check'],
      ['#gg-pref-markdown', 'check'],
      ['#gg-pref-details-location', 'value', 'inline'],
      ['#gg-pref-auto-center', 'check'],
      ['#gg-pref-file-view', 'value', 'tree'],
      ['#gg-pref-compact-folders', 'check'],
      ['#gg-pref-initial-load', 'value', '750'],
      ['#gg-pref-initial-load', 'value', '0'],
      ['#gg-pref-initial-load', 'value', 'abc'],
      ['#gg-pref-initial-load', 'value', '-5'],
      ['#gg-pref-load-more', 'value', '40'],
      ['#gg-pref-load-more', 'value', ''],
      ['#gg-pref-load-more-auto', 'check'],
      ['#gg-pref-fetch-avatars', 'uncheck'],
      ['#gg-pref-dropdown-order', 'value', 'fullPath'],
      ['#gg-clear-avatar-cache-btn-global', 'click'],
    ]);
  });

  t('drawer-global-advanced', () => {
    rec.apiAnswers = { setGitGraphGlobalPreferences: (patch: unknown) => ({ ok: true, preferences: { ...PREFS, ...fieldsIn(patch) } }) };
    return drive(makeState({ settingsTab: 'global' }), [
      ['#gg-pref-advanced', 'value', '{ not json'],
      ['#gg-pref-advanced-save', 'click'],
      ['#gg-pref-advanced-save', 'click'],
      ['#gg-pref-advanced', 'value', '{"dialogDefaults":{"merge":{"squash":false}}}'],
      ['#gg-pref-advanced-save', 'click'],
      ['#gg-pref-advanced', 'value', '[1,'],
      ['#gg-pref-advanced-save', 'click'],
    ]);
  });

  t('drawer-global-no-avatar-cache', () => {
    rec.apiAnswers = { clearGitGraphAvatarCache: { ok: true } };
    return drive(makeState({ settingsTab: 'global', avatarCache: undefined }), [['#gg-clear-avatar-cache-btn-global', 'click']]);
  });

  t(
    'drawer-no-dialogs',
    () =>
      drive(makeState(), [
        ['#gg-remote-add', 'click'],
        ['#gg-issue-linking-btn', 'click'],
        ['.gg-remote-edit[data-remote="origin"]', 'click'],
      ]),
    { noDialogs: true },
  );
  t('drawer-dialog-dismissed', () => {
    rec.apiAnswers = { getGitGraphUserDetails: { ok: false } };
    return drive(makeState(), [
      ['#gg-issue-linking-btn', 'click'],
      ['#gg-pr-config-btn', 'click'],
      ['#gg-user-details-btn', 'click'],
    ]);
  });
});
