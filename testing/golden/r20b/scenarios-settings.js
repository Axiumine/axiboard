// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The project page: the todos and the Settings tab.
// Part of scenarios.js, which says what these scenarios drive and loads them in order.
const { SCENARIOS, run, planData, filesOf, alpha, many, q, GIT } = require('./scenarios-base');
const { live, LINKS, withPlan } = require('./scenarios-plan-fake');
const { makeProject } = require('./project-page');
const { must } = require('../../must.ts');

// ---- todos ----

SCENARIOS['todos-list'] = (golden) => {
  const { opts } = withPlan({ links: LINKS });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    add('the open todos, a "Show 1 done" button, the counts', { selectors: { html: '#ws-body', metaHtml: '.ws-tabs' } });
    await page.env.click('#plan-todo-done');
    add('Show done lists the done ones too', { selectors: { html: '#ws-body' } });
    await page.env.click('#plan-todo-done');
    add('Hide done', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['todos-empty'] = (golden) =>
  run(golden, many({ plan: { p1: planData('/demo/alpha', { todos: '' }) }, files: { p1: filesOf({ 'todos.md': '' }) } }), async (page, add) => {
    await page.open('p1', 'todos');
    add('no todo at all: the hint and no Show button', { selectors: { html: '#ws-body' } });
    page.env.fake.setResult('getProjectPlan', () => Promise.resolve(planData('/demo/alpha', { todos: '- [x] only a done one\n' })));
    await page.env.run((w) => w.reloadPlanAndRender(page.project('p1'), w.planState(page.project('p1'))));
    add('only done ones: "Everything is done"', { selectors: { html: '#ws-body' } });
  });

SCENARIOS['todos-toggle'] = (golden) => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    await page.env.click('.ws-todo:nth-child(1) input');
    add('ticking a todo: set-plan-item, the files and the plan are read again; the list drops it', { selectors: { html: '#ws-body', metaHtml: '.ws-tabs' } });
    await page.env.click('#plan-todo-done');
    await page.env.click('.ws-todo.done input');
    add('unticking a done one with Show done on', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['todos-toggle-error'] = (golden) => {
  const { opts } = withPlan({}, { results: { ...live('/demo/alpha').results, applyPlanOps: () => Promise.resolve({ error: 'Cannot change the todos.' }) } });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    await page.env.click('.ws-todo:nth-child(1) input');
    add('a refused tick: the dialog, the box back as it was', { selectors: { html: '#ws-body' }, extra: { checked: q(page, '.ws-todo:nth-child(1) input').checked, disabled: q(page, '.ws-todo:nth-child(1) input').disabled } });
  });
};

SCENARIOS['todos-add'] = (golden) => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    await page.env.click('#plan-todo-add');
    add('Add opens an input at the top of the list, focused', { selectors: { html: '#ws-body' }, extra: { active: page.doc.activeElement?.className } });
    await page.env.click('#plan-todo-add');
    add('a second click adds no second input', { selectors: { html: '#ws-body' } });
    await page.env.keydown('.ws-todo-input', 'Enter');
    add('Enter with nothing typed does nothing', { selectors: { html: '#ws-body' } });
    await page.env.keydown('.ws-todo-input', 'Escape');
    add('Escape removes the input', { selectors: { html: '#ws-body' } });
    await page.env.click('#plan-todo-add');
    await page.env.input('.ws-todo-input', '  Ship the beta  ');
    await page.env.keydown('.ws-todo-input', 'Enter');
    add('Enter with a text: append-plan-item, the plan is read again, the list shows it', { selectors: { html: '#ws-body', metaHtml: '.ws-tabs' } });
  });
};

SCENARIOS['todos-add-error'] = (golden) => {
  const { opts } = withPlan({}, { results: { ...live('/demo/alpha').results, applyPlanOps: () => Promise.resolve({ error: 'The todos are read only.' }) } });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    await page.env.click('#plan-todo-add');
    await page.env.input('.ws-todo-input', 'Cannot be written');
    await page.env.keydown('.ws-todo-input', 'Enter');
    add('a refused add: the dialog, the input enabled with its text', { selectors: { html: '#ws-body' }, extra: { disabled: q(page, '.ws-todo-input').disabled, value: q(page, '.ws-todo-input').value } });
  });
};

