// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets of GitHub and GitLab (shared/src/overview/widgets/{forge,forge-lists,forge-runs,forge-words}.ts): the pull
// requests, the reviews, the overlaps, the issues, the runs, the default branch and the deployments.
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { SOURCE_LABELS } = require('../shared/src/overview/sources');
const { ago, DAY, HOUR, LAB, MINUTE, NOW, partOf, pull, rowsOf, SHOP, viewIn, wrongStates } = require('../testing/overview-rig');

const API = { key: 'github.com/acme/api', name: 'api', repoPath: '/work/api' };
const inLab = { service: 'gitlab', repoPath: LAB.repoPath };
const broken = { failed: { message: 'No answer.' } };
const never = { readAt: null, ...broken };
const issue = (number, rest = {}) => ({ service: 'github', repoPath: SHOP, number, title: `Issue ${number}`, labels: [], comments: 0, createdAt: null, ...rest });
const run = (id, rest = {}) => ({
  service: 'github',
  repoPath: SHOP,
  id,
  number: id,
  workflow: 'CI',
  title: `Commit ${id}`,
  branch: 'main',
  verdict: 'passed',
  word: 'passed',
  startedAt: ago(HOUR),
  took: 4 * MINUTE,
  ...rest,
});
const deploy = (id, state, rest = {}) => ({ repoPath: SHOP, id, environment: 'production', version: 'v1', state, createdAt: null, runId: 7, ...rest });
const overlap = (first, second, files, rest = {}) => ({ service: 'github', repoPath: SHOP, first: { number: first, title: `Change ${first}` }, second: { number: second, title: `Change ${second}` }, files, ...rest });
const partsIn = (id, source, ...parts) => viewIn(id, { [source]: { parts } });
const about = ({ count, total, isLeast }) => [count, total, isLeast];
const openPull = (number) => ({ op: 'open-pull-request', repoPath: SHOP, number });

/** Each widget with its source, one item of it, and what it says without any. */
const ALL = [
  ['prs', 'pulls', pull(1), 'No open pull requests'],
  ['myreviews', 'mine', { ...pull(1), role: 'review' }, 'No reviews waiting for you'],
  ['gitlab', 'gitlab', pull(1, inLab), 'No open merge requests'],
  ['issues', 'issues', issue(1), 'No open issues'],
  ['myissues', 'myIssues', issue(1), 'Nothing assigned to you'],
  ['overlap', 'overlaps', overlap(1, 2, 1), 'No overlaps'],
  ['runs', 'runs', run(1), 'No runs yet'],
  ['cihealth', 'health', { branch: 'main', runs: [run(1)] }, 'No runs yet'],
  ['deploys', 'deployments', deploy(1, 'live'), 'No deployments'],
];

test('all of them say when they are being read, off, failed or empty, and never empty when a repository was not read', () => {
  for (const [id, source, item, none] of ALL) {
    assert.deepEqual(wrongStates(id, { [source]: { parts: [partOf([item])] } }), []);
    assert.deepEqual(partsIn(id, source, partOf([])), { state: 'empty', text: none });
    const act = { label: 'Retry', action: { op: 'read-again', sources: [source] } };
    assert.deepEqual(partsIn(id, source, partOf([], never)), { state: 'error', text: `Could not read ${SOURCE_LABELS[source]}`, why: 'shop: No answer.', act });
    const part = partsIn(id, source, partOf([item], { readAt: NOW - HOUR, ...broken }), partOf([], { ...API, ...never }));
    assert.deepEqual([part.trouble.text, part.asOf], ['2 of 2 repositories could not be read', NOW - HOUR], id);
    assert.match(JSON.stringify(part.body), id === 'cihealth' ? /passed/ : /as of 13:05/, id);
  }
});

