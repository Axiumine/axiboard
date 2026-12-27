// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The inline colours the React views write, under every app theme: the goldens
// were captured while the INLINE MutationObserver of app-theme.ts painted them
// (before R23); since R23 the views paint them themselves (theme/paint.ts,
// usePainter) and must give the same goldens. Each scenario
// mounts the real component on document.body under the real theme runtime
// (inline-paint.harness.ts, testing/inline-paint-kit.tsx) and reads the DOM, so the test does not depend on
// HOW the colours get painted: only on what ends up on the elements.
//
// Per scenario: (1) mount under the app's own look; (2) switch to every theme in
// turn and record what the INLINE elements carry (a theme CHANGE repaints);
// (3) for every theme, mount a fresh copy under it and expect the same (a view
// first drawn under a theme); (4) golden. Goldens: testing/golden/r23b/__goldens__/
// inline-paint-<scenario>.json, written the first time and compared after.
//
// Then the observer's own pass, which AppTheme.paint(node) keeps for content
// built off the page: run over every view drawn in the app's own colours
// (RawColors), it gives exactly what the view draws by itself under the theme,
// so the old paintElement over the views' DOM would have nothing to change.
// Run: npx vitest run src/renderer/theme/inline-paint.equiv.test.tsx
/// <reference types="node" />
process.env.TZ = 'UTC';

import { expect, onTestFinished, test, vi } from 'vitest';
// The project page reads the project helpers through projectHelpers() (R23e): here they are the ones
// beforeAll puts on window, as the page's globals were.
vi.mock('../views/projects/helpers-island', async (actual) => (await import('../../../testing/window-forward')).projectHelpersFromWindow(await actual()));
import { unmountIsland } from '../app/mount';
import * as React from 'react';
import { act } from 'react';
import * as UsageChart from '../../../shared/src/usage-chart';
import { repoColorMap } from '../../../shared/src/repo-colors';
import { starTintColor } from '../../../shared/src/star-tints';
import { computeGitGraphLayout } from '../../../shared/src/git-graph-layout';
import { NOW } from '../../../testing/golden/r20a/helpers.fixtures';
import { createWorld as createListWorld } from '../../../testing/golden/r20a/list-world';
import { INLINE } from './inline-paint.harness';
import { installPage, kit, paintPass, render, scenario } from '../../../testing/inline-paint-kit';
import type { Json } from '../../../testing/inline-paint-kit';
// sidebar
import { SessionRow as SidebarSessionRow } from '../views/sidebar/sessions/SessionRow';
import { starIconSvg } from '../views/sidebar/sessions/model';
import type { SessionRowData } from '../views/sidebar/sessions/model';
import { SidebarUi } from '../views/sidebar/sessions/ui-state';
// projects
import { htmlNodes } from '../views/projects/html-nodes';
import { setListEnv } from '../views/projects/list-env';
import type { ListEnv } from '../views/projects/list-env';
import { SessionPaneList } from '../views/projects/ProjectList';
import type { PProject, PSession } from '../views/projects/types';
// project page
import { TrackCard } from '../views/project-page/TrackCard';
import { TrackSettingsRow } from '../views/project-page/TrackSettingsRow';
import type { ShellProject, ShellTrack } from '../views/project-page/shell-state';
// transcript
import { Transcript } from '../views/transcript/Transcript';
import { renderToolUse } from '../views/transcript/entries';
import type { EntryView } from '../views/transcript/entries';
// task manager
import { DiskCard, MemoryCard } from '../views/task-manager/Summary';
import type { Snapshot } from '../views/task-manager/controller';
import type { ProcessUsage } from '../views/task-manager/types';
// pull requests
import { PrdLabel } from '../views/pull-requests/conversation';
import { PrRepoTag } from '../views/pull-requests/list';
// viewer
import { ViewerToolbar, emptyViewerToolbarRefs, initialViewerToolbarState } from '../views/viewer/ViewerToolbar';
import { flashButtonText } from '../views/viewer/viewer-toolbar';
// worktrees
import { RepoTabs } from '../views/worktrees/RepoTabs';
import { WorktreesList } from '../views/worktrees/WorktreesList';
import type { Worktree, WorktreeRepo, WorktreesProject, WorktreesState } from '../views/worktrees/worktrees-list';
// git graph
import { GitGraphBranchesSection, GitGraphHeadBranches } from '../views/git-graph/control-bar';
import type { GgBranchesSection } from '../views/git-graph/control-bar';
import { gitGraphRenderGraphSvg } from '../views/git-graph/render';
import { GitGraphClip, GitGraphRepoCell } from '../views/git-graph/table';
import type { GgProject, GgSlice, GgState } from '../views/git-graph/types';
// knowledge
import { KnowledgeTrace } from '../views/knowledge/trace';
import type { TraceView } from '../views/knowledge/explore-state';
import { knState, knViewData } from '../views/knowledge/state';
import type { KnProject } from '../views/knowledge/state';
import { instance, must } from '../../../testing/must';
import { partly, unchecked } from '../../../testing/stand-in';
installPage();