SCENARIOS['todos-edit-and-start'] = (golden) => {
  const { opts } = withPlan({ links: LINKS });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'todos');
    await page.env.dispatch('.ws-todo:nth-child(1) .ws-todo-text', 'dblclick', {}, 'MouseEvent');
    await page.env.input('.ws-todo-edit', 'Write the release notes');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('editing a todo: edit-plan-item (todos), the files are read again', { selectors: { html: '#ws-body' } });
    page.log.splice(0);
    await page.env.click('.ws-todo:nth-child(2) .ws-item-start');
    add('Start on a todo: the menu');
    await page.menuClick('Codex');
    add('launched with the todo prompt');
    await page.env.click('.ws-todo:nth-child(2) .ws-plan-links');
    add('the badge of a todo with two sessions opens a menu');
  });
};

SCENARIOS['todos-errors'] = (golden) =>
  run(golden, many({ results: { getProjectPlan: () => Promise.resolve({ ok: false, error: 'todos.md cannot be read' }) } }), async (page, add) => {
    await page.open('p1', 'todos');
    add('the plan could not be read: the reason in place of the list', { selectors: { html: '#ws-body' } });
  });

// ---- settings: the Settings tab ----

/** Alpha as Settings shows it: every control with a value. @param {Partial<import('./types').Project>} [more] */
const configured = (more = {}) => alpha({ defaultCwd: '/demo/alpha-app', sharedBranch: false, branchName: 'work', iconUrl: 'file:///demo/icons/p1.png', ...more });

SCENARIOS['settings-render'] = (golden) =>
  run(
    golden,
    {
      projects: [
        alpha({ git: undefined }),
        configured({
          id: 'p2',
          name: 'Configured',
          slug: 'configured',
          root: '/demo/configured',
          snoozedUntil: '2026-03-01T08:30:00.000Z',
          status: 'done',
          folders: [{ path: '/demo/elsewhere/lib', mode: 'in-place' }],
          tracks: [{ id: 'tx', name: 'Only <track>', cwd: '/demo/elsewhere', cli: 'gemini', status: 'done', sessions: [] }],
          sessions: [],
        }),
        makeProject('p3', { name: 'Plain', root: '/demo/plain' }),
      ],
      git: { p1: GIT },
    },
    async (page, add) => {
      const body = { html: '#ws-body' };
      await page.open('p1', 'settings');
      add('Settings of a project with folders, tracks, a shared branch and no icon', { selectors: body });
      await page.open('p2', 'settings');
      add('a snoozed, done project with its own folder, branch, icon and a track with an unknown CLI', { selectors: body });
      await page.open('p3', 'settings');
      add('a plain project: no folders, no tracks', { selectors: body });
    },
  );

SCENARIOS['settings-name'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1', 'settings');
    const body = { html: '#ws-body' };
    page.log.splice(0);
    q(page, '#ws-set-name').focus();
    await page.env.input('#ws-set-name', 'Alpha two');
    await page.env.keydown('#ws-set-name', 'Enter');
    add('Enter blurs the field and saves: update-project, the "Saved" mark, the list refreshes', { selectors: body });
    await page.env.tick(1500);
    add('the mark is still on at 1.5 s', { selectors: body });
    await page.env.tick(200);
    add('and gone after 1.6 s', { selectors: body });
    q(page, '#ws-set-name').focus();
    await page.env.input('#ws-set-name', '   ');
    q(page, '#ws-set-name').blur();
    add('an empty name goes back to the old one and asks nothing', { selectors: body, extra: { value: q(page, '#ws-set-name').value } });
    q(page, '#ws-set-name').focus();
    await page.env.input('#ws-set-name', 'Alpha two');
    q(page, '#ws-set-name').blur();
    add('the same name asks nothing', { selectors: body });
    page.env.fake.setResult('updateProject', () => Promise.resolve({ error: 'That name is taken.' }));
    q(page, '#ws-set-name').focus();
    await page.env.input('#ws-set-name', 'Beta');
    q(page, '#ws-set-name').blur();
    await page.env.settle();
    add('a refused name: the dialog and the field back', { selectors: body, extra: { value: q(page, '#ws-set-name').value } });
  });

SCENARIOS['settings-icon'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1', 'settings');
    const body = { html: '#ws-body' };
    page.log.splice(0);
    await page.env.click('#ws-set-icon');
    add('Choose image with no file picked does nothing', { selectors: body });
    page.w.__pickedIcon = 'FILE';
    await page.env.click('#ws-set-icon');
    add('a picked file is made into a picture and saved: set-project-icon, both trees updated, the page drawn again, the list refreshed', { selectors: body });
    await page.env.click('#ws-set-icon-remove');
    add('Remove goes back to the initials', { selectors: body });
    page.w.__iconError = 'That image is too small.';
    await page.env.click('#ws-set-icon');
    add('a picture that cannot be made: the dialog', { selectors: body });
    page.w.__iconError = undefined;
    page.env.fake.setResult('setProjectIcon', () => Promise.resolve({ error: 'Cannot save the picture.' }));
    await page.env.click('#ws-set-icon');
    add('a picture main refuses: the dialog and nothing redrawn', { selectors: body });
  });

