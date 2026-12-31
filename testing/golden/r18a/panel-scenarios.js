// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Session Overview's panel (the Sessions tab's controls: buttons, search,
// sessions, filter, sort, group, layout, the results bar, the + New session
// menu, the same panel in a project's "Filter & view" popover) driven through
// the page's globals and its own controls, so the same scenarios run against
// the legacy session-overview-panel.js and its TypeScript replacement
// (test/overview-panel-golden-N.test.js, N = 1 to 4). Each scenario returns steps: the
// panel's normalized HTML, the window.api calls, the page calls it made (the
// log), the saved overview prefs and the search state after each. Goldens:
// testing/golden/r18a/__goldens__/panel-*.json.
const { SCENARIOS, steps } = require('./panel-scenarios-base');

SCENARIOS['tab-empty'] = (golden) =>
  steps(
    golden,
    async (page, step) => {
      step('loaded');
      await page.showTab();
      step('tab shown while the app is starting');
      await page.env.run((win) => {
        win.eval('sessionOverviewReady = true');
        win.showOverviewTab();
      });
      step('tab shown once the app is restored');
    },
    { sessions: 0, projects: false },
  );

SCENARIOS['tab-populated'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    step('shown');
    await page.env.run((win) => win.refreshOverviewTab({ resort: true }));
    step('refreshed');
    await page.env.run((win) => {
      win.hideOverviewPanelIn(win.document.getElementById('overview-panel'));
      win.refreshOverviewTab();
    });
    step('refreshed out of sight');
  });

SCENARIOS['tab-starts-on-sessions'] = (golden) =>
  steps(
    golden,
    async (page, step) => {
      step('nothing drawn at the start');
      await page.env.emit('onSessionDetected', 'temp', 'real');
      step('session detected without a search');
    },
    { tab: 'sessions' },
  );

SCENARIOS['tab-in-another-window'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.env.run((win) => {
      win.PROJECT_WINDOW = true;
    });
    await page.env.run((win) => win.showOverviewTab());
    step('project window: nothing');
    await page.env.run((win) => {
      win.PROJECT_WINDOW = false;
      win.showOverviewTab();
    });
    step('main window again');
  });

SCENARIOS['tab-harnesses'] = async (golden) => {
  const /** @type {Record<string, object>} */ out = {};
  for (const [name, list] of Object.entries({
    'every cli': [
      { id: 'claude', enabled: true },
      { id: 'codex', enabled: true },
      { id: 'opencode', enabled: true },
    ],
    'claude only': [
      { id: 'claude', enabled: true },
      { id: 'codex', enabled: false },
    ],
    'none known': null,
  })) {
    Object.assign(
      out,
      await steps(
        golden,
        async (page, step) => {
          await page.showTab();
          await page.env.settle();
          step(`${name}: shown`);
          // A CLI chosen then switched off stays in the list, so it can be unticked.
          await page.env.run((win) => win.setOverviewPrefs({ filters: { clis: ['opencode'] } }));
          step(`${name}: opencode chosen`);
        },
        { results: { getHarnesses: () => Promise.resolve(list) } },
      ).then((r) => ({ [name]: r.steps })),
    );
  }
  return out;
};

SCENARIOS['tab-no-api'] = (golden) =>
  steps(
    golden,
    async (page, step) => {
      await page.showTab();
      step('shown without window.api');
      await page.type('.ovp-search-input', 'alpha');
      await page.env.tick(250);
      step('searched without searchSessions');
    },
    { api: false },
  );

SCENARIOS['sessions-checks'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    step('shown');
    await page.check('.ovp-include-closed', true);
    step('include closed');
    await page.check('.ovp-show-archived', true);
    step('show archived');
    await page.pick('.ovp-status', 'stopped');
    step('status stopped: closed ones included, the box off');
    await page.pick('.ovp-status', 'all');
    await page.check('.ovp-include-closed', false);
    step('closed off: archived waits');
  });

SCENARIOS['filters-selects'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    for (const value of ['running', 'attention', 'stopped', 'bogus', 'all']) {
      await page.pick('.ovp-status', value);
      step(`status ${value}`);
    }
    await page.pick('.ovp-pinned', 'pinned');
    step('pinned');
    await page.pick('.ovp-pinned', 'unpinned');
    step('unpinned');
    for (const value of ['today', 'yesterday', '3d', '7d', '30d', 'any']) {
      await page.pick('.ovp-period', value);
      step(`period ${value}`);
    }
    await page.click('.ovp-reset-filters');
    step('reset filters');
  });