test('a pull request says first what stops it, then what it waits for', () => {
  const rowIn = (rest) => rowsOf(partsIn('prs', 'pulls', partOf([pull(5, rest)])))[0];
  for (const [rest, state, tone, others] of [
    [{}, 'open', 'neutral', []],
    [{ checks: 'FAILURE', review: 'APPROVED' }, 'checks failed', 'bad', ['approved']],
    [{ checks: 'ERROR' }, 'checks failed', 'bad', []],
    [{ checks: 'PENDING', review: 'APPROVED' }, 'checks running', 'busy', ['approved']],
    [{ checks: 'EXPECTED', review: 'CHANGES_REQUESTED' }, 'changes requested', 'warn', ['checks running']],
    [{ checks: 'SUCCESS', review: 'APPROVED' }, 'approved', 'good', ['checks passed']],
    [{ checks: 'SUCCESS', review: 'REVIEW_REQUIRED' }, 'to review', 'info', ['checks passed']],
    [{ checks: 'NEW_WORD' }, 'open', 'neutral', []],
    [{ draft: true, checks: 'FAILURE' }, 'draft', 'neutral', ['checks failed']],
  ]) {
    assert.deepEqual(rowIn(rest), {
      key: 'github:github.com/acme/shop:5',
      icon: 'pull',
      tone,
      state,
      text: '#5 Change 5',
      detail: ['ada', ...others].join(' · '),
      lines: 1,
      open: openPull(5),
    });
  }
  assert.equal(rowIn({ additions: 12, deletions: 3, updatedAt: ago(HOUR) }).meta, '+12 −3');
  assert.equal(rowIn({ additions: 12, updatedAt: ago(HOUR) }).meta, '1h', 'a size that is not whole is not told');
  assert.equal(rowIn({ author: '' }).detail, '');
});

test('the pull requests of all the repositories are one list, the last changed first, each with what the others do not say', () => {
  const lab = partOf([pull(9, { ...inLab, updatedAt: ago(HOUR), checks: 'FAILURE' })], LAB);
  const view = partsIn('prs', 'pulls', partOf([pull(1, { updatedAt: ago(DAY) }), pull(2)], { total: 40 }), partOf([], API), lab);
  assert.deepEqual(
    rowsOf(view).map(({ text, icon, detail, state, open }) => [text, icon, detail, state, open.op]),
    [
      ['!9 Change 9', 'gitlab', 'lab · ada', 'pipeline failed', 'open-merge-request'],
      ['#1 Change 1', 'github', 'shop · ada', 'open', 'open-pull-request'],
      ['#2 Change 2', 'github', 'shop · ada', 'open', 'open-pull-request'],
    ],
  );
  assert.deepEqual(about(view), ['41 open', 41, undefined]);
  const unreadable = partsIn('prs', 'pulls', partOf([pull(1, { updatedAt: 'soon' }), pull(2, { updatedAt: ago(DAY) })]));
  assert.deepEqual(
    rowsOf(unreadable).map(({ text, meta }) => [text, meta]),
    [
      ['#2 Change 2', '1d'],
      ['#1 Change 1', undefined],
    ],
  );
  assert.deepEqual(rowsOf(view)[0].open, { op: 'open-merge-request', repoPath: LAB.repoPath, iid: 9 });
  assert.deepEqual(about(partsIn('prs', 'pulls', partOf([pull(1)]), partOf([], { ...API, ...never }))), ['1+ open', 1, true]);
});

test('a review that waits for the user has its button, and says only what is not said of all of them', () => {
  const mine = [
    { ...pull(1, { review: 'REVIEW_REQUIRED', additions: 4, deletions: 0 }), role: 'review' },
    { ...pull(2, { checks: 'FAILURE', review: 'REVIEW_REQUIRED' }), role: 'review' },
    { ...pull(3), role: 'own' },
    { service: 'github', repoPath: SHOP, number: 4, title: 'Old', author: 'ada', role: 'merged', mergedAt: ago(HOUR) },
  ];
  const view = partsIn('myreviews', 'mine', partOf(mine, { total: 30 }));
  const row = (number, rest) => ({
    key: `github:github.com/acme/shop:${number}`,
    icon: 'pull',
    text: `#${number} Change ${number}`,
    lines: 1,
    open: openPull(number),
    buttons: [{ label: 'Review', action: openPull(number) }],
    ...rest,
  });
  assert.deepEqual(rowsOf(view), [row(1, { state: 'to review', tone: 'info', detail: 'ada · +4 −0' }), row(2, { state: 'checks failed', tone: 'bad', detail: 'ada' })]);
  assert.deepEqual(about(view), ['2 waiting', 2, undefined]);
});

