// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions that other sessions started, in the desktop's rows, menus and
// groups (public/session-launches.js): who launched a session, the chip that
// says it, the menu items that open the other one, and the groups of "Launched
// by". The script runs in a vm, with the renderer's own helpers of utils.js.
const srcPaths = require('../testing/paths');
const { legacyScript } = require('../testing/renderer-classic');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { installSessionLaunches } = require('../testing/project-helpers-vm');

const read = (name) => fs.readFileSync(srcPaths.file(`public/${name}`), 'utf8');
// Arrays built inside a vm context have that context's prototypes.
const plain = (value) => JSON.parse(JSON.stringify(value));

/** The script, over `sessions` as app.js's sessionMap holds them. */
function load(sessions = []) {
  const context = vm.createContext({
    sessionMap: new Map(sessions.map((session) => [session.sessionId, session])),
  });
  // session-launches.js is TypeScript now (views/projects/session-launches.ts, over ui/utils.ts's helpers).
  installSessionLaunches(context);
  return context;
}

// A lead that started two sessions, one of which started another; and one of nobody's.
const squad = () => [
  { sessionId: 'p', name: 'Fix parser', squadName: 'lead' },
  { sessionId: 'c1', summary: 'Write the tests', launchedBy: 'p', squadName: 'tester' },
  { sessionId: 'c2', aiTitle: 'Review the change', launchedBy: 'p', squadName: 'reviewer' },
  { sessionId: 'g', firstPrompt: 'Check the docs', launchedBy: 'c1', squadName: 'docs' },
  { sessionId: 'alone', summary: 'Something else' },
];

test('the index: who launched each session, and whom each one launched', () => {
  const sessions = [...squad(), { sessionId: 'orphan', launchedBy: 'gone' }, { sessionId: 'self', launchedBy: 'self' }];
  const { buildLaunchIndex } = load();
  const index = buildLaunchIndex(sessions);
  assert.equal(index.parentOf('c1').sessionId, 'p');
  assert.equal(index.parentOf('g').sessionId, 'c1');
  assert.deepEqual(plain(index.childrenOf('p').map((s) => s.sessionId)), ['c1', 'c2']);
  assert.deepEqual(plain(index.childrenOf('c1').map((s) => s.sessionId)), ['g']);
  for (const id of ['p', 'alone', 'orphan', 'self', 'unknown']) assert.equal(index.parentOf(id), null, id);
  for (const id of ['c2', 'g', 'alone', 'gone', 'unknown']) assert.deepEqual(plain(index.childrenOf(id)), [], id);
  assert.deepEqual(plain(index.childrenOf('self')), [], 'a session does not launch itself');
});

test("a launched session's chip names its launcher, and its own name in the squad", () => {
  const { buildLaunchIndex, launchChipHtml } = load();
  const index = buildLaunchIndex(squad());
  const child = launchChipHtml(squad()[1], index);
  // It launched a session in its turn: who launched it, then how many it launched.
  assert.equal(child, '<span class="pane-tag pane-tag--launch pane-tag--from" title="Launched by Fix parser">↳ Fix parser · tester</span><span class="pane-tag pane-tag--launch" title="Started 1 session">⇢ 1</span>');
  assert.ok(!launchChipHtml(squad()[2], index).includes('⇢'), 'one that launched none says only who launched it');
  const unnamed = launchChipHtml({ sessionId: 'x', launchedBy: 'p' }, buildLaunchIndex([...squad(), { sessionId: 'x', launchedBy: 'p' }]));
  assert.ok(unnamed.includes('>↳ Fix parser</span>'), 'no squad name: the launcher alone');
  assert.ok(unnamed.includes('title="Launched by Fix parser"'));
  // A session that launched others, and that nobody launched: how many.
  assert.ok(launchChipHtml(squad()[0], index).includes('title="Started 2 sessions">⇢ 2<'));
  const one = squad().filter((s) => s.sessionId !== 'c2');
  assert.ok(launchChipHtml(one[0], buildLaunchIndex(one)).includes('title="Started 1 session">⇢ 1<'));
  assert.equal(launchChipHtml(squad()[4], index), '', 'neither launched nor launching');
  assert.equal(launchChipHtml({ sessionId: 'o', launchedBy: 'gone' }, index), '', 'its launcher is not listed');
});

