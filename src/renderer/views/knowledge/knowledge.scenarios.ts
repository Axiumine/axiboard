// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page of the Node Knowledge tab's coverage tests (knowledge/*.coverage*.test.tsx): the project, a status, the
// project page's calls (page-deps.ts) answered by the test, and window.api answering by name.
import { render } from '@testing-library/react';
import * as KnowledgeModel from '../../../../shared/src/knowledge-model';
import { act, createElement, createRef, useLayoutEffect, useState } from 'react';
import type { ComponentType } from 'react';
import { afterEach, beforeEach, vi } from 'vitest';
import { unmountIsland } from '../../app/mount';
import { clearKnowledgeViews } from './registry';
import type { KnowledgeViewProps } from './registry';
import { pageDeps } from './page-deps';
import { knState, knowledgeTabs } from './state';
import type { KnProject, KnStatus } from './state';

/** The element of a list at `index`, or a failing test that names the place (a read that is safe under noUncheckedIndexedAccess). */
export function at<T>(list: ArrayLike<T>, index: number): T {
  const found = Array.from(list).at(index);
  if (found === undefined) throw new Error(`Nothing at ${index} of ${list.length}`);
  return found;
}

export const project = (folders: string[] = ['/work/api', '/work/web']): KnProject => ({ id: 'p1', root: '/work/proj', folders: folders.map((path) => ({ path, mode: 'in-place' })) });

export const BIN = { found: { path: '/opt/cbm', version: '0.12.1', source: 'agents', ok: true }, minimum: '0.12.1', pinned: '0.12.1', canDownload: true, installDir: '/h/.local/bin' };
export const ready = (path: string, name: string, nodes = 10) => ({ path, name, indexed: true, index: { status: 'ready', nodes, edges: nodes * 2, indexed_at: '2026-01-02T03:04:05Z' }, job: null });
export const status = (): KnStatus => ({ binary: BIN, client: { running: true }, settings: { enabled: true, mode: 'full' }, agents: {}, folders: [ready('/work/api', 'api'), { path: '/work/web', indexed: false }] });

export interface KnowledgeHarness {
  /** Every window.api call made: [name, args]. */
  calls: [string, unknown[]][];
  /** What window.api answers, by name; a name without an answer gives {}. */
  answers: Record<string, (...args: unknown[]) => unknown>;
  /** The project the page has selected, and the tab it shows. */
  page: { selected: KnProject | null; tab: string };
  /** The element the project page is drawn in. */
  viewer: HTMLElement;
}

/** Settles the promises of a draw (a macrotask under act). */
export const settle = (): Promise<void> =>
  act(async () => {
    await new Promise((r) => setTimeout(r, 0));
  });

/** A body (#ws-body.kn-body) in the project page's viewer, as the project page makes one. */
export function newBody(harness: KnowledgeHarness): HTMLElement {
  const body = document.createElement('div');
  body.id = 'ws-body';
  body.className = 'ws-body';
  harness.viewer.replaceChildren(body);
  return body;
}

/**
 * Registers the beforeEach and afterEach of a test file: a clean tab state, the project page's calls answered by
 * `page`, window.api answering by name (and recording its calls), and the page cleared after each test.
 */
export function knowledgeHarness(): KnowledgeHarness {
  const harness: KnowledgeHarness = { calls: [], answers: {}, page: { selected: null, tab: 'knowledge' }, viewer: document.createElement('div') };
  beforeEach(() => {
    harness.calls = [];
    harness.answers = { getKnowledgeStatus: () => structuredClone(status()) };
    harness.page = { selected: project(), tab: 'knowledge' };
    knowledgeTabs.clear();
    clearKnowledgeViews();
    harness.viewer = document.createElement('div');
    harness.viewer.id = 'project-viewer';
    document.body.appendChild(harness.viewer);
    vi.spyOn(pageDeps, 'projectViewer').mockImplementation(() => harness.viewer);
    vi.spyOn(pageDeps, 'selectedProject').mockImplementation(() => harness.page.selected);
    vi.spyOn(pageDeps, 'projectTab').mockImplementation(() => harness.page.tab);
    vi.spyOn(pageDeps, 'showProjectTab').mockImplementation((p, tab) => {
      harness.page.tab = tab;
      harness.calls.push(['showProjectTab', [p.id, tab]]);
    });
    vi.spyOn(pageDeps, 'findTreeProject').mockImplementation((id) => (harness.page.selected && harness.page.selected.id === id ? harness.page.selected : null));
    const api = new Proxy(
      { platform: 'linux' },
      {
        get: (target, name: string) => {
          if (name in target) return (target as Record<string, unknown>)[name];
          return (...args: unknown[]) => {
            harness.calls.push([name, args]);
            const answer = harness.answers[name] as ((...a: unknown[]) => unknown) | undefined;
            return Promise.resolve(answer ? answer(...args) : {});
          };
        },
      },
    );
    Object.assign(window, { api });
  });
  afterEach(() => {
    for (const el of Array.from(document.body.children)) {
      try {
        unmountIsland(el, { sync: true });
      } catch {
        /* none */
      }
    }
    document.body.innerHTML = '';
    vi.useRealTimers();
    vi.restoreAllMocks();
  });
  return harness;
}

/**
 * A view of the registry drawn alone in its host (#kn-view), with the props the tab gives it: the project, the folder,
 * the tab's state of the project, and a `redraw` that draws the view again (and is a spy). `redrawTab` is a spy.
 */
export function renderKnowledgeView(View: ComponentType<KnowledgeViewProps>, options: { folder?: string; project?: KnProject; body?: HTMLElement } = {}) {
  const proj = options.project ?? project();
  const hostRef = createRef<HTMLDivElement>();
  let bump: () => void = () => undefined;
  const redraw = vi.fn(() => {
    bump();
  });
  const props: KnowledgeViewProps = {
    project: proj,
    folder: options.folder ?? '/work/api',
    body: options.body ?? document.createElement('div'),
    state: knState(proj),
    hostRef,
    redraw,
    redrawTab: vi.fn(),
  };
  function Host() {
    const [, setTick] = useState(0);
    useLayoutEffect(() => {
      bump = () => {
        setTick((t) => t + 1);
      };
    });
    return createElement(View, props);
  }
  const result = render(createElement('div', { ref: hostRef, id: 'kn-view' }, createElement(Host)));
  return { ...result, props };
}

export { KnowledgeModel };
