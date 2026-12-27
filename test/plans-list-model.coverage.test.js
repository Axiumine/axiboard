// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Plans tab lists: the Group, Filter and Sort choices of shared/src/plans-list-model.ts.
const test = require('node:test');
const { mock } = test;
const assert = require('node:assert/strict');

const M = require('../shared/src/plans-list-model.ts');

const NOW = Date.UTC(2026, 5, 15, 12, 0, 0);
const DAY = 86400000;
const iso = (offsetMs) => new Date(NOW + offsetMs).toISOString();

const plan = (filename, extra = {}) => ({ filename, title: filename, modified: iso(-DAY), ...extra });
const PLANS = [
  plan('a.md', { title: 'Alpha', modified: iso(-1000), created: iso(-9 * DAY), projectId: 'p1', projectName: 'Zeta', projectPath: '/work/zeta/app', sessionId: 's1', archived: false }),
  plan('b.md', { title: 'beta', modified: iso(-1.5 * DAY), created: iso(-2 * DAY), projectId: 'p2', projectName: 'Alpha', projectPath: '/work/alpha', sessionId: 's2', archived: true }),
  plan('c.md', { title: 'Gamma 10', modified: iso(-5 * DAY), projectId: null, projectPath: null }),
  plan('d.md', { title: 'Gamma 2', modified: iso(-20 * DAY), created: iso(-40 * DAY), projectId: 'p1', projectName: 'Zeta', projectPath: '/work/zeta/other' }),
  plan('e.md', { title: 'Old', modified: iso(-60 * DAY), projectPath: 'C:\\win\\dir' }),
];
const names = (list) => list.map((p) => p.filename);

test('the choices lists keep their values and labels', () => {
  assert.deepEqual(
    M.PLAN_GROUPS.map(([value]) => value),
    ['none', 'project', 'folder', 'date'],
  );
  assert.deepEqual(
    M.PLAN_SORTS.map(([value]) => value),
    ['modified', 'oldest', 'created', 'title'],
  );
  assert.deepEqual(
    M.PLAN_DATE_FILTERS.map(([value]) => value),
    ['all', 'today', 'week', 'month', 'older'],
  );
  assert.deepEqual(
    M.PLAN_SESSION_FILTERS.map(([value]) => value),
    ['all', 'active', 'archived', 'none'],
  );
  assert.equal(M.PLAN_NONE, '__none__');
  assert.deepEqual(M.PLAN_LIST_DEFAULTS, { group: 'project', sort: 'modified', project: 'all', folder: 'all', date: 'all', session: 'all' });
  assert.equal(M.PLAN_LIST_STORAGE_KEYS.group, 'plans.group');
});

test('validPlanListChoice keeps an offered choice and falls back to the default', () => {
  assert.equal(M.validPlanListChoice('group', 'date'), 'date');
  assert.equal(M.validPlanListChoice('group', 'nonsense'), 'project');
  assert.equal(M.validPlanListChoice('sort', null), 'modified');
  assert.equal(M.validPlanListChoice('date', 'week'), 'week');
  assert.equal(M.validPlanListChoice('session', 'x'), 'all');
});

test('the project and folder filters take any non-empty text, else "all"', () => {
  assert.equal(M.validPlanListChoice('project', 'p9'), 'p9');
  assert.equal(M.validPlanListChoice('folder', '/some/dir'), '/some/dir');
  assert.equal(M.validPlanListChoice('project', ''), 'all');
  assert.equal(M.validPlanListChoice('folder', 7), 'all');
  assert.equal(M.validPlanListChoice('unknown', 'x'), undefined);
});