SCENARIOS['filters-cli'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    await page.env.settle();
    step('shown');
    await page.check('.ovp-clis input[value="codex"]', true);
    step('codex');
    await page.check('.ovp-clis input[value="terminal"]', true);
    step('codex and terminal');
    await page.check('.ovp-clis input[value="codex"]', false);
    step('terminal only');
    await page.click('.ovp-reset-filters');
    step('reset');
  });

SCENARIOS['filters-place'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    step('shown');
    await page.pick('.ovp-place', 'project:p2');
    step('a project');
    await page.pick('.ovp-place', 'folder:/demo/alpha');
    step('a folder');
    // A place that holds no session now is still offered while chosen.
    await page.env.run((win) => win.setOverviewPrefs({ filters: { place: { kind: 'folder', path: '/demo/gone/away' } } }));
    step('a folder with no session');
    await page.env.run((win) => win.setOverviewPrefs({ filters: { place: { kind: 'project', id: 'p9' } } }));
    step('a project that is not known');
    await page.pick('.ovp-place', 'all');
    step('all places');
  });

SCENARIOS['sort'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    step('shown');
    for (const value of ['name', 'status', 'created', 'priority', 'place']) {
      await page.pick('.ovp-sort', value);
      step(`sort ${value}`);
    }
    await page.click('.ovp-dir');
    step('reversed');
    await page.click('.ovp-dir');
    step('reversed back');
    await page.click('.ovp-resort');
    step('re-sort');
    await page.click('.ovp-new');
    step('the + New session button');
  });

SCENARIOS['group'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    step('shown, no groups');
    await page.pick('.ovp-group', 'folder');
    step('by folder');
    await page.click('.ovp-seg[data-pref="display"] button[data-value="carousels"]');
    step('carousels');
    await page.click('.ovp-seg[data-pref="axis"] button[data-value="down"]');
    step('carousels down');
    await page.click('.ovp-seg[data-pref="fit"] button[data-value="fit"]');
    step('fit');
    await page.click('.ovp-seg[data-pref="fit"] button[data-value="scroll"]');
    step('scroll');
    await page.click('.ovp-seg[data-pref="display"] button[data-value="sections"]');
    step('sections');
    await page.click('.ovp-seg[data-pref="display"]');
    step('a click between the buttons');
    await page.pick('.ovp-group', 'project');
    step('by project');
    await page.pick('.ovp-group', 'none');
    step('no groups again');
  });

SCENARIOS['layout'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    step('shown');
    for (const value of ['grid-down', 'grid-across', 'rows', 'columns', 'grid-fit']) {
      await page.pick('.ovp-layout', value);
      step(`layout ${value}`);
    }
    await page.commit('.ovp-cols', '4');
    step('columns 4');
    await page.commit('.ovp-rows', '3');
    step('rows 3');
    await page.commit('.ovp-cols', '99');
    step('columns past the limit');
    await page.commit('.ovp-cols', 'abc');
    step('columns, not a number');
    await page.commit('.ovp-rows', '  ');
    step('rows, blank');
    await page.click('.ovp-reset-view');
    step('reset view');
  });

SCENARIOS['sliders'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    await page.pick('.ovp-layout', 'columns');
    step('columns: the width is used');
    await page.type('.ovp-card-width', '800');
    step('width dragged, not drawn yet');
    await page.type('.ovp-card-width', '900');
    await page.env.tick(20);
    step('width settled a frame later');
    await page.pick('.ovp-layout', 'rows');
    step('rows: the height is used');
    await page.type('.ovp-card-height', '500');
    await page.env.tick(20);
    step('height');
    await page.pick('.ovp-layout', 'grid-fit');
    step('grid fit: neither');
    await page.env.run((win) => {
      win.setOverviewPrefs({ group: { by: 'folder', display: 'carousels' } });
    });
    step('carousels use both');
    // The slider in the hand is left alone by a redraw.
    await page.env.run((win) => {
      const slider = win.document.querySelector('.ovp-card-width');
      slider.focus();
      slider.value = '1000';
      win.refreshOverviewPanel();
    });
    step('a focused slider keeps its value');
    await page.env.run((win) => {
      win.document.querySelector('.ovp-cols').focus();
      win.document.querySelector('.ovp-cols').value = '7';
      win.refreshOverviewPanel();
    });
    step('a focused field keeps its value');
  });