test('the merge requests of GitLab open its own view of the repository that has them', () => {
  const view = partsIn('gitlab', 'gitlab', partOf([], { ...LAB, key: 'x', repoPath: '/work/x' }), partOf([pull(9, { ...inLab, checks: 'PENDING' })], LAB));
  assert.deepEqual(view.opens, { op: 'open-tab', tab: 'git', view: 'gitlab-mrs', repoPath: LAB.repoPath });
  assert.deepEqual([rowsOf(view)[0].state, rowsOf(view)[0].icon, rowsOf(view)[0].detail], ['pipeline running', 'merge', 'lab · ada']);
  assert.deepEqual(view.count, '1 open');
});

test('an issue has its first labels and its comments; one of the user says since when it is there', () => {
  const items = [issue(1, { createdAt: ago(DAY), labels: ['bug'], comments: 1 }), issue(2, { createdAt: ago(HOUR), labels: ['a', 'b', 'c', 'd', 'e'], comments: 1200 }), issue(3)];
  const lab = partOf([issue(4, inLab)], LAB);
  assert.deepEqual(
    rowsOf(partsIn('issues', 'issues', partOf(items))).map(({ text, detail, meta, icon }) => [text, detail, meta, icon]),
    [
      ['#2 Issue 2', 'a, b, c, +2', '1,200 comments', 'issue'],
      ['#1 Issue 1', 'bug', '1 comment', 'issue'],
      ['#3 Issue 3', '', undefined, 'issue'],
    ],
  );
  const mine = partsIn('myissues', 'myIssues', partOf(items), lab);
  assert.deepEqual(
    rowsOf(mine).map(({ detail, meta }) => [detail, meta]),
    [
      ['shop · a, b, c, +2', '1h'],
      ['shop · bug', '1d'],
      ['shop', undefined],
      ['lab', undefined],
    ],
  );
  assert.deepEqual(
    [rowsOf(mine)[0].open, rowsOf(mine)[3].open],
    [
      { op: 'open-issue', repoPath: SHOP, number: 2 },
      { op: 'open-issue', repoPath: LAB.repoPath, number: 4, service: 'gitlab' },
    ],
  );
});

test('two pull requests with the same files say how many, most first; a comparison that is not whole says so', () => {
  const pairs = [overlap(1, 2, 1), overlap(3, 9, 4), overlap(1, 9, 1), overlap(2, 9, 1)];
  const view = partsIn('overlap', 'overlaps', partOf(pairs), partOf([overlap(5, 6, 2, inLab)], LAB));
  assert.deepEqual(
    rowsOf(view).map(({ text, state }) => [text, state]),
    [
      ['#3 and #9', '4 files in common'],
      ['!5 and !6', '2 files in common'],
      ['#2 and #9', '1 file in common'],
      ['#1 and #9', '1 file in common'],
      ['#1 and #2', '1 file in common'],
    ],
  );
  const [first, second] = rowsOf(view);
  assert.deepEqual([first.detail, first.tone, first.open, second.open], ['shop · Change 3 · Change 9', 'warn', openPull(3), { op: 'open-merge-request', repoPath: LAB.repoPath, iid: 5 }]);
  assert.deepEqual([...about(view), view.note], ['5 pairs', 5, undefined, undefined]);
  const cut = partsIn('overlap', 'overlaps', partOf(pairs.slice(0, 1), { isCut: true }));
  assert.deepEqual([...about(cut), cut.note], ['1+ pairs', 1, true, 'Some pull requests or files were not compared.']);
  assert.deepEqual(partsIn('overlap', 'overlaps', partOf([], { isCut: true })), { state: 'empty', text: 'No overlaps found so far' });
});