test('loadPlanListPrefs reads the six saved choices and survives a storage that throws', () => {
  const saved = { 'plans.group': 'folder', 'plans.sort': 'title', 'plans.filter.project': 'p1', 'plans.filter.folder': '/d', 'plans.filter.date': 'week', 'plans.filter.session': 'bogus' };
  assert.deepEqual(M.loadPlanListPrefs({ getItem: (key) => saved[key] ?? null }), {
    group: 'folder',
    sort: 'title',
    project: 'p1',
    folder: '/d',
    date: 'week',
    session: 'all',
  });
  assert.deepEqual(
    M.loadPlanListPrefs({
      getItem: () => {
        throw new Error('no storage');
      },
    }),
    M.PLAN_LIST_DEFAULTS,
  );
  assert.deepEqual(M.loadPlanListPrefs({ getItem: () => null }), M.PLAN_LIST_DEFAULTS);
});

test('savePlanListPrefs writes the six validated choices, defaults for what is missing, and never throws', () => {
  const written = {};
  M.savePlanListPrefs(
    {
      setItem: (key, value) => {
        written[key] = value;
      },
    },
    { group: 'date', sort: 'nope', project: 'p2' },
  );
  assert.deepEqual(written, {
    'plans.group': 'date',
    'plans.sort': 'modified',
    'plans.filter.project': 'p2',
    'plans.filter.folder': 'all',
    'plans.filter.date': 'all',
    'plans.filter.session': 'all',
  });
  const none = {};
  M.savePlanListPrefs(
    {
      setItem: (key, value) => {
        none[key] = value;
      },
    },
    null,
  );
  assert.equal(none['plans.group'], 'project');
  assert.doesNotThrow(() =>
    M.savePlanListPrefs(
      {
        setItem: () => {
          throw new Error('full');
        },
      },
      {},
    ),
  );
});

test('activePlanFilterCount counts the filters that hide plans, not group and sort', () => {
  assert.equal(M.activePlanFilterCount({ group: 'date', sort: 'title', project: 'all', folder: 'all', date: 'all', session: 'all' }), 0);
  assert.equal(M.activePlanFilterCount({ project: 'p1', folder: '/d', date: 'week', session: 'none' }), 4);
  assert.equal(M.activePlanFilterCount({ project: '', date: 'today' }), 1);
  assert.equal(M.activePlanFilterCount(null), 0);
  assert.equal(M.activePlanFilterCount(undefined), 0);
});

test('planFolderLabel shows the last two segments of a folder, or "Unknown folder"', () => {
  assert.equal(M.planFolderLabel('/work/zeta/app'), 'zeta/app');
  assert.equal(M.planFolderLabel('C:\\win\\dir'), 'win/dir');
  assert.equal(M.planFolderLabel('/solo'), 'solo');
  assert.equal(M.planFolderLabel('/'), '/');
  assert.equal(M.planFolderLabel(''), 'Unknown folder');
  assert.equal(M.planFolderLabel(null), 'Unknown folder');
  assert.equal(M.planFolderLabel(M.PLAN_NONE), 'Unknown folder');
});

test('filterPlans keeps the plans the four filters let through', () => {
  assert.deepEqual(names(M.filterPlans(PLANS, undefined, NOW)), names(PLANS));
  assert.deepEqual(names(M.filterPlans(PLANS, { project: 'p1' }, NOW)), ['a.md', 'd.md']);
  assert.deepEqual(names(M.filterPlans(PLANS, { project: M.PLAN_NONE }, NOW)), ['c.md', 'e.md']);
  assert.deepEqual(names(M.filterPlans(PLANS, { folder: '/work/alpha' }, NOW)), ['b.md']);
  assert.deepEqual(names(M.filterPlans(PLANS, { folder: M.PLAN_NONE }, NOW)), ['c.md']);
  assert.deepEqual(names(M.filterPlans(PLANS, { project: 'all', folder: 'all', date: 'all', session: 'all' }, NOW)), names(PLANS));
  assert.deepEqual(names(M.filterPlans(PLANS, { project: 'p1', folder: '/work/zeta/other' }, NOW)), ['d.md']);
});