test("the launcher's title is the row's, cut to 40 characters, and safe in the page", () => {
  const { buildLaunchIndex, launchChipHtml } = load();
  const long = 'A title of sixty characters, much longer than a chip can hold';
  assert.equal(long.length, 61);
  const sessions = [
    { sessionId: 'p', name: long },
    { sessionId: 'c', launchedBy: 'p' },
  ];
  const chip = launchChipHtml(sessions[1], buildLaunchIndex(sessions));
  const shown = long.slice(0, 39) + '…';
  assert.equal(shown.length, 40);
  assert.ok(chip.includes(`title="Launched by ${shown}">↳ ${shown}<`), chip);
  // name, then aiTitle, then summary, then the first prompt.
  for (const [parent, title] of [
    [{ name: 'Named', aiTitle: 'AI', summary: 'Sum', firstPrompt: 'First' }, 'Named'],
    [{ aiTitle: 'AI', summary: 'Sum', firstPrompt: 'First' }, 'AI'],
    [{ summary: 'Sum', firstPrompt: 'First' }, 'Sum'],
    [{ firstPrompt: 'First <b>' }, 'First'],
  ]) {
    const list = [
      { sessionId: 'p', ...parent },
      { sessionId: 'c', launchedBy: 'p' },
    ];
    assert.ok(launchChipHtml(list[1], buildLaunchIndex(list)).includes(`>↳ ${title}<`), title);
  }
  const risky = [
    { sessionId: 'p', name: 'Say "hi" & x < y' },
    { sessionId: 'c', launchedBy: 'p', squadName: '<b>' },
  ];
  const html = launchChipHtml(risky[1], buildLaunchIndex(risky));
  assert.ok(html.includes('title="Launched by Say &quot;hi&quot; &amp; x &lt; y"'), html);
  assert.ok(html.includes('>↳ Say "hi" &amp; x &lt; y · &lt;b&gt;<'), html);
});

test('the menu of a launched session opens its launcher first; the one of a launcher lists what it launched', () => {
  const { buildLaunchIndex, launchMenuItems } = load();
  const index = buildLaunchIndex(squad());
  const opened = [];
  const open = (session) => opened.push(session.sessionId);
  const child = launchMenuItems(squad()[1], index, open);
  assert.equal(child[0].label, 'Open launching session');
  assert.equal(child[0].hint, 'Fix parser');
  child[0].onClick();
  assert.deepEqual(opened, ['p']);
  // c1 launched g as well: both, then the squad's messages.
  assert.deepEqual(plain(child.map((item) => item.label)), ['Open launching session', 'Launched sessions', 'Squad messages']);
  const lead = launchMenuItems(squad()[0], index, open);
  assert.deepEqual(plain(lead.map((item) => item.label)), ['Launched sessions', 'Squad messages']);
  assert.deepEqual(plain(lead[0].submenu.map((item) => [item.label, item.hint])), [
    ['Write the tests', 'tester'],
    ['Review the change', 'reviewer'],
  ]);
  lead[0].submenu[1].onClick();
  assert.deepEqual(opened, ['p', 'c2']);
  assert.deepEqual(plain(launchMenuItems(squad()[4], index, open)), []);
});

test('"Squad messages" opens the squad\'s story.md in a window of its own, for any session of a squad', async () => {
  const context = load();
  const asked = [];
  const opened = [];
  const alerts = [];
  context.window = {
    api: {
      getSquadStory: async (id) => {
        asked.push(id);
        return id === 'g' ? { error: 'This session is not in a squad.' } : { file: '/Users/demo/data/squads/sq/story.md' };
      },
    },
  };
  context.openFileInWindow = (file) => {
    opened.push(file);
  };
  context.alert = (text) => {
    alerts.push(text);
  };
  const index = context.buildLaunchIndex(squad());
  const alone = { sessionId: 'lone', name: 'Alone', squadName: 'lead' };
  const item = context.launchMenuItems(alone, index, () => {}).find((one) => one.label === 'Squad messages');
  await item.onClick();
  assert.deepEqual([asked, opened, alerts], [['lone'], ['/Users/demo/data/squads/sq/story.md'], []]);
  await context
    .launchMenuItems(squad()[3], index, () => {})
    .find((one) => one.label === 'Squad messages')
    .onClick();
  assert.deepEqual([asked, opened, alerts], [['lone', 'g'], ['/Users/demo/data/squads/sq/story.md'], ['This session is not in a squad.']]);
});