SCENARIOS['search-typing'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    step('shown');
    await page.type('.ovp-search-input', 'alpha');
    step('typed: the clear button shows, nothing searched yet');
    await page.env.tick(100);
    step('100 ms');
    await page.env.tick(150);
    await page.env.settle();
    step('after the debounce: a search');
    await page.setResults({ total: 3, runningIds: ['s1', 's2', 's1'] });
    await page.env.run((win) => win.refreshOverviewResults());
    step('results counted by the page');
    await page.press('.ovp-search-input', 'Enter');
    step('Enter searches now');
    await page.type('.ovp-search-input', 'refactor');
    await page.press('.ovp-search-input', 'Enter');
    step('a new query');
    await page.press('.ovp-search-input', 'Escape');
    step('Escape clears the search');
    await page.type('.ovp-search-input', 'docs');
    await page.press('.ovp-search-input', 'Enter');
    await page.click('.ovp-search-clear');
    step('the clear button ends it');
    await page.type('.ovp-search-input', 'tidy');
    await page.press('.ovp-search-input', 'a');
    step('another key does nothing');
  });

SCENARIOS['search-messages'] = (golden) =>
  steps(
    golden,
    async (page, step) => {
      await page.showTab();
      await page.check('.ovp-in-messages', true);
      step('search in messages on');
      await page.type('.ovp-search-input', 'release');
      await page.press('.ovp-search-input', 'Enter');
      step('searched: messages from 3 characters');
      await page.type('.ovp-search-input', 'al');
      await page.press('.ovp-search-input', 'Enter');
      step('two characters: titles and folders only');
      await page.type('.ovp-search-input', 'release');
      await page.press('.ovp-search-input', 'Enter');
      await page.pick('.ovp-which', 'last');
      step('Last');
      await page.commit('.ovp-n', '5');
      step('n 5');
      await page.commit('.ovp-n', '50');
      step('n past the limit');
      await page.pick('.ovp-which', 'all');
      step('All: no count');
      await page.check('.ovp-in-messages', false);
      step('messages off, the search runs again');
    },
    {
      results: {
        searchSessions: (/** @type {string} */ query) => Promise.resolve(query.includes('release') ? ['s3', 's5'] : []),
      },
    },
  );

SCENARIOS['search-results-bar'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    await page.type('.ovp-search-input', 'alpha');
    await page.press('.ovp-search-input', 'Enter');
    step('searching, the page has not counted yet');
    await page.setResults({ total: 1, runningIds: [] });
    await page.env.run((win) => win.refreshOverviewTab());
    step('one result, none running');
    await page.setResults({ total: 4, runningIds: ['s1', 's2', 's2'] });
    await page.env.run((win) => win.refreshOverviewTab());
    step('four results, two running');
    await page.env.run((win) => win.leaveOutOfOverviewSearch(['s1', 's2']));
    step('two left out');
    await page.env.run((win) => win.leaveOutOfOverviewSearch(['s3']));
    step('three left out');
    await page.click('.ovp-restore');
    step('restored');
    await page.click('.ovp-stop');
    step('stop: confirmed');
    await page.env.run((win) => {
      win.confirmAnswer = false;
    });
    await page.click('.ovp-stop');
    step('stop: refused');
    await page.setResults(null);
    await page.env.run((win) => win.leaveOutOfOverviewSearch(['s3']));
    step('the page closed, one left out');
    await page.env.run((win) => {
      win.refreshOverviewResults();
    });
    step('results refreshed');
    await page.env.run((win) => win.stopOverviewResults());
    step('stop with no render');
    await page.press('.ovp-search-input', 'Escape');
    step('the search ended');
  });

SCENARIOS['search-stop-busy'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.env.run((win) => {
      for (const id of ['s1', 's2', 's3']) win.openSessions.set(id, { session: win.sessionMap.get(id) });
      win.sessionBusyState.set('s2', true);
      win.sessionBusyState.set('s3', false);
    });
    await page.showTab();
    await page.type('.ovp-search-input', 'a');
    await page.press('.ovp-search-input', 'Enter');
    await page.setResults({ total: 3, runningIds: ['s1', 's2', 's3', 'gone'] });
    await page.env.run((win) => win.refreshOverviewTab());
    step('three running');
    await page.click('.ovp-stop');
    step('stopped after a confirmation');
    await page.env.run((win) => win.sessionMap.clear());
    await page.env.run((win) => win.openSessions.clear());
    await page.click('.ovp-stop');
    step('nothing to stop');
  });