SCENARIOS['settings-buttons'] = (golden) =>
  run(golden, many({ plan: { p1: planData('/demo/alpha') } }), async (page, add) => {
    const project = page.project('p1');
    project.snoozedUntil = '2026-02-01T09:00:00.000Z';
    await page.open('p1', 'settings');
    add('Settings opened: the language servers list is handed its box and its button', { selectors: { html: '#ws-set-lsp' } });
    await page.env.click('#ws-set-open');
    add('the project folder opens in the file manager');
    await page.env.click('#ws-set-folders .ws-frow[data-path="/demo/alpha-app"] .ws-item-open');
    add("a folder's Open");
    await page.env.click('#ws-set-folders .ws-frow[data-path="/demo/alpha-wt"] .ws-item-x');
    add("a folder's Detach");
    await page.env.click('#ws-set-attach');
    add('Attach folder');
    await page.env.click('#ws-set-new-track');
    add('New track');
    await page.env.click('#ws-set-status');
    add('Mark as done');
    await page.env.click('#ws-set-wake');
    add('Wake now of a snoozed project');
    await page.env.click('#ws-set-remove');
    add('Remove project');
  });

SCENARIOS['settings-cwd'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1', 'settings');
    const field = { html: '#ws-set-cwd' };
    add('"Sessions start in": the project folder, then each attached folder', { selectors: field });
    await page.env.change('#ws-set-cwd select', '/demo/alpha-wt');
    add('picking a folder saves it as the default', { selectors: field });
    await page.env.change('#ws-set-cwd select', '');
    add('the first option saves null', { selectors: field });
    page.env.fake.setResult('updateProject', () => Promise.resolve({ error: 'Not a folder.' }));
    await page.env.change('#ws-set-cwd select', '/demo/alpha-app');
    add('a refused folder: the dialog, no refresh', { selectors: field });
    page.project('p1').defaultCwd = '/demo/somewhere/else';
    await page.env.run((w) => w.renderOverview());
    add('a default folder that is not attached is listed with its path', { selectors: field });
  });

SCENARIOS['settings-cwd-field'] = (golden) =>
  run(golden, many(), async (page, add) => {
    const project = page.project('p1');
    /** @type {Record<string, string>} */
    const html = {};
    for (const [name, args] of /** @type {Array<[string, [string | null, string, Array<{ value: string, label: string }>]]>} */ ([
      ['none', [null, 'Project folder (alpha)', []]],
      ['current', ['/demo/alpha-app', 'Project folder (alpha)', []]],
      ['outside', ['/demo/else', 'Project default (x)', [{ value: '/demo/alpha', label: 'Project folder (alpha)' }]]],
      ['extra-twice', ['/demo/alpha-app', 'Default', [{ value: '/demo/alpha-app', label: 'Dupe' }]]],
    ])) {
      const field = await page.env.run((w) => w.buildCwdField(project, ...args, () => {}));
      html[`${name}Html`] = page.nodeHtml(field);
    }
    /** @type {Array<string | null>} */
    const picked = [];
    const field = await page.env.run((w) => w.buildCwdField(project, null, 'First', [], (value) => picked.push(value)));
    page.doc.body.appendChild(field);
    await page.env.change(must(field.querySelector('select')), '/demo/alpha-wt');
    await page.env.change(must(field.querySelector('select')), '');
    add('the select with folders, a current value outside the options and extra options; its callback gets the value or null', { extra: { ...html, picked } });
  });

SCENARIOS['settings-branch'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1', 'settings');
    const row = { html: '#ws-set-branch-row' };
    add('the worktree branch row: shared, the placeholder is the slug', { selectors: row });
    page.log.splice(0);
    q(page, '#ws-set-branch').focus();
    await page.env.input('#ws-set-branch', 'release');
    await page.env.keydown('#ws-set-branch', 'Enter');
    add('a branch name saves on Enter: sharedBranch and branchName', { selectors: row });
    await page.env.click('#ws-set-shared');
    add('turning "Same in every repo" off hides the name and saves at once', { selectors: row, extra: { display: q(page, '#ws-set-branch').style.display } });
    await page.env.click('#ws-set-shared');
    add('turning it on again', { selectors: row, extra: { display: q(page, '#ws-set-branch').style.display } });
    q(page, '#ws-set-branch').focus();
    q(page, '#ws-set-branch').blur();
    add('leaving the field unchanged saves nothing', { selectors: row });
    page.env.fake.setResult('updateProject', () => Promise.resolve({ error: 'Invalid branch name.' }));
    await page.env.input('#ws-set-branch', 'bad name');
    q(page, '#ws-set-branch').focus();
    q(page, '#ws-set-branch').blur();
    await page.env.settle();
    add('a refused branch: the dialog', { selectors: row });
  });

