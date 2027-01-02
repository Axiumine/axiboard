// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The project page shell (legacy projects-view.js from "Main area: which project view to show" to
// the end, and project-window.js; later the TypeScript modules under views/project-page/): routing
// between the project's views, working mode, folder git, the Overview page and its tab bar, the
// project window, track cards, Plan and Todos, Settings and the Move popover.
// Driven through the page's globals and DOM events (project-page.js), so the same scenarios run
// before and after the conversion (test/project-page-golden-1.test.js to -3).
// Goldens: testing/golden/r20b/__goldens__/project-page-*.json.
//
// Every scenario returns { steps, errors }: a step is { step, html (#main, normalized), calls
// (window.api since the step before), log (what the stand-ins were called with), dialogs, storage
// (saved choices that changed), ui (the shared state's summary), focus, ...extras }. Nothing in
// them is an internal object of the file under test (planTabState, element identity, listener
// counts): the DOM, the calls and the log only, so a rewrite that reuses elements gives the same.
//
// NAMES. A scenario's name starts with its group: shell (routing, refreshing), working (the working
// layout), header (the page header), tabs (the tab bar and the hosted tabs), overview, track
// (track cards and the drawer), git (folder git state), plan, todos, settings,
// window (the project window), move (the Move popover), events (window.api events).
const { SCENARIOS, run, many, planData, q } = require('./scenarios-base');
const { live, LINKS, withPlan } = require('./scenarios-plan-fake');
const { legacyMode, planResult, iso, GOLDENS } = require('./project-page');

// Each module adds its scenarios to SCENARIOS, in this order; the plan tab's are here.
require('./scenarios-shell');
require('./scenarios-header');

// ---- plan ----

SCENARIOS['plan-loading'] = (golden) => {
  /** @type {(value: unknown) => void} */
  let release = () => {};
  /** @type {Promise<unknown>} */ const pending = new Promise((resolve) => {
    release = resolve;
  });
  return run(golden, many({ results: { getProjectPlan: () => pending } }), async (page, add) => {
    await page.open('p1', 'plan');
    add('the first look at a project has nothing to show: "Loading the plan…"', { selectors: { html: '#ws-body' } });
    release(planData('/demo/alpha'));
    await page.env.settle();
    add('the plan arrived: the phases are drawn and the tab meta counts them', { selectors: { html: '.ws-tabs', bodyHtml: '#ws-body' } });
  });
};