test('the groups of "Launched by": a launcher with what it launched, the sessions of a launcher that is in another group, then the others', () => {
  const { buildLaunchIndex, launchGroupOf } = load();
  const index = buildLaunchIndex(squad());
  const groupOf = (id) =>
    plain(
      launchGroupOf(
        squad().find((s) => s.sessionId === id),
        index,
      ),
    );
  for (const id of ['p', 'c1', 'c2']) assert.deepEqual(groupOf(id), { key: 'p', label: 'Fix parser and the sessions it started' }, id);
  assert.deepEqual(groupOf('g'), { key: 'c1', label: 'Started by Write the tests' }, 'c1 is in the group of p');
  assert.deepEqual(groupOf('alone'), { key: 'none', label: 'Not started by a session', last: true });
  // Its launcher not listed: as if nobody had launched it.
  assert.deepEqual(plain(launchGroupOf({ sessionId: 'o', launchedBy: 'gone' }, index)), { key: 'none', label: 'Not started by a session', last: true });
});

test('one index for everything drawn at once, made again for the next drawing', async () => {
  const sessions = squad();
  const context = load(sessions);
  const first = context.currentLaunchIndex();
  assert.equal(context.currentLaunchIndex(), first, 'the same while drawing');
  assert.equal(first.parentOf('c1').sessionId, 'p');
  context.sessionMap.set('n', { sessionId: 'n', launchedBy: 'alone' });
  await Promise.resolve();
  const next = context.currentLaunchIndex();
  assert.notEqual(next, first);
  assert.equal(next.parentOf('n').sessionId, 'alone', 'a session listed since');
});

test("the session menu (projects-view.js) has the launch items after the session's own actions", () => {
  const context = load(squad());
  const opened = [];
  Object.assign(context, {
    window: { api: { writeClipboard() {} } },
    sessionMoveItems: () => [{ label: 'Move to project' }],
    isSessionRunning: () => false,
    isDismissibleSession: () => false,
    starIconSvg: () => '',
    selectSession: (session) => opened.push(session.sessionId),
  });
  // The session menu is views/projects/menus-items.ts now.
  require('../testing/project-list-vm').installProjectList(context);
  const labels = (session) => plain(context.sessionMenuItems(session).map((item) => item.label || (item.sep ? '—' : '')));
  const child = labels(context.sessionMap.get('c1'));
  assert.deepEqual(child.slice(child.indexOf('View messages'), child.indexOf('Move to project') + 1), ['View messages', 'Continue in…', 'Link pull request…', '—', 'Open launching session', 'Launched sessions', 'Squad messages', '—', 'Move to project']);
  context
    .sessionMenuItems(context.sessionMap.get('c1'))
    .find((item) => item.label === 'Open launching session')
    .onClick();
  assert.deepEqual(opened, ['p'], 'it opens as a click on its row does');
  const alone = labels(context.sessionMap.get('alone'));
  assert.ok(!alone.includes('Open launching session') && !alone.includes('Launched sessions') && !alone.includes('Squad messages'));
  assert.equal(alone.filter((label) => label === '—').length, 2, 'no separator of its own without the items');
});

test("the chip goes on an overview card's header, open or closed, and leaves it when there is nothing to say", () => {
  const context = load(squad());
  const chips = {};
  // The name has the line it is on: the agent's mark goes there (overview-card.ts).
  const element = () => Object.defineProperty({ textContent: '', title: '', hidden: false }, 'parentElement', { value: { querySelector: () => null } });
  // This card has no button for its window (views/session-window/host.ts, paintCardWindowButton).
  const card = {
    querySelector(selector) {
      if (selector === '.ov-btn-window') return null;
      chips[selector] ||= element();
      return chips[selector];
    },
  };
  // The overview is TypeScript now (R18a): the script that stands for the deleted classic script defines its functions
  // first; the stubs of what the page gives come after, and are what its functions find.
  vm.runInContext(legacyScript('session-overview.js'), context);
  Object.assign(context, {
    sessionTitle: (session) => session.name || session.summary || '',
    overviewFolderOf: () => ({ label: 'app' }),
    overviewProjectOf: () => null,
    overviewScope: null,
  });
  context.fillOverviewCardHeader(card, context.sessionMap.get('c2'), { group: { by: 'none' } });
  assert.deepEqual(plain(chips['.ov-chip-launch']), { textContent: '↳ Fix parser · reviewer', title: 'Launched by Fix parser', hidden: false });
  context.fillOverviewCardHeader(card, context.sessionMap.get('alone'), { group: { by: 'none' } });
  assert.deepEqual(plain(chips['.ov-chip-launch']), { textContent: '', title: '', hidden: true });
  // Both kinds of card have the place for it (a live card's header is OverviewParts.tsx's span now).
  const parts = fs.readFileSync(path.join(__dirname, '../src/renderer/views/overview/OverviewParts.tsx'), 'utf8');
  assert.match(parts, /<span className="ov-chip ov-chip-launch" \/>/);
  // The closed card's is ClosedParts.tsx's (R18b).
  assert.match(fs.readFileSync(path.join(__dirname, '../src/renderer/views/overview/ClosedParts.tsx'), 'utf8'), /<span className="ov-chip ov-chip-launch" \/>/);
});

