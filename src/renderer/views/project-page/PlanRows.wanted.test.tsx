// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The row of the phase that another place asked for (wanted-phase.ts), in the Plan tab: unfolded, and brought into sight once.
// Run: npx vitest run src/renderer/views/project-page/PlanRows.wanted.test.tsx
import { act } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { unmountIsland } from '../../app/mount';
import { must } from '../../../../testing/must';
import { partly, unchecked } from '../../../../testing/stand-in';
import { planState } from './plan-model';
import { renderPhasesBody } from './plan-tab';
import type { ShellProject } from './shell-state';
import { wantPhase } from './wanted-phase';
import { wireProjectPage } from '../../app/wire/project-page';

wireProjectPage();

const project = partly<ShellProject>({ id: 'wanted-row', name: 'Alpha', root: '/demo/alpha' });
const phase = (id: string) => ({ id, line: 1, title: `Phase ${id}`, headingDone: null, done: false, ticked: 0, archivedAt: null, items: [{ id: `${id}-item`, line: 2, text: `Item of ${id}`, done: false }] });
const PLAN = { ok: true, store: 'db', links: [], todos: [], plan: { phases: [phase('one'), phase('two')], done: 0, total: 2, next: phase('one') } };
let body: HTMLElement;
/** The titles brought into sight. */
const inSight: (string | null | undefined)[] = [];

beforeEach(() => {
  inSight.length = 0;
  Element.prototype.scrollIntoView = function scrollIntoView(this: Element) {
    inSight.push(this.querySelector('.ws-phase-title')?.textContent);
  };
  window.api = unchecked<typeof window.api>({ getProjectPlan: () => Promise.resolve(PLAN) });
  body = document.body.appendChild(document.createElement('div'));
  Object.assign(planState(project), { data: PLAN });
});
afterEach(() => {
  act(() => {
    unmountIsland(body, { sync: true });
  });
  body.remove();
  vi.restoreAllMocks();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
  Reflect.deleteProperty(window, 'api');
});

test('asked for while the tab is on screen or before it: the next draw shows it, and the one after leaves the page where it is', async () => {
  const draw = (): void => {
    act(() => {
      renderPhasesBody(project, body, planState(project));
    });
  };
  draw();
  expect(inSight).toEqual([]);
  must(await wantPhase(project, 'two'))();
  draw();
  expect(inSight).toEqual(['Phase two']);
  expect(body.textContent).toContain('Item of two');
  draw();
  expect(inSight).toEqual(['Phase two']);
});