SCENARIOS['settings-track-rows'] = (golden) =>
  run(
    golden,
    many({
      results: {
        getHarnesses: () =>
          Promise.resolve([
            { id: 'claude', label: 'Claude', enabled: true },
            { id: 'codex', label: 'Codex', enabled: true },
            { id: 'opencode', label: 'OpenCode', enabled: false },
          ]),
      },
    }),
    async (page, add) => {
      await page.open('p1', 'settings');
      const rows = { html: '#ws-set-tracks' };
      add('a row per track: name, its folder select, CLI select (enabled CLIs, "Ask each time"), Done/Reopen, delete', { selectors: rows });
      page.log.splice(0);
      const first = '#ws-set-tracks .ws-trow:nth-child(1)';
      q(page, `${first} .ws-trow-name`).focus();
      await page.env.input(`${first} .ws-trow-name`, 'Backend v2');
      await page.env.keydown(`${first} .ws-trow-name`, 'Enter');
      add('renaming on Enter: update-track and the list refresh', { selectors: rows });
      q(page, `${first} .ws-trow-name`).focus();
      await page.env.input(`${first} .ws-trow-name`, '');
      q(page, `${first} .ws-trow-name`).blur();
      add('an empty name goes back', { selectors: rows, extra: { value: q(page, `${first} .ws-trow-name`).value } });
      await page.env.change(`${first} .ws-select:not(.ws-trow-cli)`, '/demo/alpha-app');
      add("the track's folder", { selectors: rows });
      await page.env.change(`${first} .ws-select:not(.ws-trow-cli)`, '');
      add('"Project default" saves null', { selectors: rows });
      await page.env.change(`${first} .ws-trow-cli`, 'claude');
      add('the CLI', { selectors: rows });
      await page.env.change(`${first} .ws-trow-cli`, '');
      add('"Ask each time" saves null', { selectors: rows });
      await page.env.click(`${first} .ws-trow-status`);
      add('Done goes through the flow with the track and its saver', { selectors: rows });
      await page.env.click(`#ws-set-tracks .ws-trow:nth-child(3) .ws-trow-status`);
      add('Reopen of the done track', { selectors: rows });
      await page.env.click(`${first} .ws-trow-delete`);
      add('delete asks the flow', { selectors: rows });
      page.env.fake.setResult('updateTrack', () => Promise.resolve({ error: 'Cannot rename a track in use.' }));
      q(page, `${first} .ws-trow-name`).focus();
      await page.env.input(`${first} .ws-trow-name`, 'Other');
      q(page, `${first} .ws-trow-name`).blur();
      await page.env.settle();
      add('a refused change: the dialog and no list refresh', { selectors: rows });
    },
  );

SCENARIOS['settings-track-cwd-options'] = (golden) =>
  run(golden, { projects: [alpha({ defaultCwd: '/demo/alpha-app' })] }, async (page, add) => {
    await page.open('p1', 'settings');
    add('with a project default folder a track can also pick the project folder', { selectors: { html: '#ws-set-tracks' } });
  });

SCENARIOS['settings-saved-flash'] = (golden) =>
  run(golden, many(), async (page, add) => {
    await page.open('p1', 'settings');
    const body = { html: '#ws-body' };
    await page.env.run((w) => w.flashSaved(q(page, '#ws-set-name-saved')));
    add('flashSaved marks "Saved"', { selectors: body });
    await page.env.tick(1000);
    await page.env.run((w) => w.renderOverview());
    add('a redraw within the time keeps the mark (the 600 ms left)', { selectors: body });
    await page.env.tick(599);
    add('still on 1 ms before the end', { selectors: body });
    await page.env.tick(2);
    add('off', { selectors: body });
    await page.env.run((w) => w.flashSaved(q(page, '#ws-set-branch-saved')));
    await page.env.tick(1000);
    await page.env.run((w) => w.flashSaved(q(page, '#ws-set-branch-saved')));
    await page.env.tick(1000);
    add('a second flash restarts the time', { selectors: body });
    await page.env.tick(700);
    add('off 1.6 s after the second', { selectors: body });
    await page.env.run((w) => w.flashSaved(null));
    await page.env.tick(2000);
    await page.env.run((w) => w.renderOverview());
    add('flashSaved of nothing does nothing; an old flash is not brought back', { selectors: body });
  });