// ---- a. the Sessions tab's row: a starred session's pin ----

function sessionRowData(id: string, tint: number | null): SessionRowData {
  const starred = tint !== null;
  return {
    kind: 'session', id: `si-${id}`, sessionId: id, session: partly<SessionRowData['session']>({}), className: 'session-item', active: false, folderLabel: '',
    title: `Session ${id}`, starred, pinTitle: starred ? 'Unpin session' : 'Pin session', pinColor: starred ? starTintColor(tint, id) : '',
    starHtml: starIconSvg(starred), markTitle: 'Claude session', markIconHtml: '', dotRunning: false, leaveOut: false, timeTitle: id, timeText: '5m ago',
    scheduleChipHtml: null, launchChipHtml: null, archiveButton: true, archiveTitle: 'Archive', forkButton: false, unreadTitle: 'Mark as unread',
    unreadIconHtml: '', dismissible: false, stopTitle: 'Stop session', middleClass: 'session-middle session-middle--bare', owner: null, folder: null,
    ram: { props: {}, text: '' },
  };
}

scenario('sidebar-session-pin', {
  async mount(container) {
    const ui = new SidebarUi();
    await render(container, (
      <div>
        {([['a1', 0], ['a2', 4], ['a3', 6], ['a4', null]] satisfies [string, number | null][]).map(([id, tint]) => (
          <SidebarSessionRow key={id} row={sessionRowData(id, tint)} bound={undefined} ui={ui} generation={1} />
        ))}
      </div>
    ));
  },
});

// ---- b. the Projects view's session row: pin and track tag ----

scenario('projects-session-row', {
  async mount(container) {
    const project = kit.project('p1');
    const starred = partly<PSession>({ ...(must(project.tracks)[0].sessions[0] as Json), starred: 1, starTint: 5 });
    const plain = project.sessions[0];
    const former = partly<PSession>({ ...(project.sessions[0] as Json), sessionId: 's1b', starred: 1, starTint: 2, formerTrackName: 'Old track' });
    const { SessionRow } = kit.views;
    await render(container, (
      <div>
        <SessionRow project={project} session={starred} showTrack />
        <SessionRow project={project} session={plain} showTrack />
        <SessionRow project={project} session={former} showTrack />
      </div>
    ));
  },
});

// ---- c. the project's square (markHtml through the HTML to React parser) ----

scenario('projects-mark', {
  async mount(container) {
    const named = (id: string, name: string): PProject => partly<PProject>({ id, name, tracks: [], sessions: [] });
    const { helpers } = kit;
    await render(container, (
      <div>
        {[named('p-shop', 'Shop demo'), named('p-blog', 'Blog'), named('p-web', 'Web & API')].map(p => (
          <React.Fragment key={p.id}>{htmlNodes(helpers.markHtml(p, 28))}{htmlNodes(helpers.markHtml(p, 38, 'proj-mark--lg'))}</React.Fragment>
        ))}
      </div>
    ));
  },
});

// ---- d. the drawer's groups: their colour ----

scenario('projects-pane-sections', {
  async mount(container) {
    const world = createListWorld(document);
    world.trackColors = kit.helpers.trackColors;
    (world.projectsUi as Json).groupMode = 'track';
    // The list's page stays for the whole test: a view draws again (a theme change) with it.
    const before = setListEnv(unchecked<ListEnv>(world));
    onTestFinished(() => { setListEnv(before); });
    const shop = must(unchecked<PProject[]>(world.cachedProjectTreeAll.projects).find(p => p.id === 'p1'));
    const web = must(unchecked<PProject[]>(world.cachedProjectTreeAll.projects).find(p => p.id === 'p2'));
    await render(container, <div><SessionPaneList project={shop} rev={1} /><SessionPaneList project={web} rev={2} /></div>);
  },
});

// ---- e, f. the project page: a track's card, a track's settings row ----

const shellProject = (): ShellProject => kit.project('p1');

