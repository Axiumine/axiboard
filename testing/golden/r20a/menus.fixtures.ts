// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menus of the sidebar (legacy/projects-view.js, "Menus": the new session menu, the project,
// track and session menus, the Move to... items, Stop all, the project tabs' rows, fork, attach
// folder and its repository question): the items for each state (as data: labels, flags, hashed
// icons, which rows have a click) and what each click does. The legacy capture
// (menus.capture.test.ts) writes the goldens; the TypeScript twin
// (src/renderer/views/projects/menus.golden.test.tsx) must match them. Made-up demo data only.
import { HOME, plainMenu, pressItem } from './list-world';
import type { Driver, Scenario, World } from './list-world';
import { saidBy } from '../../../src/common/unknown-values';
import { need } from '../../need-value';
import { callPage, json, jsonList } from '../read';

type Json = Record<string, unknown>;
/** What a project is running: what Stop all asks about. */
type Work = World['runningWork'][string];
const project = (d: Driver, id: string): Json =>
  need(
    d.world.cachedProjectTreeAll.projects.find((p) => p.id === id),
    `project ${id}`,
  );
const sessionIn = (d: Driver, id: string): Json => need(d.world.sessionMap.get(id), `session ${id}`);
const menu = async (d: Driver, fn: string, ...args: unknown[]): Promise<unknown> => d.call(fn, ...args);
const plain = (items: unknown): unknown => plainMenu(items);

