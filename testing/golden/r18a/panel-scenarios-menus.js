// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Session Overview's panel: the + New session menu and popover, the project's popover, redraws and saved choices.
// Part of panel-scenarios.js, which loads it after its own scenarios.
const { SCENARIOS, steps } = require('./panel-scenarios-base');

SCENARIOS['new-session-menu'] = (golden) =>
  steps(
    golden,
    async (page, step) => {
      await page.showTab();
      await page.click('.ovp-new');
      step('the menu: projects, recent folders, Choose folder');
      const menu = () => page.w.lastMenu;
      // A recent folder starts the folder's popover, kept inside the window.
      await page.env.run(() =>
        menu()
          .find((item) => item.label === 'alpha' || (item.label || '').endsWith('alpha'))
          ?.onClick(),
      );
      step('a recent folder');
      await page.env.settle();
      step('popover kept inside the window', 'body > .new-session-popover');
      await page.env.run(() =>
        menu()
          .find((item) => item.label === 'Choose folder…')
          ?.onClick(),
      );
      step('Choose folder…');
      await page.env.run((win) => win.lastAddOptions.onAdded('/demo/alpha'));
      step('a known folder added');
      await page.env.run((win) => win.lastAddOptions.onAdded('/demo/brand/new'));
      step('a new folder added');
    },
    {},
  );

SCENARIOS['new-session-menu-empty'] = (golden) =>
  steps(
    golden,
    async (page, step) => {
      await page.env.run((win) => {
        win.cachedProjects = [];
        win.cachedProjectTree = { projects: [] };
      });
      await page.showTab();
      await page.click('.ovp-new');
      step('only Choose folder');
      await page.env.run((win) => {
        win.cachedProjectTree = undefined;
        win.cachedProjects = undefined;
      });
      await page.click('.ovp-new');
      step('nothing cached');
    },
    { sessions: 0 },
  );

SCENARIOS['new-session-menu-many'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.env.run((win) => {
      win.cachedProjectTree = { projects: Array.from({ length: 16 }, (/** @type {unknown} */ _, i) => ({ id: `q${i}`, name: `Project ${i}`, path: `/demo/q${i}`, starred: i < 2, snoozed: i > 12 })) };
      win.cachedProjects = Array.from({ length: 9 }, (/** @type {unknown} */ _, i) => ({
        projectPath: `/demo/f${i}`,
        sessions: [{ sessionId: `x${i}`, modified: new Date(Date.UTC(2026, 5, 1 + (i % 4), 9)).toISOString() }],
      })).concat([{ projectPath: '', sessions: [] }]);
    });
    await page.showTab();
    await page.click('.ovp-new');
    step('twelve projects, six folders');
  });

SCENARIOS['new-session-popover'] = (golden) =>
  steps(golden, async (page, step) => {
    const open = (/** @type {string} */ path, /** @type {string} */ left) =>
      page.env.run((win) => {
        for (const old of win.document.querySelectorAll('.new-session-popover')) old.remove();
        win.showOverviewNewSessionPopover({ projectPath: path }, win.document.getElementById('main'));
        const popover = win.document.querySelector('.new-session-popover');
        popover.style.left = left;
      });
    await open('/demo/alpha', '1500px');
    await page.env.settle();
    step('past the edge', '.new-session-popover');
    await page.env.run((win) => {
      win.document.querySelector('.new-session-popover').style.left = '1500px';
    });
    await page.env.settle();
    step('laid out again when its style changes', '.new-session-popover');
    await page.env.run((win) => {
      win.document.querySelector('.new-session-popover').style.left = '300px';
    });
    await page.env.settle();
    step('one that fits stays', '.new-session-popover');
    await page.env.run((win) => {
      win.innerWidth = 100;
      win.document.querySelector('.new-session-popover').style.left = '300px';
    });
    await page.env.settle();
    step('a narrow window: 8px', '.new-session-popover');
    await page.env.run((win) => {
      for (const old of win.document.querySelectorAll('.new-session-popover')) {
        old.remove();
      }
      win.showNewSessionPopover = () => {};
      win.showOverviewNewSessionPopover({ projectPath: '/demo/x' }, null);
    });
    step('no popover made: nothing to keep inside');
  });

SCENARIOS['project-popover'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    step('the sidebar panel');
    await page.env.run((win) => {
      win.setOverviewScope({ projectId: 'p1' });
      win.showOverviewPanelIn(win.document.getElementById('bar-popover'));
    });
    step('in a project: its popover', '#bar-popover');
    await page.env.run((win) => {
      win.document.getElementById('overview-panel').hidden = false;
    });
    await page.pick('#bar-popover .ovp-sort', 'name');
    step('a choice goes to the project prefs', '#bar-popover');
    await page.pick('#bar-popover .ovp-place', 'folder:/demo/alpha/.claude/worktrees/spike');
    step('a folder of the project', '#bar-popover');
    await page.env.run((win) => {
      win.refreshOverviewPanel();
    });
    step('refreshed', '#bar-popover');
    await page.env.run((win) => win.hideOverviewPanelIn(win.document.getElementById('bar-popover')));
    step('given back to the sidebar');
    await page.env.run((win) => {
      win.setOverviewScope(null);
      win.refreshOverviewPanel();
    });
    step('the sidebar again, drawn anew');
    await page.env.run((win) => win.hideOverviewPanelIn(win.document.getElementById('overview-panel')));
    step('hide with another element: nothing');
  });

