// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The harness of src/renderer/theme/inline-paint.equiv.test.tsx: it mounts a scenario under every theme, compares
// its golden, then runs AppTheme.paint over the same views drawn in the app's own colours; and the page the views read.
/// <reference types="node" />
import { afterAll, beforeAll, expect, test, vi } from 'vitest';
import type * as React from 'react';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import type { Root } from 'react-dom/client';
import fs from 'node:fs';
import path from 'node:path';
import { createRequire } from 'node:module';
import { RawColors } from '../src/renderer/theme/react';
import { starTintColor } from '../shared/src/star-tints';
import { NOW, createWorld as createHelpersWorld } from './golden/r20a/helpers.fixtures';
import { ICONS, PICONS } from '../src/renderer/ui/icons';
import { escapeAttr, escapeHtml } from '../src/renderer/ui/utils';
import { THEMES, inlineColors, installThemeRuntime } from '../src/renderer/theme/inline-paint.harness';
import { starIconSvg } from '../src/renderer/views/sidebar/sessions/model';
import { createProjectHelpers, sessionRowViewsOf } from '../src/renderer/views/projects/helpers';
import type { HelpersEnv } from '../src/renderer/views/projects/env';
import { createHoverPreview } from '../src/renderer/views/projects/hover-preview';
import { setSessionRowViews } from '../src/renderer/views/projects/list-env';
import { createSessionLaunches } from '../src/renderer/views/projects/session-launches';
import type { PProject } from '../src/renderer/views/projects/types';
import { createProjectsUi } from '../src/renderer/views/projects/ui-state';
import { gitRepoColors, gitRepoSelectionOf, gitRepoTabLabel } from '../src/renderer/views/worktrees/repo-tabs';
import { must, byName, instance } from './must';
import { partly, unchecked } from './stand-in';
import type { SessionRowData } from '../src/renderer/views/sidebar/sessions/model';
import { KnowledgeTrace } from '../src/renderer/views/knowledge/trace';
import type { TraceView } from '../src/renderer/views/knowledge/explore-state';
import { knState, knViewData } from '../src/renderer/views/knowledge/state';
import type { KnProject } from '../src/renderer/views/knowledge/state';

const require = createRequire(import.meta.url);
const golden = require('./golden/index.js') as {
  expectGolden(name: string, value: unknown, opts: { dir: string }): void;
};
const GOLDENS = path.join(import.meta.dirname, 'golden/r23b/__goldens__');
const TIMEOUT = 120_000;
const g = byName(globalThis);

export type Json = Record<string, unknown>;

// ---- the scenario harness ----

interface Scenario {
  /** Draws the scenario into `container` (already on document.body). */
  mount(container: HTMLElement): Promise<void>;
  /** An imperative writer, run once right after each mount (it writes colours as the app's own code does). */
  after?(container: HTMLElement): void;
  /** Only the elements whose description starts so (tag.classes) are compared. */
  only?: string;
}

const roots = new Map<HTMLElement, Root[]>();
/** Draw the views in the app's own colours (RawColors), for the paint() pass below. */
let rawColors = false;

/** `run` inside an asynchronous act: React's updates and effects are done when it resolves. */
const acted = (run: () => void): Promise<void> =>
  act(() => {
    run();
    return Promise.resolve();
  });

/** Renders `element` into `container` inside act. */
export async function render(container: HTMLElement, element: React.ReactElement): Promise<void> {
  const root = createRoot(container);
  roots.set(container, [...(roots.get(container) ?? []), root]);
  await acted(() => {
    root.render(rawColors ? <RawColors>{element}</RawColors> : element);
  });
}

async function dispose(container: HTMLElement): Promise<void> {
  for (const root of roots.get(container) ?? [])
    await acted(() => {
      root.unmount();
    });
  roots.delete(container);
  container.remove();
}

/** Lets React updates and MutationObserver callbacks run. */
async function flush(): Promise<void> {
  await acted(() => {});
  await new Promise<void>((resolve) => {
    setTimeout(resolve, 0);
  });
  await acted(() => {});
}

async function mountScenario(scenario: Scenario): Promise<HTMLElement> {
  const container = document.createElement('div');
  document.body.appendChild(container);
  await scenario.mount(container);
  if (scenario.after)
    await acted(() => {
      must(scenario.after)(container);
    });
  await flush();
  return container;
}

const CARRIES_A_COLOUR = /color|background|fill=|stroke=|--repo-color|--kn-risk|--label/;