scenario('project-page-track-cards', {
  async mount(container) {
    const project = shellProject();
    await render(container, (
      <div>
        <TrackCard project={project} track={null} />
        {must(project.tracks).map(track => <TrackCard key={track.id} project={project} track={track} />)}
      </div>
    ));
  },
});

scenario('project-page-track-settings', {
  async mount(container) {
    const project = shellProject();
    const tracks = [...must(project.tracks), partly<ShellTrack>({ id: 't2', name: 'Docs', cwd: null, cli: null, status: 'active', sessions: [] })];
    await render(container, <div>{tracks.map(track => <TrackSettingsRow key={track.id} project={project} track={track} />)}</div>);
  },
});

// ---- g. the transcript: a tool block's bullet ----

scenario('transcript-tool-bullets', {
  async mount(container) {
    const tools: [string, Json][] = [
      ['Read', { file_path: '/work/demo/src/app.ts' }], ['Bash', { command: 'npm test' }], ['Edit', { file_path: '/work/demo/a.ts', old_string: 'a', new_string: 'b' }],
      ['Grep', { pattern: 'TODO' }], ['Task', { description: 'Explore', prompt: 'Look around' }], ['Write', { file_path: '/work/demo/new.ts', content: 'x' }],
      ['SomeUnknownTool', { value: 1 }],
    ];
    const entries: EntryView[] = tools.map(([name, input]) => ({ kind: 'tool', block: renderToolUse({ type: 'tool_use', name, input }) }));
    await render(container, <Transcript entries={entries} />);
  },
});

// ---- h. the Task Manager's ring: slices and legend dots ----

scenario('task-manager-ring', {
  async mount(container) {
    const GB = 1024 ** 3;
    const MB = 1024 ** 2;
    const owner = (id: string, rss: number) => ({ kind: 'session' as const, id, runtime: 'claude', pid: 100, rssBytes: rss, cpu: 1, processCount: 1, found: true, projectPath: '/work/demo', processes: [] });
    const data = partly<ProcessUsage>({
      platform: 'darwin', sampledAt: NOW, memoryMeasure: 'footprint', totalMemBytes: 16 * GB, usedMemBytes: 11 * GB, app: { rssBytes: 600 * MB, processCount: 5 },
      owners: [owner('s1', 2.5 * GB), owner('s2', 1.2 * GB), { ...owner('s3', 800 * MB), kind: 'task', label: 'npm run dev' }],
      disks: [{ name: 'Main disk', mount: '/', totalBytes: 500e9, freeBytes: 40e9, primary: true }],
    });
    const memory = UsageChart.memorySlices(unchecked(data), { labelFor: (o: { id?: string }) => `Session ${o.id ?? 'task'}` });
    const disk = UsageChart.diskSlices(unchecked(must(data.disks)[0]), { projects: unchecked([{ id: 'p1', name: 'demo-shop', bytes: 3e9, ringBytes: 3e9, folders: [] }, { id: 'p2', name: 'blog', bytes: 1.5e9, ringBytes: 5e8, folders: [] }]) });
    const snap = partly<Snapshot>({
      drawn: true, data, error: null, expanded: new Set(), stopAsked: new Set(), stopInFlight: new Set(), killAsked: new Set(), activeSlice: null,
      projectDisk: null, openLegend: new Set(), diskDirs: new Map(), mem: { slices: unchecked(memory.slices) }, disk: { slices: disk.slices, level: disk.level },
    });
    await render(container, <div className="pm-summary"><MemoryCard snap={snap} data={data} /><DiskCard snap={snap} data={data} /></div>);
  },
});

// ---- i. a pull request's labels ----

scenario('pull-request-labels', {
  async mount(container) {
    const labels: [string, string][] = [['bug', 'd73a4a'], ['enhancement', 'a2eeef'], ['good first issue', '7057ff'], ['wontfix', 'ffffff'], ['help wanted', '0e8a16'], ['triage', 'fbca04'], ['plain', 'ededed'], ['no colour', '']];
    await render(container, <div>{labels.map(([name, color]) => <PrdLabel key={name} label={partly({ name, color, description: `The ${name} label` })} />)}</div>);
  },
});

// ---- j. the viewer's toolbar while its buttons flash ----

scenario('viewer-toolbar-flash', {
  async mount(container) {
    const state = initialViewerToolbarState();
    state.flash = { save: true, copyPath: true, copyContent: true };
    await render(container, (
      <div className="viewer-toolbar">
        <ViewerToolbar
          flags={{ copyPath: true, copyContent: true, save: true, wrap: true, find: true, close: true }} state={state} refs={emptyViewerToolbarRefs()}
          isMac manager="Finder" icons={{ openExternal: '', reveal: '', popOut: '' }}
        />
      </div>
    ));
  },
});