SCENARIOS['search-keep-and-rekey'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.env.run((win) => win.keepInOverviewSearch('n0'));
    step('nothing to keep without a search');
    await page.showTab();
    await page.type('.ovp-search-input', 'alpha');
    await page.press('.ovp-search-input', 'Enter');
    step('searched');
    await page.env.run((win) => win.keepInOverviewSearch('n1'));
    step('a session started during the search is a result');
    await page.type('.ovp-search-input', 'alpha ');
    await page.press('.ovp-search-input', 'Enter');
    step('the same query keeps it');
    await page.env.emit('onSessionDetected', 'n1', 'r1');
    await page.env.emit('onSessionForked', 's1', 'f1');
    step('re-keyed: the old ids stay');
    await page.env.run((win) => win.leaveOutOfOverviewSearch(['s2']));
    await page.env.emit('onSessionForked', 's2', 'f2');
    step('a session left out is left out under its new id');
    await page.env.emit('onSessionDetected', 's2', 's2');
    await page.env.emit('onSessionDetected', '', 'x');
    await page.env.emit('onSessionDetected', 'x', '');
    step('same, empty or missing ids change nothing');
    await page.type('.ovp-search-input', 'refactor');
    await page.press('.ovp-search-input', 'Enter');
    step('a new query starts afresh');
  });

SCENARIOS['search-leave-out-items'] = (golden) =>
  steps(golden, async (page, step) => {
    const items = (/** @type {import('./types').OverviewWindow} */ win, /** @type {(string | null)[] | undefined} */ ids) => win.overviewLeaveOutItems(ids).map((item) => (item.sep ? '-' : `${item.label} ${item.icon}`));
    const /** @type {Record<string, string[]>} */ out = {};
    out.none = await page.env.run((win) => items(win, ['s1']));
    await page.showTab();
    await page.type('.ovp-search-input', 'alpha');
    await page.press('.ovp-search-input', 'Enter');
    out.searching = await page.env.run((win) => items(win, ['s1', '', null, 's2']));
    out.empty = await page.env.run((win) => items(win, []));
    out.undefined = await page.env.run((win) => items(win, undefined));
    await page.env.run((win) => win.overviewLeaveOutItems(['s1', 's2'])[1]?.onClick());
    step('the item takes the sessions off the page');
    return { out };
  });

SCENARIOS['pure-helpers'] = (golden) =>
  steps(golden, async (page) => {
    const call = (/** @type {string} */ code) => page.env.run((win) => JSON.parse(JSON.stringify(win.eval(code))));
    const /** @type {Record<string, unknown>} */ out = {};
    out.cli = [await call('overviewCliChoices(null, [])'), await call('overviewCliChoices(["claude"], [])'), await call('overviewCliChoices(["claude"], ["opencode"])'), await call('overviewCliChoices([], [])')];
    out.place = [await call('overviewPlaceChoices(null)'), await call('overviewPlaceChoices({ kind: "folder", path: "/demo/gone/away" })'), await call('overviewPlaceChoices({ kind: "project", id: "p9" })'), await call('overviewPlaceChoices({ kind: "project", id: "p3" })')];
    out.value = [
      await call('overviewPlaceValue(null)'),
      await call('overviewPlaceValue({ kind: "folder", path: "/a/b" })'),
      await call('overviewPlaceValue({ kind: "project", id: "p1" })'),
      await call('overviewPlaceFromValue("all")'),
      await call('overviewPlaceFromValue("folder:/a/b")'),
      await call('overviewPlaceFromValue("project:p1")'),
      await call('overviewPlaceFromValue("folder:")'),
    ];
    out.summary = [await call('overviewSearchSummary(null)'), await call('overviewSearchSummary({ total: 0, runningIds: [] })'), await call('overviewSearchSummary({ total: 3, runningIds: ["b", "c", "b"] })')];
    out.folderFor = [await call('overviewFolderFor("/demo/alpha")'), await call('overviewFolderFor("/demo/other/new")')];
    out.constants = await call('({ debounce: OVP_SEARCH_DEBOUNCE_MS, min: OVP_MESSAGE_SEARCH_MIN, projects: OVP_MENU_PROJECTS, folders: OVP_MENU_FOLDERS })');
    // Searching by titles and folder names, from the first character.
    const /** @type {(query: string) => Promise<unknown>} */ ids = async (query) =>
        page.env.run(async (win) => {
          await win.runOverviewSearch(query);
          return JSON.parse(JSON.stringify(win.eval('overviewSearch && { query: overviewSearch.query, ids: [...overviewSearch.ids].sort() }')));
        });
    out.search = {
      al: await ids('al'),
      alpha: await ids('  Alpha '),
      folder: await ids('beta'),
      none: await ids('zzz'),
      empty: await ids('   '),
    };
    return out;
  });

require('./panel-scenarios-menus');

module.exports = { SCENARIOS };