async function runScenario(name: string, scenario: Scenario): Promise<void> {
  const win = installThemeRuntime();
  await acted(() => {
    must(win.AppTheme).apply(null);
  });
  const out: Record<string, string[]> = {};
  const colors = (container: HTMLElement): string[] => inlineColors(container).filter((line) => !scenario.only || line.startsWith(scenario.only));

  // A theme change repaints what is on the page.
  const container = await mountScenario(scenario);
  for (const id of THEMES) {
    await acted(() => {
      must(win.AppTheme).apply(id || null);
    });
    await flush();
    out[id || 'default'] = colors(container);
  }

  // A view first drawn under a theme.
  for (const id of THEMES) {
    await acted(() => {
      must(win.AppTheme).apply(id || null);
    });
    await flush();
    const fresh = await mountScenario(scenario);
    expect(colors(fresh), `${name}: a fresh mount under ${id || 'default'}`).toEqual(out[id || 'default']);
    await dispose(fresh);
  }

  await dispose(container);
  await acted(() => {
    must(win.AppTheme).apply(null);
  });

  // Each scenario really gives coloured INLINE elements, and a theme changes them.
  expect(must(out.default).length, `${name}: no INLINE element`).toBeGreaterThan(0);
  // (Some INLINE elements carry no colour of their own, such as a launch chip's .pane-tag; they are in the golden as they are.)
  expect(must(out.default).filter((line) => CARRIES_A_COLOUR.test(line)).length, `${name}: no INLINE element with a colour`).toBeGreaterThan(0);
  expect(THEMES).toContain('light-modern');
  expect(out['light-modern'], `${name}: a light theme paints nothing different from default`).not.toEqual(out.default);

  golden.expectGolden(`inline-paint-${name}`, out, { dir: GOLDENS });
}

const SCENARIOS: [string, Scenario][] = [];
export const scenario = (name: string, s: Scenario): void => {
  SCENARIOS.push([name, s]);
  test(name, { timeout: TIMEOUT }, () => runScenario(name, s));
};

// ---- the page the views read ----

/** The helpers of the Projects view over the demo world of testing/golden/r20a, the way the app builds them. */
function projectsKit() {
  const world = createHelpersWorld(document);
  world.projectsUi = createProjectsUi();
  world.PICONS = PICONS;
  world.sessionStarColor = (s: Json) => starTintColor(typeof s.starTint === 'number' ? s.starTint : undefined, String(s.sessionId));
  world.starIconSvg = starIconSvg;
  const env = unchecked<HelpersEnv>(world);
  const launches = createSessionLaunches(env);
  const hover = createHoverPreview(env);
  const helpers = createProjectHelpers(env, launches, hover);
  const project = (id: string): PProject => must(unchecked<{ projects: PProject[] }>(world.cachedProjectTreeAll).projects.find((p) => p.id === id));
  return { world, helpers, views: sessionRowViewsOf(helpers), project };
}

type Kit = ReturnType<typeof projectsKit>;
/** The Projects view's helpers, made before the first scenario. */
export let kit: Kit;

/** The page the views read, set up before the scenarios and taken down after them. */
export function installPage(): void {
  beforeAll(setUpPage);
  afterAll(tearDownPage);
}

function setUpPage(): void {
  Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true });
  installThemeRuntime();
  g.ICONS = ICONS;
  g.escapeAttr = escapeAttr;
  g.escapeHtml = escapeHtml;
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(NOW);
  kit = projectsKit();
  const { world, helpers } = kit;
  // What the project page and the git tabs read from the page by name.
  Object.assign(g, {
    sessionState: helpers.sessionState,
    sessionEventTime: world.sessionEventTime,
    archivedSessionsOf: helpers.archivedSessionsOf,
    stateDot: helpers.stateDot,
    groupState: helpers.groupState,
    trackColors: helpers.trackColors,
    visibleSessionCount: 4,
    projectsUi: world.projectsUi,
    sessionMap: world.sessionMap,
    activePtyIds: world.activePtyIds,
    activeSessionId: null,
    gitRepoColors,
    gitRepoSelectionOf,
    gitRepoTabLabel,
    pathBasename: (p: string) => p.split('/').filter(Boolean).pop() ?? p,
  });
  setSessionRowViews(kit.views);
  const never = () => new Promise(() => {});
  const listen = () => () => {};
  Reflect.set(window, 'api', {
    platform: 'darwin',
    getHarnesses: never,
    getWorktreeChanges: () => Promise.resolve({}),
    // The marks of two sessions on one file, on a session's row.
    getFileConflicts: never,
    onActivityChanged: listen,
    onProcessExited: listen,
    onCliBusyState: listen,
    // The agent a track's settings may name.
    getAgentProfiles: never,
    onAgentProfilesChanged: listen,
  });
}

