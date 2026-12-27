// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios of the project tree, identity marks and session rows, part of helpers.fixtures.ts.

import type { Scenario } from './helpers-types';
import type { Json } from './helpers-world';
import { jsonList, json, element, jsonOrNull } from '../read';
import { fieldsIn } from '../../../src/common/unknown-values';
import { project, session, NOW, plainValue, HOME, firstSession, track } from './helpers-world';
import { need } from '../../need-value';

export const TREE_SCENARIOS: Record<string, Scenario> = {
  // --- the project tree ---
  'tree-current': {
    async run(d) {
      const ui = d.consts.projectsUi as Json;
      const ids = (tree: unknown): unknown => jsonList(fieldsIn(tree).projects || []).map((p) => `${String(p.id)}:${jsonList(p.sessions).length}`);
      d.snap('working', { tree: ids(await d.call('currentProjectTree')) });
      d.world.searchMatchIds = new Set(['s1']);
      d.snap('searching', { tree: ids(await d.call('currentProjectTree')) });
      d.world.searchMatchIds = null;
      d.world.showArchived = true;
      d.snap('archived shown', { tree: ids(await d.call('currentProjectTree')) });
      d.snap('find', {
        none: await d.call('findTreeProject', null),
        p1: json(await d.call('findTreeProject', 'p1')).name,
        p2: json(await d.call('findTreeProject', 'p2')).name,
        missing: await d.call('findTreeProject', 'nope'),
      });
      d.world.cachedProjectTree = undefined;
      d.snap('only the full tree', { p3: json(await d.call('findTreeProject', 'p3')).name });
      ui.selectedProjectId = 'p2';
      d.snap('selected', { name: json(await d.call('selectedProject')).name });
      ui.selectedProjectId = 'gone';
      d.snap('selected gone', { value: await d.call('selectedProject') });
    },
  },
  'tree-sessions': {
    async run(d) {
      const p1 = project('p1', d.world);
      const ids = (list: unknown): string[] => jsonList(list).map((s) => String(s.sessionId));
      session(d.world, 's5').eventTime = NOW;
      d.snap('archived', {
        all: ids(await d.call('archivedSessionsOf', p1)),
        general: ids(await d.call('archivedSessionsOf', p1, 'general')),
        t1: ids(await d.call('archivedSessionsOf', p1, 't1')),
        t2: ids(await d.call('archivedSessionsOf', p1, 't2')),
        unknown: ids(await d.call('archivedSessionsOf', p1, 'zz')),
        p2: ids(await d.call('archivedSessionsOf', project('p2', d.world))),
        notInFullTree: ids(await d.call('archivedSessionsOf', { id: 'new', sessions: [{ sessionId: 'n1', archived: 1 }, { sessionId: 'n2' }], tracks: [] })),
      });
      d.snap('all sessions', {
        p1: ids(await d.call('projectSessionsAll', p1)),
        p3: ids(await d.call('projectSessionsAll', project('p3', d.world))),
        bare: ids(await d.call('projectSessionsAll', {})),
      });
    },
  },
  'tree-archived-section': {
    async run(d) {
      const p1 = project('p1', d.world);
      const sessions = jsonList(await d.call('archivedSessionsOf', p1));
      const closed = element(await d.call('buildArchivedSection', p1, sessions, 'pane:p1', { showTrack: true, rowClass: 'pane-session archived' }));
      d.document.body.appendChild(closed);
      d.snap('closed', { html: d.html(closed) });
      await d.click(need(closed.querySelector('.archived-toggle')));
      d.snap('clicked open', { storage: d.storage(), ui: plainValue((d.consts.projectsUi as Json).archivedOpen) });
      const open = element(await d.call('buildArchivedSection', p1, sessions, 'pane:p1', { showTrack: false, rowClass: 'tcard-session' }));
      d.document.body.appendChild(open);
      d.snap('open', { html: d.html(open) });
      await d.click(need(open.querySelector('.archived-toggle')));
      d.snap('clicked closed', { storage: d.storage(), ui: plainValue((d.consts.projectsUi as Json).archivedOpen) });
      const empty = element(await d.call('buildArchivedSection', p1, [], 'pane:none', {}));
      d.snap('empty', { html: d.html(empty) });
    },
  },
  'tree-paths': {
    async run(d) {
      d.snap('basename', {
        unix: await d.call('pathBasename', '/a/b/c'),
        windows: await d.call('pathBasename', 'C:\\work\\demo\\app'),
        trailing: await d.call('pathBasename', '/a/b/c/'),
        root: await d.call('pathBasename', '/'),
        empty: await d.call('pathBasename', ''),
        none: await d.call('pathBasename', null),
      });
      d.snap('inside', {
        same: await d.call('isPathInside', '/a/b', '/a/b'),
        child: await d.call('isPathInside', '/a/b/c', '/a/b'),
        sibling: await d.call('isPathInside', '/a/bc', '/a/b'),
        windows: await d.call('isPathInside', 'C:\\w\\x', 'C:\\w'),
        noRoot: await d.call('isPathInside', '/a', ''),
        noChild: await d.call('isPathInside', null, '/a'),
      });
      d.snap('labels', {
        root: await d.call('projectRootLabel', `${HOME}/shop`),
        inside: await d.call('projectRootLabel', `${HOME}/shop/packages/ui`),
        other: await d.call('projectRootLabel', '/elsewhere'),
        mode: [await d.call('projectFolderMode', `${HOME}/shop.worktrees/feat`), await d.call('projectFolderMode', `${HOME}/shop`), await d.call('projectFolderMode', '/nope')],
        branch: [await d.call('projectBranchName', project('p1', d.world)), await d.call('projectBranchName', project('p2', d.world)), await d.call('projectBranchName', project('p3', d.world)), await d.call('projectBranchName', { id: 'x', sharedBranch: true })],
      });
      const owner = async (session: unknown): Promise<unknown> => {
        const found = jsonOrNull(await d.call('projectForSession', session));
        return found ? { project: json(found.project).id, byCwd: found.byCwd } : null;
      };
      d.snap('owner', {
        none: await owner(null),
        explicit: await owner({ projectId: 'p2' }),
        unknownId: await owner({ projectId: 'nope', projectPath: `${HOME}/web/sub` }),
        byFolder: await owner({ projectPath: `${HOME}/shop/sub` }),
        outside: await owner({ projectPath: '/elsewhere' }),
      });
    },
  },
  'tree-mutations': {
    async run(d) {
      const names = (tree: unknown): unknown =>
        jsonList(json(tree).projects).map((p) => ({
          id: p.id,
          sessions: jsonList(p.sessions).map((s) => s.sessionId),
          tracks: jsonList(p.tracks || []).map((t) => [t.id, jsonList(t.sessions).map((s) => s.sessionId)]),
        }));
      const working = json(d.world.cachedProjectTree);
      const before = firstSession(working);
      session(d.world, 's1').name = 'Fix login (renamed)';
      d.world.sessionMap.delete('s6');
      await d.callSync('dedupTree', working);
      const after = firstSession(working);
      d.snap('dedup', {
        merged: after.name,
        sameObject: after === d.world.sessionMap.get('s1'),
        replaced: before !== after,
        addedToMap: d.world.sessionMap.has('s6'),
        tree: names(working),
      });
      await d.callSync('dedupTree', null);
      await d.callSync('injectPendingIntoTree', null);
      await d.callSync('injectPendingIntoTree', { sessionId: 'n0' });
      await d.callSync('injectPendingIntoTree', { sessionId: 'n1', projectId: 'p1', trackId: null });
      await d.callSync('injectPendingIntoTree', { sessionId: 'n2', projectId: 'p1', trackId: 't2' });
      await d.callSync('injectPendingIntoTree', { sessionId: 'n3', projectId: 'p1', trackId: 'gone' });
      await d.callSync('injectPendingIntoTree', { sessionId: 'n1', projectId: 'p1' });
      await d.callSync('injectPendingIntoTree', { sessionId: 'n4', projectId: 'zz' });
      d.snap('injected', { working: names(d.world.cachedProjectTree), all: names(d.world.cachedProjectTreeAll) });
      await d.callSync('removeSessionFromTrees', 'n1');
      await d.callSync('removeSessionFromTrees', 's3');
      d.snap('removed', { working: names(d.world.cachedProjectTree), all: names(d.world.cachedProjectTreeAll) });
      d.world.cachedProjectTree = undefined;
      await d.callSync('removeSessionFromTrees', 's1');
      d.snap('one tree', { all: names(d.world.cachedProjectTreeAll) });
    },
  },
  'tree-tasks': {
    async run(d) {
      const p1 = project('p1', d.world);
      const [root, feat] = [`${HOME}/shop`, `${HOME}/shop.worktrees/feat`];
      d.snap('paths', { tree: await d.call('treeTaskPaths', d.world.cachedProjectTreeAll), none: await d.call('treeTaskPaths', null) });
      d.snap('targets', {
        project: await d.call('launchTargetFor', p1),
        track: await d.call('launchTargetFor', p1, track(p1, 't1')),
        trackNoCwd: await d.call('launchTargetFor', p1, track(p1, 't2')),
        withDefault: await d.call('launchTargetFor', { ...p1, defaultCwd: `${HOME}/default` }),
      });
      d.snap('no tasks', { pseudo: await d.call('taskPseudoProject', p1), running: await d.call('runningTasksFor', p1) });
      d.world.tasksByPath.set(root, {
        tasks: [
          { label: 'build', run: { running: true } },
          { label: 'lint', run: null },
        ],
        hasTaskFile: true,
      });
      d.snap('one folder', { pseudo: await d.call('taskPseudoProject', p1), running: await d.call('runningTasksFor', p1) });
      d.world.tasksByPath.set(feat, { tasks: [{ label: 'dev', run: { running: true } }], error: 'bad json' });
      d.world.tasksByPath.set('/unrelated', { tasks: [{ label: 'x' }] });
      d.snap('two folders', { pseudo: await d.call('taskPseudoProject', p1), running: await d.call('runningTasksFor', p1) });
    },
  },
  'tree-schedule-button': {
    async run(d) {
      const p1 = project('p1', d.world);
      d.snap('none', { html: await d.call('scheduleButtonHtml', p1, 'ws-sched') });
      d.world.schedules.p1 = [{ enabled: true }, { enabled: false }];
      d.snap('some on', { html: await d.call('scheduleButtonHtml', p1, 'ws-sched'), small: await d.call('scheduleButtonHtml', p1, 'ws-sched2', true) });
      d.world.schedules.p1 = [{ enabled: false }];
      d.snap('all off', { html: await d.call('scheduleButtonHtml', p1, 'ws-sched') });
      d.world.schedules.p1 = [{ enabled: true }];
      d.snap('one', { html: await d.call('scheduleButtonHtml', p1, 'ws-sched') });
      d.world.omit.add('schedulesForProject');
      d.snap('without schedules.js', { html: await d.call('scheduleButtonHtml', p1, 'ws-sched') });
    },
  },
  'tree-launch-from-track': {
    async run(d) {
      const p1 = project('p1', d.world);
      const anchor = d.document.createElement('button');
      anchor.id = 'plus';
      await d.call('launchFromTrack', p1, track(p1, 't1'), anchor);
      d.snap('track with a cli');
      await d.call('launchFromTrack', p1, track(p1, 't2'), anchor);
      d.snap('track without');
      await d.call('launchFromTrack', p1, null, anchor);
      d.snap('no track');
    },
  },

  // --- identity ---
  'identity-marks': {
    async run(d) {
      d.snap('hue', { values: [await d.call('projectHue', 'p1'), await d.call('projectHue', 'a-much-longer-project-identifier'), await d.call('projectHue', ''), await d.call('projectHue', 42), await d.call('projectHue', undefined)] });
      const names = ['Organization & SSO', 'web-app', 'shop', 'x', '  spaced   out  ', '& & &', '', null, 'snake_case_name', 'élan vital', '日本語 テスト', '3d printer'];
      const initials: unknown[] = [];
      for (const name of names) initials.push(await d.call('projectInitials', name));
      d.snap('initials results', { initials });
      d.snap('mark', {
        plain: await d.call('markHtml', project('p1', d.world)),
        big: await d.call('markHtml', project('p3', d.world), 40, 'proj-mark--lg'),
        icon: await d.call('markHtml', project('p2', d.world)),
        iconBig: await d.call('markHtml', project('p2', d.world), 52, 'x'),
        escaped: await d.call('markHtml', { id: 'q', name: 'A <b> & "c"', iconUrl: 'file:///a"b.png' }),
      });
      d.snap('mark button', { plain: await d.call('markButtonHtml', project('p1', d.world)), icon: await d.call('markButtonHtml', project('p2', d.world), 36), quoted: await d.call('markButtonHtml', { id: 'q', name: 'A "B"' }) });
    },
  },
  'identity-tracks': {
    async run(d) {
      const p1 = project('p1', d.world);
      d.snap('colors', {
        general: await d.call('trackColors', p1, null),
        t1: await d.call('trackColors', p1, track(p1, 't1')),
        t2: await d.call('trackColors', p1, track(p1, 't2')),
        unknown: await d.call('trackColors', p1, { id: 'zz' }),
        noTracks: await d.call('trackColors', project('p3', d.world), { id: 'zz' }),
      });
      d.snap('tags', {
        general: await d.call('trackTagHtml', p1, null),
        t1: await d.call('trackTagHtml', p1, track(p1, 't1')),
        t2: await d.call('trackTagHtml', p1, track(p1, 't2')),
      });
      d.snap('labels', {
        terminal: await d.call('cliLabel', { type: 'terminal' }),
        claude: await d.call('cliLabel', { runtime: 'claude' }),
        none: await d.call('cliLabel', {}),
        codex: await d.call('cliLabel', { runtime: 'codex' }),
        opencode: await d.call('cliLabel', { runtime: 'opencode' }),
        mystery: await d.call('cliLabel', { runtime: 'mystery' }),
      });
      d.snap('titles', {
        name: await d.call('sessionTitle', { name: 'Implement the following plan: do <it>' }),
        ai: await d.call('sessionTitle', { aiTitle: '  Fix   spaced ' }),
        summary: await d.call('sessionTitle', { summary: 'A summary' }),
        none: await d.call('sessionTitle', {}),
        tags: await d.call('sessionTitle', { name: '<command>/clear</command>' }),
      });
    },
  },

  // --- archiving ---
  'archive-toggle': {
    async run(d) {
      const live = session(d.world, 's1');
      await d.call('toggleArchiveSession', live);
      d.snap('archived a live session', { archived: live.archived });
      await d.call('toggleArchiveSession', live);
      d.snap('unarchived', { archived: live.archived });
      const idle = session(d.world, 's3');
      await d.call('toggleArchiveSession', idle);
      d.snap('archived an idle one', { archived: idle.archived });
    },
  },

  // --- a session row ---
  'row-variants': {
    async run(d) {
      const p1 = project('p1', d.world);
      const p2 = project('p2', d.world);
      d.world.activeSessionId = 's1';
      need(d.world.attentionSessions).add('s1');
      need(d.world.responseReadySessions).add('s3');
      need(d.world.sessionBusyState).set('s3', true);
      need(d.world.sessionSubagentState).set('s3', true);
      d.world.schedules.p1 = [];
      const row = async (label: string, proj: Json, session: Json, options?: Json): Promise<void> => {
        d.snap(label, { html: d.html(element(await d.call('buildSessionRow', proj, session, options))) });
      };
      await row('attention, general', p1, session(d.world, 's1'));
      await row('launched, starred, track', p1, session(d.world, 's3'));
      await row('terminal', p1, session(d.world, 's4'));
      await row('formerly, opencode', p2, session(d.world, 's6'), { className: 'tcard-session' });
      await row('no track tag', p1, session(d.world, 's3'), { showTrack: false });
      d.world.running.add('s3');
      await row('running', p1, { ...session(d.world, 's3'), scheduleId: 'sch1', modified: undefined, messageCount: 0, name: 'Implement the following plan: <tidy>' });
      d.world.dismissible.add('s6');
      await row('dismissible', p2, session(d.world, 's6'));
      d.world.omit.add('isDismissibleSession');
      d.world.omit.add('scheduleChipHtml');
      await row('archived, no helpers', p1, { ...session(d.world, 's2'), scheduleId: 'sch2' });
      d.world.responseReadySessions = undefined;
      d.world.sessionBusyState = undefined;
      d.world.sessionSubagentState = undefined;
      await row('without the app state', p1, session(d.world, 's4'));
      d.snap('end');
    },
  },
  'row-clicks': {
    async run(d) {
      const p1 = project('p1', d.world);
      const make = async (id: string, options: Json = {}): Promise<HTMLElement> => {
        const row = element(await d.call('buildSessionRow', p1, session(d.world, id), options));
        d.document.body.appendChild(row);
        return row;
      };
      const plain = await make('s3');
      await d.click(plain);
      await d.click(need(plain.querySelector('.pane-pin')));
      await d.click(need(plain.querySelector('.pane-row-fork')));
      d.snap('row, star, fork', { aria: need(plain.querySelector('.pane-pin')).getAttribute('aria-pressed') });
      await d.fire(plain, 'contextmenu', { clientX: 14, clientY: 22 });
      d.snap('context menu');
      await d.click(need(plain.querySelector('.pane-row-archive')));
      d.snap('archive button', { archived: session(d.world, 's3').archived });
      d.world.dismissible.add('s6');
      const dismissible = await make('s6');
      await d.click(need(dismissible.querySelector('.pane-row-archive')));
      d.snap('dismiss button', { forkButton: !!dismissible.querySelector('.pane-row-fork') });
      const terminal = await make('s4');
      d.snap('terminal row has no buttons but the star', { buttons: Array.from(terminal.querySelectorAll('button')).map((b) => b.className) });
      const nofork = await make('s6', { hoverPreview: true });
      d.snap('opencode cannot fork', { fork: !!nofork.querySelector('.pane-row-fork') });
    },
  },
  'row-star': {
    async run(d) {
      const pin = d.document.createElement('button');
      await d.call('paintPaneStar', pin, { sessionId: 's3', starred: 1 });
      d.snap('pinned', { html: d.html(pin) });
      await d.call('paintPaneStar', pin, { sessionId: 's3', starred: 0 });
      d.snap('unpinned', { html: d.html(pin) });
    },
  },
};