test('filterPlans by date looks at the last edit', () => {
  assert.deepEqual(names(M.filterPlans(PLANS, { date: 'today' }, NOW)), ['a.md']);
  assert.deepEqual(names(M.filterPlans(PLANS, { date: 'week' }, NOW)), ['a.md', 'b.md', 'c.md']);
  assert.deepEqual(names(M.filterPlans(PLANS, { date: 'month' }, NOW)), ['a.md', 'b.md', 'c.md', 'd.md']);
  assert.deepEqual(names(M.filterPlans(PLANS, { date: 'older' }, NOW)), ['e.md']);
});

test('filterPlans by session tells archived, active and gone sessions apart', () => {
  assert.deepEqual(names(M.filterPlans(PLANS, { session: 'active' }, NOW)), ['a.md']);
  assert.deepEqual(names(M.filterPlans(PLANS, { session: 'archived' }, NOW)), ['b.md']);
  assert.deepEqual(names(M.filterPlans(PLANS, { session: 'none' }, NOW)), ['c.md', 'd.md', 'e.md']);
});

test('filterPlans takes the clock and the list as they come', () => {
  assert.deepEqual(M.filterPlans(null, null, NOW), []);
  assert.deepEqual(M.filterPlans(undefined), []);
  mock.timers.enable({ apis: ['Date'], now: NOW });
  try {
    assert.deepEqual(names(M.filterPlans(PLANS, { date: 'today' })), ['a.md'], 'now defaults to the present');
  } finally {
    mock.timers.reset();
  }
});

test('a plan with no usable date counts as the oldest', () => {
  const undated = { filename: 'u.md', title: 'U', modified: 'not a date' };
  assert.deepEqual(names(M.filterPlans([undated], { date: 'older' }, NOW)), ['u.md']);
  assert.deepEqual(names(M.sortPlans([undated, plan('a.md')], 'modified')), ['a.md', 'u.md']);
  const unset = { filename: 'v.md', title: 'V' };
  assert.deepEqual(names(M.filterPlans([unset], { date: 'older' }, NOW)), ['v.md'], 'no date at all');
  assert.deepEqual(names(M.sortPlans([unset, plan('a.md')], 'created')), ['a.md', 'v.md']);
});

test('sortPlans sorts a copy by last edit, oldest, creation or title', () => {
  const copy = PLANS.slice();
  assert.deepEqual(names(M.sortPlans(copy)), ['a.md', 'b.md', 'c.md', 'd.md', 'e.md']);
  assert.deepEqual(copy, PLANS, 'the given list is left as it was');
  assert.deepEqual(names(M.sortPlans(PLANS, 'oldest')), ['e.md', 'd.md', 'c.md', 'b.md', 'a.md']);
  assert.deepEqual(names(M.sortPlans(PLANS, 'created')), ['b.md', 'c.md', 'a.md', 'd.md', 'e.md'], 'a plan with no creation date counts by its last edit');
  assert.deepEqual(names(M.sortPlans(PLANS, 'title')), ['a.md', 'b.md', 'd.md', 'c.md', 'e.md'], 'case is ignored and numbers count as numbers');
  assert.deepEqual(names(M.sortPlans(PLANS, 'bogus')), ['a.md', 'b.md', 'c.md', 'd.md', 'e.md'], 'an unknown sort is by last edit');
  assert.deepEqual(M.sortPlans(null), []);
  assert.deepEqual(M.sortPlans(undefined, 'title'), []);
});

test('sortPlans breaks ties by the newest edit, then by file name', () => {
  const same = iso(-DAY);
  const twins = [plan('z.md', { title: 'Same', modified: same }), plan('y.md', { title: 'Same', modified: same }), plan('x.md', { title: 'Same', modified: iso(-2 * DAY) })];
  assert.deepEqual(names(M.sortPlans(twins, 'title')), ['y.md', 'z.md', 'x.md']);
  assert.deepEqual(names(M.sortPlans(twins, 'modified')), ['y.md', 'z.md', 'x.md']);
  assert.deepEqual(names(M.sortPlans(twins, 'oldest')), ['x.md', 'y.md', 'z.md']);
  assert.deepEqual(names(M.sortPlans(twins, 'created')), ['y.md', 'z.md', 'x.md']);
  const untitled = [
    { filename: 'b.md', modified: same },
    { filename: 'a.md', title: '', modified: same },
  ];
  assert.deepEqual(names(M.sortPlans(untitled, 'title')), ['a.md', 'b.md'], 'a missing title is an empty one');
});