function tearDownPage(): void {
  vi.useRealTimers();
  for (const name of ['ICONS', 'escapeAttr', 'escapeHtml', 'sessionState', 'sessionEventTime', 'archivedSessionsOf', 'stateDot', 'groupState', 'trackColors', 'visibleSessionCount', 'projectsUi', 'sessionMap', 'activePtyIds', 'activeSessionId', 'gitRepoColors', 'gitRepoSelectionOf', 'gitRepoTabLabel', 'pathBasename']) {
    Reflect.deleteProperty(g, name);
  }
}

// ---- the observer's pass (AppTheme.paint) over the views drawn in the app's own colours ----

export function paintPass(): void {
  for (const [name, s] of SCENARIOS) {
    // The imperative writers paint outside a render: there is no own-colours drawing of them.
    if (s.after) continue;
    test(`paintElement over ${name} drawn in the app's colours gives what it draws itself, under every theme`, { timeout: TIMEOUT }, async () => {
      const win = installThemeRuntime();
      const want = JSON.parse(fs.readFileSync(path.join(GOLDENS, `inline-paint-${name}.json`), 'utf8')) as Record<string, string[]>;
      const colors = (container: HTMLElement): string[] => inlineColors(container).filter((line) => !s.only || line.startsWith(s.only));
      for (const id of THEMES) {
        await acted(() => {
          must(win.AppTheme).apply(id || null);
        });
        rawColors = true;
        let container: HTMLElement;
        try {
          container = await mountScenario(s);
        } finally {
          rawColors = false;
        }
        act(() => {
          must(win.AppTheme).paint(container);
        });
        expect(colors(container), `${name} under ${id || 'default'}`).toEqual(want[id || 'default']);
        await dispose(container);
      }
      await acted(() => {
        must(win.AppTheme).apply(null);
      });
    });
  }
}

// ---- what two of the scenarios are made of ----

/** A row of the Sessions tab, starred when it has a tint. */
export function sessionRowData(id: string, tint: number | null): SessionRowData {
  const starred = tint !== null;
  return {
    kind: 'session',
    id: `si-${id}`,
    sessionId: id,
    session: partly<SessionRowData['session']>({}),
    className: 'session-item',
    active: false,
    folderLabel: '',
    title: `Session ${id}`,
    starred,
    pinTitle: starred ? 'Unpin session' : 'Pin session',
    pinColor: starred ? starTintColor(tint, id) : '',
    starHtml: starIconSvg(starred),
    markTitle: 'Claude session',
    markIconHtml: '',
    dotRunning: false,
    leaveOut: false,
    timeTitle: id,
    timeText: '5m ago',
    scheduleChipHtml: null,
    launchChipHtml: null,
    archiveButton: true,
    archiveTitle: 'Archive',
    forkButton: false,
    unreadTitle: 'Mark as unread',
    unreadIconHtml: '',
    dismissible: false,
    stopTitle: 'Stop session',
    middleClass: 'session-middle session-middle--bare',
    owner: null,
    folder: null,
    ram: { props: {}, text: '' },
  };
}

const knProject = (id: string): KnProject => ({ id, root: '/work/demo', folders: [{ path: '/work/demo', mode: 'in-place' }] });
const KN_FOLDER = '/work/demo';

/** Draws the Node Knowledge trace with `data` into `container`, for the project `id`. */
export async function renderTrace(container: HTMLElement, id: string, data: Partial<TraceView>): Promise<void> {
  const project = knProject(id);
  const state = knState(project);
  state.view = 'trace';
  Object.assign(knViewData(state, 'trace', KN_FOLDER), { init: true, name: 'charge', mode: 'calls', direction: 'both', depth: 3, tests: false, show: 'graph', tree: null, list: null, loading: false, error: null, ambiguity: null, selected: null }, data);
  const hostRef = { current: instance(container, HTMLDivElement) };
  await render(container, <KnowledgeTrace project={project} folder={KN_FOLDER} body={document.body} state={state} hostRef={hostRef} redraw={() => {}} redrawTab={() => {}} />);
}