SCENARIOS['project-popover-one-folder'] = (golden) =>
  steps(
    golden,
    async (page, step) => {
      await page.env.run((win) => {
        win.setOverviewScope({ projectId: 'p2' });
        win.showOverviewPanelIn(win.document.getElementById('bar-popover'));
      });
      step('a project with one folder: no Folder field', '#bar-popover');
      await page.env.run((win) => win.setOverviewPrefs({ filters: { place: { kind: 'folder', path: '/demo/beta' } } }));
      step('a folder chosen: the field shows', '#bar-popover');
    },
    { sessions: 4 },
  );

SCENARIOS['panel-host'] = (golden) =>
  steps(golden, async (page, step) => {
    const host = () =>
      page.env.run((win) => ({
        host: win.overviewPanelHost() && win.overviewPanelHost()?.id,
        shown: win.overviewPanelShown(),
      }));
    const /** @type {Record<string, unknown>} */ out = { before: await host() };
    await page.showTab();
    out.sidebar = await host();
    await page.env.run((win) => win.showOverviewPanelIn(win.document.getElementById('bar-popover')));
    out.popover = await host();
    await page.env.run((win) => win.document.getElementById('bar-popover').remove());
    out.popoverGone = await host();
    await page.env.run((win) => {
      win.document.getElementById('overview-panel').hidden = true;
    });
    out.hidden = await host();
    await page.env.run((win) => win.showOverviewPanelIn(null));
    step('showOverviewPanelIn(null) does nothing');
    return { out };
  });

SCENARIOS['page-observer'] = (golden) =>
  steps(
    golden,
    async (page, step) => {
      await page.showTab();
      await page.type('.ovp-search-input', 'alpha');
      await page.press('.ovp-search-input', 'Enter');
      await page.setResults({ total: 2, runningIds: ['s1'] });
      await page.env.run((win) => win.refreshOverviewTab());
      step('a search with results');
      // The page mounts as a child of #main: the bar is drawn again from what it counted.
      await page.setResults({ total: 5, runningIds: ['s1', 's2', 's3'] });
      await page.env.run((win) => {
        win.document.getElementById('main').appendChild(win.document.createElement('div'));
      });
      await page.env.settle();
      step('the page mounted');
      await page.setResults(null);
      await page.env.run((win) => {
        win.document.getElementById('main').replaceChildren();
      });
      await page.env.settle();
      step('the page unmounted');
    },
    { tab: 'sessions' },
  );

SCENARIOS['redraw'] = (golden) =>
  steps(golden, async (page, step) => {
    await page.showTab();
    const first = await page.env.run((win) => win.document.querySelector('.ovp-sort'));
    step('shown');
    await page.env.run((win) => {
      win.refreshOverviewPanel();
      win.renderOverviewPanel();
    });
    const second = await page.env.run((win) => win.document.querySelector('.ovp-sort'));
    step('drawn again: the same controls');
    await page.env.run((win) => {
      win.document.getElementById('overview-panel').hidden = true;
      win.refreshOverviewPanel();
    });
    step('out of sight: not drawn');
    await page.env.run((win) => {
      win.document.getElementById('overview-panel').hidden = false;
      win.renderOverviewPanel();
    });
    const third = await page.env.run((win) => win.document.querySelector('.ovp-sort'));
    step('back');
    return { sameSort: first === second && second === third };
  });

SCENARIOS['prefs-from-the-page'] = (golden) =>
  steps(
    golden,
    async (page, step) => {
      await page.showTab();
      step('shown');
      // A chip's x on the page, a keyboard choice, the prefs saved: the panel follows.
      await page.env.run((win) => win.setOverviewPrefs({ filters: { status: 'running', period: '7d', clis: ['claude', 'codex'] }, sort: { by: 'name', dir: 'asc' } }));
      step('filters and sort set elsewhere');
      await page.env.run((win) => win.setOverviewPrefs({ group: { by: 'project', display: 'carousels', axis: 'down', fit: true }, layout: { mode: 'columns', cardWidth: 700 } }));
      step('groups and layout set elsewhere');
      await page.env.run((win) => win.setOverviewPrefs({ search: { inMessages: true, which: 'all', n: 3 }, includeClosed: true, showArchived: true }));
      step('search choices, closed and archived set elsewhere');
    },
    {
      localStorage: {},
    },
  );

SCENARIOS['saved-prefs'] = (golden) =>
  steps(
    golden,
    async (page, step) => {
      await page.showTab();
      step('shown from what was saved');
    },
    {
      localStorage: {
        'overview.prefs.v1': JSON.stringify({
          version: 1,
          filters: { status: 'running', pinned: 'pinned', clis: ['claude'], period: '7d', place: { kind: 'project', id: 'p2' } },
          sort: { by: 'name', dir: 'asc' },
          group: { by: 'project', display: 'carousels', axis: 'down', fit: true, collapsed: [] },
          layout: { mode: 'grid-down', cols: 3, rows: 2, cardWidth: 640, cardHeight: 480 },
          search: { inMessages: true, which: 'last', n: 4 },
          includeClosed: true,
          showArchived: true,
        }),
      },
    },
  );