test('planDateBucket puts a time in today, yesterday, this week, this month or older', () => {
  assert.equal(M.planDateBucket(NOW - 1000, NOW), 'today');
  assert.equal(M.planDateBucket(Date.UTC(2026, 5, 14, 23), NOW), 'yesterday');
  assert.equal(M.planDateBucket(Date.UTC(2026, 5, 10), NOW), 'week');
  assert.equal(M.planDateBucket(Date.UTC(2026, 4, 20), NOW), 'month');
  assert.equal(M.planDateBucket(Date.UTC(2026, 3, 1), NOW), 'older');
});

const sortedBy = (sort) => M.sortPlans(PLANS, sort);
const shape = (groups) => groups.map((g) => [g.key, g.title, g.hint, names(g.plans)]);

test('groupPlans with no grouping gives one group of every plan, or none', () => {
  assert.deepEqual(shape(M.groupPlans(sortedBy('modified'), 'none')), [['all', '', '', ['a.md', 'b.md', 'c.md', 'd.md', 'e.md']]]);
  assert.deepEqual(M.groupPlans([], 'none'), []);
  assert.deepEqual(M.groupPlans(null, 'bogus'), []);
});

test('groupPlans by project follows the sort and puts "No project" last', () => {
  assert.deepEqual(shape(M.groupPlans(sortedBy('modified'), 'project', 'modified')), [
    ['p1', 'Zeta', '', ['a.md', 'd.md']],
    ['p2', 'Alpha', '', ['b.md']],
    [M.PLAN_NONE, 'No project', '', ['c.md', 'e.md']],
  ]);
  assert.deepEqual(
    M.groupPlans(sortedBy('title'), 'project', 'title').map((g) => g.title),
    ['Alpha', 'Zeta', 'No project'],
  );
  assert.deepEqual(
    M.groupPlans([plan('lone.md', { projectId: 'p7' })], 'project').map((g) => g.title),
    ['No project'],
    'a project with no name reads as none',
  );
});

test('groupPlans by folder shows each folder\'s path as the hint and "Unknown folder" last', () => {
  assert.deepEqual(shape(M.groupPlans(sortedBy('modified'), 'folder')), [
    ['/work/zeta/app', 'zeta/app', '/work/zeta/app', ['a.md']],
    ['/work/alpha', 'work/alpha', '/work/alpha', ['b.md']],
    ['/work/zeta/other', 'zeta/other', '/work/zeta/other', ['d.md']],
    ['C:\\win\\dir', 'win/dir', 'C:\\win\\dir', ['e.md']],
    [M.PLAN_NONE, 'Unknown folder', '', ['c.md']],
  ]);
  assert.deepEqual(
    M.groupPlans(sortedBy('title'), 'folder', 'title').map((g) => g.title),
    ['win/dir', 'work/alpha', 'zeta/app', 'zeta/other', 'Unknown folder'],
  );
});

test('groupPlans by date uses the last edit, or the creation date when sorting by it, and reverses for oldest first', () => {
  assert.deepEqual(
    shape(M.groupPlans(sortedBy('modified'), 'date', 'modified', NOW)).map(([key, , , list]) => [key, list]),
    [
      ['today', ['a.md']],
      ['yesterday', ['b.md']],
      ['week', ['c.md']],
      ['month', ['d.md']],
      ['older', ['e.md']],
    ],
  );
  assert.deepEqual(
    M.groupPlans(sortedBy('oldest'), 'date', 'oldest', NOW).map((g) => g.key),
    ['older', 'month', 'week', 'yesterday', 'today'],
  );
  assert.deepEqual(
    M.groupPlans(sortedBy('created'), 'date', 'created', NOW).map((g) => [g.key, g.title, names(g.plans)]),
    [
      ['week', 'Earlier this week', ['b.md', 'c.md']],
      ['month', 'Earlier this month', ['a.md']],
      ['older', 'Older', ['d.md', 'e.md']],
    ],
  );
  assert.deepEqual(M.groupPlans([], 'date', 'modified', NOW), []);
});