export const SCENARIOS: Record<string, Scenario> = {
  'project-menu': {
    results: { updateProject: {}, openPath: {} },
    async run(d) {
      const shop = project(d, 'p1');
      d.world.runningWork = { p1: { sessions: [{ sessionId: 'a1' }, { sessionId: 'a2' }], tasks: [{ label: 'dev' }], busy: [{ sessionId: 'a1' }] } };
      const items = await menu(d, 'projectMenuItems', shop);
      d.snap('menu of a project at work', { items: plain(items) });
      d.snap('from the project page', { items: plain(await menu(d, 'projectMenuItems', shop, { fromPage: true })) });
      d.snap('a snoozed and finished project', { items: plain(await menu(d, 'projectMenuItems', { ...project(d, 'p4'), status: 'done' })) });
      d.snap('a snoozed one', { items: plain(await menu(d, 'projectMenuItems', project(d, 'p4'))) });
      for (const labels of [
        ['Open overview'],
        ['New track…'],
        ['New squad…'],
        ['Note'],
        ['Rename…'],
        ['Attach folder…'],
        ['New scheduled task…'],
        ['Files'],
        ['GitHub'],
        ['Settings'],
        ['Open project folder'],
        ['Unstar project'],
        ['Stop all'],
        ['Mark as done'],
        ['Remove project…'],
        ['New session', 'Claude'],
        ['New session', 'Terminal'],
        ['New session', 'Codex, configure…'],
      ]) {
        await pressItem(items, ...labels);
        await d.settle();
        d.snap(`click: ${labels.join(' > ')}`);
      }
      const tab = need(
        jsonList(items).find((i) => i.label === 'GitHub'),
        'the Git row',
      );
      await callPage(json(tab.side), 'onClick');
      d.snap('the button at the right of the Git row opens it in a window of its own');
    },
  },
  'track-menu': {
    results: { updateTrack: {} },
    async run(d) {
      const shop = project(d, 'p1');
      const [t1, t2] = jsonList(shop.tracks);
      const items = await menu(d, 'trackMenuItems', shop, t1);
      d.snap('a track with sessions', { items: plain(items) });
      d.snap('a finished track without a folder or a cli', { items: plain(await menu(d, 'trackMenuItems', { ...shop, defaultCwd: `${HOME}/shop/lib` }, t2)) });
      for (const labels of [['Resume latest'], ['New session', 'Claude'], ['New scheduled task…'], ['Show all sessions'], ['Rename…'], ['Mark as done'], ['Delete track…'], ['Sessions start in', 'Project default (shop)'], ['Sessions start in', 'shop'], ['CLI', 'Ask each time'], ['CLI', 'Codex']]) {
        try {
          await pressItem(items, ...labels);
        } catch (error) {
          d.snap(`no row ${labels.join(' > ')}`, { error: saidBy(error).slice(0, 40) });
          continue;
        }
        await d.settle();
        d.snap(`click: ${labels.join(' > ')}`);
      }
    },
  },
  'track-menu-error': {
    results: { updateTrack: { error: 'Cannot save the track' } },
    async run(d) {
      const shop = project(d, 'p1');
      const items = await menu(d, 'trackMenuItems', shop, jsonList(shop.tracks)[0]);
      await pressItem(items, 'CLI', 'Codex');
      await d.settle();
      d.snap('the error is shown, nothing reloaded');
    },
  },
  'session-menu': {
    results: { writeClipboard: {} },
    async run(d) {
      d.world.running.add('a3');
      d.world.responseReadySessions.add('c14');
      d.world.dismissible.add('a2');
      const cases: Array<[string, Json]> = [
        ['running', sessionIn(d, 'a1')],
        ['idle in a project', sessionIn(d, 'a3')],
        ['starred', sessionIn(d, 'a4')],
        ['unread', sessionIn(d, 'c14')],
        ['dismissible', sessionIn(d, 'a2')],
        ['archived', { ...sessionIn(d, 'a2'), archived: 1 }],
        ['terminal', { ...sessionIn(d, 'a3'), type: 'terminal', sessionId: 'term1' }],
        ['codex', { ...sessionIn(d, 'a3'), runtime: 'codex', sessionId: 'x9' }],
        ['launched', { ...sessionIn(d, 'a3'), launchedBy: 'alpha', sessionId: 'x8' }],
        ['outside every project', sessionIn(d, 'o1')],
      ];
      for (const [label, s] of cases) d.snap(label, { items: plain(await menu(d, 'sessionMenuItems', s)) });
      const items = await menu(d, 'sessionMenuItems', sessionIn(d, 'a1'));
      for (const labels of [['Stop'], ['Fork'], ['Mark as unread'], ['View messages'], ['Open in split'], ['Pin session'], ['Rename…'], ['Copy session ID'], ['Archive']]) {
        await pressItem(items, ...labels);
        await d.settle();
        d.snap(`click: ${labels.join(' > ')}`);
      }
      const idle = await menu(d, 'sessionMenuItems', sessionIn(d, 'c14'));
      await pressItem(idle, 'Mark as read');
      await pressItem(idle, 'Resume with config…');
      d.snap('an unread idle session: mark as read, resume');
      const dismiss = await menu(d, 'sessionMenuItems', sessionIn(d, 'a2'));
      await pressItem(dismiss, 'Dismiss');
      d.snap('dismiss');
      const launched = await menu(d, 'sessionMenuItems', { ...sessionIn(d, 'a3'), launchedBy: 'alpha', sessionId: 'x8' });
      await pressItem(launched, 'Launched by alpha');
      d.snap('launch item');
    },
  },
  'move-items': {
    results: { setSessionAssignment: {}, createTrack: { track: { id: 't77' } } },
    async run(d) {
      const inProject = sessionIn(d, 'a3');
      d.world.sessionMap.set('term9', { ...inProject, sessionId: 'term9', type: 'terminal', projectId: 'p1', trackId: null });
      d.snap('inside a menu: projects behind one row', { items: plain(await menu(d, 'sessionMoveItems', inProject, { inMenu: true })) });
      d.snap('in the popover', { items: plain(await menu(d, 'sessionMoveItems', inProject)) });
      d.snap('a session outside every project, in a menu', { items: plain(await menu(d, 'sessionMoveItems', sessionIn(d, 'o1'), { inMenu: true })) });
      d.snap('and in the popover', { items: plain(await menu(d, 'sessionMoveItems', sessionIn(d, 'o1'))) });
      d.snap('a track session', { items: plain(await menu(d, 'sessionMoveItems', sessionIn(d, 'a1'))) });
      const items = await menu(d, 'sessionMoveItems', sessionIn(d, 'a1'));
      await pressItem(items, 'General');
      await d.settle();
      d.snap('move to General', { track: sessionIn(d, 'a1').trackId });
      await pressItem(items, 'Move to project', 'Web');
      await d.settle();
      d.snap('move to another project', { project: sessionIn(d, 'a1').projectId });
      d.world.promptAnswer = 'Fresh';
      await pressItem(items, 'New track from here…');
      await d.settle();
      d.snap('a new track from here', { track: sessionIn(d, 'a1').trackId });
      d.world.promptAnswer = null;
      await pressItem(items, 'New track from here…');
      d.snap('a prompt that is cancelled does nothing');
      const filed = await menu(d, 'sessionMoveItems', sessionIn(d, 'a3'), { inMenu: true });
      await pressItem(filed, 'Remove from Shop <demo>…');
      await d.settle();
      d.snap('remove from project: confirmed', { projectId: sessionIn(d, 'a3').projectId });
    },
  },
  'move-items-refused': {
    confirm: false,
    results: { setSessionAssignment: { error: 'Cannot move' }, createTrack: { error: 'Cannot create' } },
    async run(d) {
      const inProject: Json = { ...sessionIn(d, 'a3'), projectId: 'p1' };
      const items = await menu(d, 'sessionMoveItems', inProject, { inMenu: true });
      await pressItem(items, 'Remove from Shop <demo>…');
      d.snap('remove declined');
      await pressItem(items, 'Build');
      await d.settle();
      d.snap('move refused: the alert', { track: inProject.trackId });
      d.world.promptAnswer = 'Fresh';
      await pressItem(items, 'New track from here…');
      await d.settle();
      d.snap('track not created: the alert');
    },
  },
  'new-session-menu': {
    async run(d) {
      const shop = project(d, 'p1');
      const [t1] = jsonList(shop.tracks);
      d.snap('items of a project', { items: plain(await menu(d, 'newSessionItems', shop, null)) });
      d.snap('items of a track', { items: plain(await menu(d, 'newSessionItems', shop, t1)) });
      d.snap('terminal rows: the project folder and the attached ones', { items: plain(await menu(d, 'terminalLaunchItems', shop, { projectPath: `${HOME}/shop/app` })) });
      d.snap('terminal rows when the track folder is the project folder', { items: plain(await menu(d, 'terminalLaunchItems', shop, { projectPath: `${HOME}/shop` })) });
      const anchor = d.world.projectsContent.ownerDocument.createElement('button');
      await d.call('showNewSessionMenu', shop, null, anchor);
      const shown = d.world.lastMenu;
      d.snap('the menu with its tracks', { items: plain(shown) });
      await pressItem(shown, 'In a track').catch(() => undefined);
      await pressItem(shown, 'Build', 'Codex');
      await d.settle();
      d.snap('a track row, a CLI');
      await pressItem(shown, 'OpenCode');
      await pressItem(shown, 'Terminal');
      await pressItem(shown, 'OpenCode, configure…');
      await d.settle();
      d.snap('the project rows');
      await d.call('showNewSessionMenu', project(d, 'p2'), null, anchor);
      d.snap('a project without tracks has no In a track', { items: plain(d.world.lastMenu) });
    },
  },
  'stop-all-and-tabs': {
    async run(d) {
      const shop = project(d, 'p1');
      d.snap('nothing running', { items: plain(await menu(d, 'stopAllMenuItems', shop)) });
      const works: Array<[string, Work]> = [
        ['one session', { sessions: [{}], tasks: [], busy: [] }],
        ['sessions and tasks', { sessions: [{}, {}], tasks: [{}], busy: [] }],
        ['everything', { sessions: [{}], tasks: [{}, {}], busy: [{}] }],
        ['only busy', { sessions: [], tasks: [], busy: [{}, {}] }],
      ];
      for (const [label, work] of works) {
        d.world.runningWork = { p1: work };
        d.snap(label, { items: plain(await menu(d, 'stopAllMenuItems', shop)) });
      }
      const items = await menu(d, 'stopAllMenuItems', shop);
      await need(jsonList(items)[0], 'the first row').onClick;
      await pressItem(items, 'Stop all');
      d.snap('click Stop all');
      const tab = await menu(d, 'projectTabMenuItem', shop, 'knowledge', '<svg></svg>');
      d.snap('a tab row', { item: plain([tab]) });
      await callPage(json(tab), 'onClick');
      await callPage(json(json(tab).side), 'onClick');
      d.snap('its clicks');
    },
  },
  'fork-in-place': {
    async run(d) {
      await d.call('forkSessionInPlace', { ...sessionIn(d, 'a1'), projectPath: `${HOME}/shop/app` });
      d.snap('a session of a track');
      await d.call('forkSessionInPlace', { ...sessionIn(d, 'a3'), projectPath: `${HOME}/shop` });
      d.snap('a session of the project');
      await d.call('forkSessionInPlace', sessionIn(d, 'o1'));
      d.snap('a session outside every project');
    },
  },
  'attach-folder-plain': {
    results: { browseFolders: [`${HOME}/pick`], getFolderGitStatus: { git: false } },
    async run(d) {
      const shop = project(d, 'p1');
      d.snap('last attached folder', { last: await d.call('lastAttachedFolder', shop), none: await d.call('lastAttachedFolder', { folders: [] }), source: await d.call('lastAttachedFolder', { folders: [{ path: '/a', sourcePath: '/src' }] }), noFolders: await d.call('lastAttachedFolder', {}) });
      await d.call('attachFolderAsk', shop);
      d.snap('a plain folder is attached as it is');
    },
  },
  'attach-folder-cancelled': {
    results: { browseFolders: null },
    async run(d) {
      await d.call('attachFolderAsk', project(d, 'p1'));
      d.snap('no folder picked');
    },
  },
  'attach-folder-git': {
    results: { browseFolders: [`${HOME}/repo`], getFolderGitStatus: { git: true, branch: 'feat/<x>' } },
    async run(d) {
      const shop = project(d, 'p1');
      for (const [label, act] of [
        ['as it is', async () => d.click('.np-ask-btn[data-mode="in-place"]')],
        ['new worktree', async () => d.click('.np-ask-btn[data-mode="worktree"]')],
        ['cancel', async () => d.click('.add-project-cancel-btn')],
        ['escape', async () => d.keydown('.add-project-dialog', 'Escape')],
        [
          'another key',
          async () => {
            await d.keydown('.add-project-dialog', 'a');
            await d.click('.add-project-cancel-btn');
          },
        ],
      ] as Array<[string, () => Promise<void>]>) {
        const run = await d.start('attachFolderAsk', shop);
        await d.settle();
        d.snap(`the repository question (${label})`, undefined, '.add-project-overlay');
        await act();
        await run.done;
        d.snap(`answered: ${label}`, { overlays: d.world.projectsContent.ownerDocument.querySelectorAll('.add-project-overlay').length }, '.add-project-overlay');
      }
    },
  },
  'attach-folder-git-error': {
    results: {
      browseFolders: [`${HOME}/repo`],
      getFolderGitStatus: () => {
        throw new Error('no git');
      },
    },
    async run(d) {
      await d.call('attachFolderAsk', project(d, 'p1'));
      d.snap('a failing git check is a plain folder');
    },
  },
  'ask-repo-mode': {
    async run(d) {
      const run = await d.start('askRepoMode', `${HOME}/odd <repo>`, {});
      d.snap('without a branch', undefined, '.add-project-overlay');
      await d.click('.add-project-cancel-btn');
      d.snap('answer', { answer: await run.done });
    },
  },
};