SCENARIOS['plan-phases'] = (golden) => {
  const { opts } = withPlan({ links: LINKS });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    add('the phases: the next one is open by default, a done one folded, an empty one has no chevron', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase:nth-child(1) .ws-phase-head');
    add('a click on a folded phase opens it', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase:nth-child(1) .ws-phase-head');
    add('and folds it again', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase.next .ws-phase-head');
    add('the next phase can be folded', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-head');
    add('a phase with no items does nothing', { selectors: { html: '#ws-body' } });
    await page.env.run((w) => w.renderOverview());
    add('drawn again: the choices are kept', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-toggle-item'] = (golden) => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    add('the plan', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase:nth-child(2) .ws-phase-item:nth-child(2) input');
    add('ticking an item: set-plan-item, then the plan and the files are read again and drawn', { selectors: { html: '#ws-body', metaHtml: '.ws-tabs' } });
    await page.env.click('.ws-phase:nth-child(2) .ws-phase-item:nth-child(3) input');
    add('ticking the last open item makes the phase done and moves "next"', { selectors: { html: '#ws-body', metaHtml: '.ws-tabs' } });
    await page.env.click('.ws-phase:nth-child(2) .ws-phase-item:nth-child(1) input');
    add('unticking an item', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-toggle-phase'] = (golden) => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-box');
    add('the heading checkbox of the last phase ticks the whole phase', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-box');
    add('and unticks it', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-toggle-error'] = (golden) => {
  const { opts } = withPlan({}, { results: { ...live('/demo/alpha').results, applyPlanOps: () => Promise.resolve({ error: 'The plan changed meanwhile.' }) } });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(2) input');
    add('a refused tick: the dialog, the box back as it was and enabled', { selectors: { html: '#ws-body' }, extra: { checked: q(page, '.ws-phase.next .ws-phase-item:nth-child(2) input').checked, disabled: q(page, '.ws-phase.next .ws-phase-item:nth-child(2) input').disabled } });
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-box');
    add('a refused phase tick', { selectors: { html: '#ws-body' }, extra: { checked: q(page, '.ws-phase:nth-child(3) .ws-phase-box').checked } });
  });
};

SCENARIOS['plan-inline-edit'] = (golden) => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    const text = '.ws-phase.next .ws-phase-item:nth-child(2) .ws-todo-text';
    await page.env.dispatch(text, 'dblclick', {}, 'MouseEvent');
    add('a double click turns the text into an input holding it', { selectors: { html: '#ws-body' }, extra: { focus2: page.doc.activeElement?.className } });
    await page.env.keydown('.ws-todo-edit', 'Escape');
    add('Escape puts the text back', { selectors: { html: '#ws-body' } });
    await page.env.dispatch(text, 'dblclick', {}, 'MouseEvent');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('Enter with the same text puts it back and asks nothing', { selectors: { html: '#ws-body' } });
    await page.env.dispatch(text, 'dblclick', {}, 'MouseEvent');
    await page.env.input('.ws-todo-edit', '   ');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('Enter with an empty text puts the old one back', { selectors: { html: '#ws-body' } });
    await page.env.dispatch(text, 'dblclick', {}, 'MouseEvent');
    await page.env.dispatch('.ws-todo-edit', 'blur', {}, 'FocusEvent');
    add('leaving the field puts the text back', { selectors: { html: '#ws-body' } });
    await page.env.dispatch(text, 'dblclick', {}, 'MouseEvent');
    await page.env.input('.ws-todo-edit', 'The new screens');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('Enter with a new text: apply-plan-ops (set_text), the item shows the new text, the plan is read again', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-inline-edit-error'] = (golden) => {
  const { opts } = withPlan({}, { results: { ...live('/demo/alpha').results, applyPlanOps: () => Promise.resolve({ error: 'Nothing to edit there.' }) } });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.dispatch('.ws-phase.next .ws-phase-item:nth-child(2) .ws-todo-text', 'dblclick', {}, 'MouseEvent');
    await page.env.input('.ws-todo-edit', 'Something else');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('a refused edit: the dialog, the field enabled and focused with the new text', { selectors: { html: '#ws-body' }, extra: { disabled: q(page, '.ws-todo-edit').disabled, active: page.doc.activeElement === q(page, '.ws-todo-edit') } });
  });
};

SCENARIOS['plan-start-menus'] = (golden) => {
  const { opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    page.log.splice(0);
    await page.env.click('.ws-phase.next .ws-phase-start');
    add('Start on a phase: a head, one row per CLI, and the open tracks with their own rows');
    await page.menuClick('Claude');
    add('a CLI row launches with the phase prompt, filed under the phase');
    await page.env.click('.ws-phase.next .ws-phase-start');
    await page.menuClick('Backend', 'Codex');
    add("a CLI of a track launches in the track's folder");
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(2) .ws-item-start');
    add('Start on an item: the same menu');
    await page.menuClick('Claude');
    add('with the item prompt');
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-start');
    await page.menuClick('Codex');
    add('a phase with no open items has a shorter prompt');
    add('a done phase has no Start button', { extra: { starts: page.doc.querySelectorAll('.ws-phase.done .ws-phase-start').length } });
  });
};

SCENARIOS['plan-links'] = (golden) => {
  const { opts } = withPlan({ links: LINKS });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    add('badges: a phase with two known sessions and a vanished one, an item with one, a done phase', { selectors: { html: '#ws-body' } });
    await page.env.click('.ws-phase.next .ws-phase-head .ws-plan-links');
    add('a badge with several sessions opens a menu: head and one row per session with its hint');
    await page.menuClick('Session s1');
    add('a row selects that session');
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(2) .ws-plan-links');
    add('a badge with one session selects it right away');
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(2) .ws-plan-links');
    add('and the phase did not fold (the click stays on the badge)', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-states'] = (golden) => {
  const variants = /** @type {Array<[string, () => Promise<unknown>]>} */ ([
    ['rejects', () => Promise.reject(new Error('main did not answer'))],
    ['not ok', () => Promise.resolve({ ok: false })],
    ['not ok with a reason', () => Promise.resolve({ ok: false, error: 'plan-tracker.md is unreadable' })],
    ['no plan yet', () => Promise.resolve(planResult('/demo/alpha'))],
    ['a tracker with phases but no items', () => Promise.resolve(planData('/demo/alpha', { tracker: '## Phase 1\n\n## Phase 2\n' }))],
    ['everything done', () => Promise.resolve(planData('/demo/alpha', { tracker: '## A\n- [x] one\n## B\n- [x] two\n' }))],
  ]);
  return run(golden, many(), async (page, add) => {
    await page.open('p1', 'plan');
    for (const [label, fn] of variants) {
      page.env.fake.setResult('getProjectPlan', fn);
      await page.env.run((w) => w.reloadPlanAndRender(page.project('p1'), w.planState(page.project('p1'))));
      add(`the Plan tab when get-project-plan ${label}`, { selectors: { html: '#ws-body' } });
    }
  });
};

SCENARIOS['plan-refresh'] = (golden) => {
  const { store, opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    add('the plan', { selectors: { html: '#ws-body' } });
    const body = page.doc.getElementById('ws-body');
    await page.env.run((w) => w.renderPlanTab(page.project('p1'), body, 'plan'));
    add('a refresh that changed nothing: the same page', { selectors: { html: '#ws-body' } });
    store.links.push({ file: 'plan', itemText: 'Phase 1: Setup', sessionId: 's2', kind: 'ticked', at: iso(5) });
    await page.env.run((w) => w.renderPlanTab(page.project('p1'), body, 'plan'));
    add('a refresh with a new link redraws: the badge appears', { selectors: { html: '#ws-body' } });
    // The answer arrives after the user left for another tab: nothing is drawn under it.
    /** @type {(value: unknown) => void} */
    let release = () => {};
    page.env.fake.setResult(
      'getProjectPlan',
      () =>
        new Promise((resolve) => {
          release = resolve;
        }),
    );
    await page.env.run((w) => w.renderPlanTab(page.project('p1'), body, 'plan'));
    await page.env.click('.ws-tab[data-tab="settings"]');
    release(planData('/demo/alpha', { tracker: '## Late\n- [ ] nothing\n' }));
    await page.env.settle();
    add('the answer came after the user went to Settings: Settings stays', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-delete-undo'] = (golden) => {
  const { store, opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(2) .ws-item-more');
    add('the "…" of an item: edit, move, delete');
    await page.menuClick('Delete');
    add('Delete: apply-plan-ops (delete), the item is gone, the Undo bar says which', { selectors: { html: '#ws-body' }, extra: { tracker: store.text['plan-tracker.md'] } });
    await page.env.click('#plan-undo');
    add('Undo: apply-plan-ops (restore), the item is back, the bar is gone', { selectors: { html: '#ws-body' }, extra: { tracker: store.text['plan-tracker.md'] } });
    await page.env.click('.ws-phase:nth-child(1) .ws-phase-more');
    await page.menuClick('Delete the phase');
    add('deleting a phase takes its items along', { selectors: { html: '#ws-body' } });
    await page.env.click('#plan-undo-close');
    add('the bar can be dismissed', { selectors: { html: '#ws-body' } });
  });
};

SCENARIOS['plan-add-and-move'] = (golden) => {
  const { store, opts } = withPlan();
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.click('#plan-phase-add');
    add('+ Phase opens a field under the phases', { selectors: { html: '#ws-phases' } });
    await page.env.input('.ws-todo-input', 'Phase 4: Celebrate');
    await page.env.keydown('.ws-todo-input', 'Enter');
    add('Enter: apply-plan-ops (add_phase), the phase is last', { selectors: { html: '#ws-phases' }, extra: { tracker: store.text['plan-tracker.md'] } });
    await page.env.click('.ws-phase:nth-child(3) .ws-phase-more');
    await page.menuClick('Add an item');
    add('Add an item opens the phase with a field in it', { selectors: { html: '.ws-phase:nth-child(3)' } });
    await page.env.input('.ws-todo-input', 'Tag the release');
    await page.env.keydown('.ws-todo-input', 'Enter');
    add('Enter: apply-plan-ops (add_item)', { selectors: { html: '.ws-phase:nth-child(3)' }, extra: { tracker: store.text['plan-tracker.md'] } });
    await page.env.click('.ws-phase.next .ws-phase-item:nth-child(3) .ws-item-more');
    await page.menuClick('Move up');
    add('Move up: apply-plan-ops (move after the item two places up)', { selectors: { html: '.ws-phase.next' }, extra: { tracker: store.text['plan-tracker.md'] } });
    await page.env.click('.ws-phase.next .ws-phase-more');
    await page.menuClick('Rename');
    await page.env.input('.ws-todo-edit', 'Phase 2: Build it');
    await page.env.keydown('.ws-todo-edit', 'Enter');
    add('Rename: the title becomes a field, Enter saves it (set_text)', { selectors: { html: '.ws-phase.next .ws-phase-head' }, extra: { tracker: store.text['plan-tracker.md'] } });
  });
};

SCENARIOS['plan-banners'] = (golden) => {
  const files = planData('/demo/alpha');
  /** @type {import('./types').PlanData} */ const notMoved = { ...files, store: 'files', migrationError: 'The backup of plan.md could not be checked.' };
  return run(golden, many({ plan: { p1: notMoved }, results: { retryPlanMigration: () => Promise.resolve({ error: 'Still no luck.' }) } }), async (page, add) => {
    await page.open('p1', 'plan');
    add('a plan not moved yet: the banner with the reason and Retry, read only', { selectors: { html: '#ws-body' } });
    await page.env.click('#plan-migrate-retry');
    add('Retry: retry-plan-migration, its refusal', { selectors: { html: '#plan-migrate-banner' } });
    // The plan moved after all: no banner, the tab is editable.
    page.env.fake.setResult('getProjectPlan', () => Promise.resolve(files));
    await page.open('p1', 'todos');
    await page.open('p1', 'plan');
    add('a plan that moved: no banner', { selectors: { html: '#ws-body' } });
    await page.env.emit('onProjectPlanStraggler', 'p1', { file: 'plan-tracker.md', sessionId: 's1' });
    add('a session still writes plan-tracker.md: the banner names it', { selectors: { html: '#plan-writers-banner' } });
    await page.env.click('#plan-writers-close');
    add('dismissed', { selectors: { html: '#ws-body .ws-plan-banners' } });
  });
};

SCENARIOS['plan-export'] = (golden) =>
  run(golden, many({ results: { exportPlanFiles: () => Promise.resolve({ ok: true, dir: '/demo/alpha/.axiboard-backup/export-2026-01-01' }), openPlanBackup: () => Promise.resolve({ ok: true, dir: '/demo/alpha/.axiboard-backup' }) } }), async (page, add) => {
    await page.open('p1', 'plan');
    await page.env.click('#plan-more');
    add('the Plan card\'s "…": Export as Markdown, Open the backup folder');
    await page.menuClick('Export as Markdown');
    add('Export: export-plan-files, a note says where', { selectors: { html: '#plan-notice' } });
    await page.env.click('#plan-more');
    await page.menuClick('Open the backup folder');
    add('Open the backup folder: open-plan-backup');
  });

SCENARIOS['plan-helpers'] = (golden) => {
  const { opts } = withPlan({ links: LINKS });
  return run(golden, opts, async (page, add) => {
    await page.open('p1', 'plan');
    const project = page.project('p1');
    const data = planData('/demo/alpha', { links: LINKS });
    const values = await page.env.run((w) => {
      const phase = data.plan.phases[1];
      return {
        links: w.linksFor(data, 'plan', 'Phase 2: Build').map((l) => l.sessionId),
        noLinks: w.linksFor(null, 'plan', 'x').length,
        linked: w.linkedSessions(data, 'plan', 'Phase 2: Build').map((l) => [l.session.sessionId, l.link.kind]),
        phasePrompt: w.phasePrompt(data, phase),
        todoPrompt: w.todoPrompt(data, data.todos[0]),
        // A plan that could not be moved into the database yet: the prompts still name its files.
        phasePromptFiles: w.phasePrompt({ ...data, store: 'files' }, phase),
        todoPromptFiles: w.todoPrompt({ ...data, store: 'files' }, data.todos[0]),
        fileKey: w.fileKey(project, 'plan-tracker.md'),
        fileContent: [w.fileContent(project, 'plan-tracker.md'), w.fileContent(project, 'nope.md')],
        shortPath: [w.shortPathLabel('/demo/a/b/c'), w.shortPathLabel('')],
        signaturePlan: w.planSignature({ data, error: null }, 'plan'),
        signatureTodos: w.planSignature({ data, error: null }, 'todos'),
        signatureError: w.planSignature({ data: null, error: 'x' }, 'plan'),
        signatureErrorNone: w.planSignature({ data: null, error: null }, 'todos'),
      };
    });
    add('what the pure helpers answer', { extra: { values } });
  });
};

require('./scenarios-settings');
require('./scenarios-window');

module.exports = { SCENARIOS, GOLDENS, legacyProjectPage: legacyMode, many };