test('groupPlans takes the sort and the clock as they come', () => {
  mock.timers.enable({ apis: ['Date'], now: NOW });
  try {
    assert.deepEqual(
      M.groupPlans(sortedBy('modified'), 'date').map((g) => g.key),
      ['today', 'yesterday', 'week', 'month', 'older'],
    );
  } finally {
    mock.timers.reset();
  }
});

test('planFilterChoices lists the projects and folders of the plans by name, with their counts, the unclaimed last', () => {
  assert.deepEqual(M.planFilterChoices(PLANS), {
    projects: [
      { value: 'p2', label: 'Alpha', count: 1 },
      { value: 'p1', label: 'Zeta', count: 2 },
      { value: M.PLAN_NONE, label: 'No project', count: 2 },
    ],
    folders: [
      { value: 'C:\\win\\dir', label: 'win/dir', count: 1 },
      { value: '/work/alpha', label: 'work/alpha', count: 1 },
      { value: '/work/zeta/app', label: 'zeta/app', count: 1 },
      { value: '/work/zeta/other', label: 'zeta/other', count: 1 },
      { value: M.PLAN_NONE, label: 'Unknown folder', count: 1 },
    ],
  });
  assert.deepEqual(M.planFilterChoices(null), { projects: [], folders: [] });
});

test('prunePlanFilters sets a project or folder filter that names none of the listed plans back to all', () => {
  const choices = M.planFilterChoices(PLANS);
  const prefs = { ...M.PLAN_LIST_DEFAULTS, project: 'gone', folder: '/work/alpha' };
  assert.deepEqual(M.prunePlanFilters(prefs, choices), { prefs: { ...prefs, project: 'all' }, changed: true });
  assert.equal(prefs.project, 'gone', 'the given choices are left as they were');
  const kept = { ...M.PLAN_LIST_DEFAULTS, project: 'p1', folder: M.PLAN_NONE };
  assert.deepEqual(M.prunePlanFilters(kept, choices), { prefs: kept, changed: false });
  assert.deepEqual(M.prunePlanFilters(M.PLAN_LIST_DEFAULTS, choices), { prefs: M.PLAN_LIST_DEFAULTS, changed: false });
  assert.deepEqual(M.prunePlanFilters({ ...M.PLAN_LIST_DEFAULTS, project: 'p1', folder: '/x' }, null), {
    prefs: { ...M.PLAN_LIST_DEFAULTS, project: 'all', folder: 'all' },
    changed: true,
  });
  assert.deepEqual(M.prunePlanFilters({ ...M.PLAN_LIST_DEFAULTS, project: '' }, { projects: [], folders: [] }).changed, false, 'an empty filter is not one');
});

test('planPlaceLabel says where a row belongs, without repeating what its group already names', () => {
  const [claimed, , unclaimed] = PLANS;
  assert.equal(M.planPlaceLabel(claimed, 'project'), 'zeta/app');
  assert.equal(M.planPlaceLabel(unclaimed, 'project'), '');
  assert.equal(M.planPlaceLabel(claimed, 'folder'), 'Zeta');
  assert.equal(M.planPlaceLabel(unclaimed, 'folder'), '');
  assert.equal(M.planPlaceLabel(claimed, 'date'), 'Zeta');
  assert.equal(M.planPlaceLabel(PLANS[4], 'none'), 'win/dir', 'a plan no project claims shows its folder');
  assert.equal(M.planPlaceLabel(unclaimed, 'none'), '');
  assert.equal(M.planPlaceLabel(null, 'project'), '');
  assert.equal(M.planPlaceLabel(undefined, 'folder'), '');
  assert.equal(M.planPlaceLabel(null, 'date'), '');
});