test('a run says how it ended in the word of its service, on which branch and how long it took', () => {
  const rowIn = (rest) => rowsOf(partsIn('runs', 'runs', partOf([run(8, rest)])))[0];
  const row = { key: 'github:github.com/acme/shop:8', text: 'CI · Commit 8', lines: 1, meta: '1h', open: { op: 'open-run', repoPath: SHOP, runId: 8 } };
  for (const [rest, says] of [
    [{}, { icon: 'check', tone: 'good', state: 'passed', detail: 'main · took 4m' }],
    [
      { verdict: 'failed', word: 'timed out', took: 70 * MINUTE },
      { icon: 'cross', tone: 'bad', state: 'timed out', detail: 'main · took 1h 10m' },
    ],
    [
      { verdict: 'none', word: 'cancelled', took: 45_000 },
      { icon: 'dot', tone: 'neutral', state: 'cancelled', detail: 'main · took 45s' },
    ],
    [
      { verdict: 'running', word: 'queued', took: null },
      { icon: 'play', tone: 'busy', state: 'queued', detail: 'main' },
    ],
    [
      { verdict: 'waiting', word: 'waiting', took: null },
      { icon: 'pause', tone: 'warn', state: 'waiting', detail: 'main' },
    ],
  ])
    assert.deepEqual(rowIn(rest), { ...row, ...says });
  assert.equal(rowIn({ startedAt: null }).meta, undefined);
  assert.deepEqual([rowIn({ workflow: '', number: 12 }).text, rowIn({ workflow: '', number: null }).text], ['Pipeline #12 · Commit 8', 'Pipeline #8 · Commit 8']);
});

test('the runs stand the last first, and only the latest are counted', () => {
  const runsIn = (...parts) => partsIn('runs', 'runs', ...parts);
  const view = runsIn(partOf([run(1, { startedAt: ago(DAY) }), run(2), run(3)], { total: 900 }), partOf([run(4, inLab)], LAB));
  assert.deepEqual(
    rowsOf(view).map(({ text }) => text),
    ['CI · Commit 4', 'CI · Commit 3', 'CI · Commit 2', 'CI · Commit 1'],
  );
  assert.deepEqual(rowsOf(view)[0].open, { op: 'open-run', repoPath: LAB.repoPath, runId: 4, service: 'gitlab' });
  assert.deepEqual(about(view), [undefined, 5, true]);
  const failed = run(5, { verdict: 'failed' });
  const running = run(6, { verdict: 'running' });
  assert.deepEqual(
    [about(runsIn(partOf([failed, running]))), about(runsIn(partOf([running, run(7)]))), about(runsIn(partOf([run(7)], { isCut: true })))],
    [
      ['1 failed', 2, undefined],
      ['1 running', 2, undefined],
      [undefined, 1, true],
    ],
  );
});

test('the default branch says how often it passes, and about how long that takes, of the runs that say something', () => {
  const runs = [run(5, { took: null }), run(4, { verdict: 'none', word: 'cancelled', took: 9 * MINUTE }), run(3, { verdict: 'failed', word: 'failed', took: 50 * MINUTE }), run(2, { took: 6 * MINUTE }), run(1, { took: 4 * MINUTE, startedAt: null, workflow: '' })];
  const view = partsIn('cihealth', 'health', partOf([{ branch: 'main', runs }]));
  const { cells, ...body } = view.body;
  assert.deepEqual([body, view.count], [{ kind: 'strip', rowsPerColumn: 1, caption: '75% passed · about 5m' }, 'main, last 5']);
  assert.deepEqual(
    cells.map(({ key, level, tone, title }) => [key, level, tone, title]),
    [
      ['1', 4, 'good', 'Pipeline #1: passed · Commit 1'],
      ['2', 4, 'good', 'CI #2: passed · 1h ago · Commit 2'],
      ['3', 4, 'bad', 'CI #3: failed · 1h ago · Commit 3'],
      ['4', 1, 'neutral', 'CI #4: cancelled · 1h ago · Commit 4'],
      ['5', 4, 'good', 'CI #5: passed · 1h ago · Commit 5'],
    ],
  );
  assert.deepEqual(cells[0].open, { op: 'open-run', repoPath: SHOP, runId: 1 });
  const captionOf = (...all) => partsIn('cihealth', 'health', partOf([{ branch: 'main', runs: all }])).body.caption;
  assert.deepEqual([captionOf(run(1, { verdict: 'running' })), captionOf(run(1, { verdict: 'failed' })), captionOf(run(2, { number: null }), run(1))], ['none finished', '0% passed', '100% passed · about 4m']);
  // Which one it is of is said where there are several.
  assert.equal(partsIn('cihealth', 'health', partOf([{ branch: 'main', runs: [run(1)] }]), partOf([{ branch: 'main', runs: [] }], API)).body.caption, 'shop · 100% passed · about 4m');
});