// ---- k, l. the repository tabs and the worktrees' groups ----

const REPOS = ['/work/demo/shop', '/work/demo/api', '/work/demo/lib'];
const repoColours = repoColorMap(REPOS);

scenario('worktrees-repo-tabs', {
  async mount(container) {
    const repos = REPOS.map(p => ({ path: p, label: p.split('/').pop(), title: p }));
    await render(container, <RepoTabs repos={repos} selection={{ primary: REPOS[0], paths: REPOS }} multi colors={repoColours} />);
  },
});

scenario('worktrees-list-groups', {
  async mount(container) {
    const wt = (p: string, branch: string): Worktree => ({ path: p, branch, isMain: true, kind: 'main', exists: true, attached: true, dirty: false, ahead: 0, behind: 0, modified: NOW - 60_000, created: NOW - 3_600_000 });
    const repositories: WorktreeRepo[] = REPOS.map(p => ({ id: `${p}/.git`, name: must(p.split('/').pop()), mainPath: p, attachedFolders: [p], worktrees: [wt(p, 'main')] }));
    const project: WorktreesProject = { folders: REPOS.map(path => ({ path })), root: '/work/demo' };
    const state: WorktreesState = { repositories, selectedRepo: REPOS[0], selectedRepos: REPOS, settings: {}, query: '', filter: 'all' };
    await render(container, <WorktreesList project={project} state={state} env={{ homeDir: '/home/demo', platform: 'darwin', hasChangesApi: true, live: new Map(), colors: repoColours }} />);
  },
});

// ---- m. a pull request row's repository tag ----

scenario('pull-request-repo-tags', {
  async mount(container) {
    await render(container, <div>{REPOS.map(p => <PrRepoTag key={p} tag={partly({ name: must(p.split('/').pop()), color: must(repoColours[p]), title: p })} />)}</div>);
  },
});

// ---- n. History: the repository cells, the branches and the graph ----

scenario('git-graph-repo-colours', {
  async mount(container) {
    const repositories = REPOS.map(p => ({ path: p, branch: 'main', label: must(p.split('/').pop()) }));
    const slices = new Map(repositories.map(r => [r.path, partly<GgSlice>({ headBranchName: `feature/${r.label}` })]));
    const state = partly<GgState>({ repositories, selectedRepo: must(REPOS[0]), selectedRepos: REPOS, slices });
    const project = partly<GgProject>({ id: 'p1', root: '/work/demo', folders: REPOS.map(path => ({ path })) });
    const sections: GgBranchesSection[] = repositories.map(r => ({
      path: r.path, view: partly({}), names: ['main', `feature/${r.label}`], selected: new Set(['main']), label: r.label, color: must(repoColours[r.path]),
    }));
    await render(container, (
      <div>
        {repositories.map(r => <GitGraphRepoCell key={r.path} meta={{ name: r.label, color: must(repoColours[r.path]), title: r.path }} />)}
        <GitGraphHeadBranches project={project} state={state} />
        {sections.map(section => <GitGraphBranchesSection key={section.path} section={section} tab="branches" multi />)}
      </div>
    ));
  },
});

// The graph's SVG is the real gitGraphRenderGraphSvg output on a small graph (an uncommitted node, the
// checked-out commit, a merge, a stash), set in the clip the way GitGraphTBody does (table.tsx).
scenario('git-graph-svg', {
  async mount(container) {
    const commit = (hash: string, parents: string[], date: string, extra: Json = {}) => ({ hash, shortHash: hash.slice(0, 7), parents, subject: `Commit ${hash}`, authorDate: date, commitDate: date, refs: { heads: [], remotes: [], tags: [] }, ...extra });
    const rows = [
      { hash: '#uncommitted', kind: 'uncommitted', parents: ['m1'] },
      commit('m1', ['c2', 'f1'], '2025-12-31T10:00:00Z', { isHead: true }),
      commit('f1', ['c1'], '2025-12-30T10:00:00Z'),
      commit('c2', ['c1'], '2025-12-29T10:00:00Z'),
      { hash: 's1', kind: 'stash', parents: ['c2'] },
      commit('c1', [], '2025-12-28T10:00:00Z'),
    ];
    const layout = computeGitGraphLayout(unchecked(rows), 'date');
    const svg = gitGraphRenderGraphSvg(unchecked(rows), unchecked(layout), {});
    await render(container, <GitGraphClip height={rows.length * 28} svg={svg} />);
  },
});