test('the page loads the script before the sidebar and the views that use it', () => {
  const scripts = [...read('index.html').matchAll(/<script src="([^"]+)"><\/script>/g)].map((match) => match[1]);
  const at = (name) => {
    assert.ok(scripts.includes(name), name);
    return scripts.indexOf(name);
  };
  // The functions come from the islands bundle (src/renderer/islands/index.tsx, views/projects/helpers-island.ts),
  // which the page runs before every classic script; there is no session-launches.js tag any more.
  assert.ok(!scripts.includes('session-launches.js'));
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/islands/index.tsx'), 'utf8'), /installProjectHelpers\(\);/);
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/projects/helpers-island.ts'), 'utf8'), /\.\.\.launches/);
  // projects-view.js is a tag until the project page is TypeScript (R20b): its functions are then in the islands bundle itself.
  for (const user of [...(scripts.includes('projects-view.js') ? ['projects-view.js'] : [])]) {
    assert.ok(at('islands-index.js') < at(user), user);
  }
  // The Sessions list (sidebar.js until R21) is TypeScript too: installed by the islands bundle, after the helpers it uses.
  assert.ok(!scripts.includes('sidebar.js'));
  const islands = fs.readFileSync(srcPaths.file('src/renderer/islands/index.tsx'), 'utf8');
  assert.ok(islands.indexOf('installSidebarSessions();') > islands.indexOf('installProjectHelpers();'));
  // The closed cards are TypeScript too (R18b): no tag; the overview page imports them (R23g: no module publishes page globals).
  assert.ok(!scripts.includes('session-overview-closed.js'));
  assert.match(fs.readFileSync(srcPaths.file('src/renderer/views/overview/overview-outer.ts'), 'utf8'), /from '\.\/closed';/);
  // The overview page is TypeScript now (R18a, installed by the islands bundle before every classic script):
  // it reads launchChip when it draws, not when it loads.
  assert.ok(!scripts.includes('session-overview.js'));
});

test("the sidebar's ⋯ menu of a session has the launch items after its own", () => {
  const context = load(squad());
  const shown = [];
  const opened = [];
  const more = {};
  Object.assign(context, {
    activePtyIds: new Set(),
    activeSessionId: null,
    pendingSessions: new Map(),
    isDismissibleSession: () => false,
    showContextMenu: (items) => shown.push(items),
    selectSession: (session) => opened.push(session.sessionId),
    window: context,
  });
  // The row's ⋯ button (React, R21) asks sessionMoreMenuItems for the items and opens them: the script that stands for sidebar.js.
  vm.runInContext(legacyScript('sidebar.js'), context);
  context.showContextMenu(context.sessionMoreMenuItems(context.sessionMap.get('g'), { anchor: more, rename() {} }), { anchor: more });
  const labels = plain(shown[0].map((entry) => entry.label));
  assert.deepEqual(labels, ['Resume with config…', 'Rename session', 'Copy session ID', 'View messages', 'Continue in…', 'Move to project…', 'Link pull request…', 'Open launching session', 'Squad messages']);
  shown[0].find((entry) => entry.label === 'Open launching session').onClick();
  assert.deepEqual(opened, ['c1']);
});

test('a session is named for a chip by its name, or else by what is known of it, cut to fit', () => {
  const { shortTitle } = require(srcPaths.file('shared/src/session-launches'));
  assert.equal(shortTitle({ sessionId: 'a', name: 'Fix the login', summary: 'Other words' }), 'Fix the login');
  assert.equal(shortTitle({ sessionId: 'a', firstPrompt: 'Add a test' }), 'Add a test');
  assert.equal(shortTitle({ sessionId: 'a' }), 'New session');
  assert.equal(shortTitle({ sessionId: 'a', name: 'x'.repeat(100) }), `${'x'.repeat(39)}…`);
});