test('of several repositories each has a row, with the colour of its last run that says something', () => {
  const healthOf = (part, ...runs) => partOf([{ branch: 'main', runs }], part);
  const view = partsIn('cihealth', 'health', healthOf({}, run(3, { verdict: 'running' }), run(2, { verdict: 'failed', word: 'failed' }), run(1)), healthOf({ ...API, readAt: NOW - HOUR, ...broken }, run(9)), healthOf(LAB, run(7, { ...inLab, verdict: 'waiting' })));
  const row = (part, rest) => ({ key: part.key, text: part.name, lines: 1, ...rest });
  assert.deepEqual(rowsOf(view), [
    row({ key: 'github.com/acme/shop', name: 'shop' }, { icon: 'cross', tone: 'bad', state: '50% passed', meta: 'about 4m', detail: 'main, last 3 · the last one failed', open: { op: 'open-run', repoPath: SHOP, runId: 2 } }),
    row(API, { icon: 'check', tone: 'good', state: '100% passed', meta: 'about 4m', detail: 'as of 13:05 · main, last 1', open: { op: 'open-run', repoPath: SHOP, runId: 9 } }),
    row(LAB, { icon: 'pause', tone: 'warn', state: 'none finished', detail: 'main, last 1', open: { op: 'open-run', repoPath: LAB.repoPath, runId: 7, service: 'gitlab' } }),
  ]);
  assert.deepEqual([view.total, view.asOf], [3, NOW - HOUR]);
  const noRuns = (...branches) => partsIn('cihealth', 'health', partOf(branches.map((branch) => ({ branch, runs: [] })))).text;
  assert.deepEqual([noRuns('main'), noRuns('main', 'main'), noRuns('main', 'trunk'), noRuns()], ['No runs on main', 'No runs on main', 'No runs on the default branches', 'No runs yet']);
});

test('a deployment that waits for a yes comes first and opens its run, where the yes is given', () => {
  const view = partsIn('deploys', 'deployments', partOf([deploy(1, 'live', { createdAt: ago(DAY) }), deploy(2, 'live', { createdAt: ago(HOUR), version: '', runId: null }), deploy(3, 'running'), deploy(4, 'failed'), deploy(5, 'waiting', { repoPath: '/work/api' })]));
  const row = (id, rest) => ({ key: `github.com/acme/shop:${id}`, icon: 'server', text: 'production v1', detail: '', open: { op: 'open-run', repoPath: SHOP, runId: 7 }, ...rest });
  assert.deepEqual(rowsOf(view), [
    row(5, { tone: 'warn', state: 'approve?', open: { op: 'open-run', repoPath: '/work/api', runId: 7 } }),
    row(4, { tone: 'bad', state: 'failed' }),
    row(3, { tone: 'busy', state: 'deploying' }),
    row(2, { tone: 'good', text: 'production', meta: '1h', open: { op: 'open-deployments', repoPath: SHOP } }),
    row(1, { tone: 'good', meta: '1d' }),
  ]);
  assert.deepEqual([...about(view), view.opens], ['1 to approve', 5, undefined, { op: 'open-deployments', repoPath: '/work/api' }]);
  const live = partsIn('deploys', 'deployments', partOf([deploy(1, 'live')], { isCut: true }));
  assert.deepEqual([live.count, live.opens.repoPath], ['1+ environments', SHOP]);
});