// ---- o. the Node Knowledge trace: risk colours ----

const knProject = (id: string): KnProject => ({ id, root: '/work/demo', folders: [{ path: '/work/demo', mode: 'in-place' }] });
const KN_FOLDER = '/work/demo';

async function renderTrace(container: HTMLElement, id: string, data: Partial<TraceView>): Promise<void> {
  const project = knProject(id);
  const state = knState(project);
  state.view = 'trace';
  Object.assign(knViewData<TraceView>(state, 'trace', KN_FOLDER), { init: true, name: 'charge', mode: 'calls', direction: 'both', depth: 3, tests: false, show: 'graph', tree: null, list: null, loading: false, error: null, ambiguity: null, selected: null }, data);
  const hostRef = { current: instance(container, HTMLDivElement) };
  await render(container, <KnowledgeTrace project={project} folder={KN_FOLDER} body={document.body} state={state} hostRef={hostRef} redraw={() => {}} redrawTab={() => {}} />);
}

scenario('knowledge-trace-graph', {
  async mount(container) {
    const tree = {
      qn: 'shop.api.charge', name: 'charge', risk: 'HIGH',
      callers: [{ qn: 'shop.cart.checkout', name: 'checkout', risk: 'CRITICAL' }, { qn: 'shop.cron.retry', name: 'retry', risk: 'LOW', children: [] }, { qn: 'shop.cli.run', name: 'run' }],
      callees: [{ qn: 'shop.db.save', name: 'save', risk: 'MEDIUM' }, { qn: 'shop.mail.send', name: 'send', risk: 'LOW' }, { qn: 'shop.log.write', name: 'write', risk: 'NONE', children: [] }],
    };
    await renderTrace(container, 'kn-graph', { tree, selected: 'root' });
  },
});

scenario('knowledge-trace-list', {
  async mount(container) {
    const symbol = (qn: string, risk: string | null, hop: number) => ({ qn, name: qn.split('.').pop(), label: 'Function', file: 'src/a.js', start: 1, end: 9, risk, hop });
    const list = {
      root: 'shop.api.charge', cursor: null, callersTotal: 2, calleesTotal: 3,
      callers: [symbol('shop.cart.checkout', 'CRITICAL', 1), symbol('shop.cron.retry', 'LOW', 2)],
      callees: [symbol('shop.db.save', 'MEDIUM', 1), symbol('shop.mail.send', 'HIGH', 1), symbol('shop.log.write', null, 2)],
    };
    await renderTrace(container, 'kn-list', { show: 'list', list: unchecked(list) });
  },
});

// ---- p. two imperative writers ----

scenario('writer-pane-star', {
  only: 'button.pane-pin',
  async mount(container) {
    // Rows as buildSessionRow builds them (a track card's): islands whose star paintPaneStar paints afterwards.
    const project = kit.project('p1');
    const rows = [0, 1, 2].map(i => partly<PSession>({ ...(project.sessions[0] as Json), sessionId: `w${i}`, starred: 0 }));
    await act(async () => { for (const session of rows) container.appendChild(kit.helpers.buildSessionRow(project, session)); });
    onTestFinished(() => { container.querySelectorAll('.pane-session').forEach(row => { unmountIsland(row, { sync: true }); }); });
  },
  after(container) {
    // As updateProjectStatusDots does for a pin made from the phone: paintPaneStar on each row's star.
    container.querySelectorAll<HTMLElement>('.pane-pin').forEach((pin, i) => {
      kit.helpers.paintPaneStar(pin, partly<PSession>({ sessionId: `w${i}`, starred: 1, starTint: i * 3 }));
    });
  },
});

scenario('writer-flash-button', {
  async mount(container) {
    container.innerHTML = '<div class="viewer-toolbar-controls"><button type="button" class="fp-toolbar-btn fp-icon-btn">c</button><button type="button" class="fp-toolbar-btn fp-icon-btn fp-save-btn">s</button></div>';
  },
  after(container) {
    // The flash resets itself after 1200 ms; the timer never runs here, so the colours stay for the reading.
    vi.useFakeTimers({ toFake: ['setTimeout', 'Date'] });
    vi.setSystemTime(NOW);
    try { container.querySelectorAll<HTMLElement>('.fp-toolbar-btn').forEach(btn => flashButtonText(btn, 'Copied')); } finally { vi.useRealTimers(); vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(NOW); }
  },
});

test('the INLINE list of the harness is what the scenarios read', () => {
  expect(INLINE).toContain('.session-pin');
});

paintPass();
