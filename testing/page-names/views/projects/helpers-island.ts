// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/projects/helpers-island.ts (legacy projects-view.js up to the sidebar's project list, and
// session-launches.js), for the tests that drive a page by them (testing/page-names/README.md): every helper under its
// old name, and the state the file declared with const/let (projectsUi, PICONS, the tab and state tables,
// openProjectPopover) as writable properties, which a bare read finds and a sloppy assignment such as
// `openProjectPopover = null` writes. The production install runs first (it made the helpers).
import { PICONS } from '../../../../src/renderer/views/../ui/icons';
import { projectHelpers, projectsUi } from '../../../../src/renderer/views/projects/helpers-island';
import { projectPopoverState } from '../../../../src/renderer/views/project-page/move-popover';
import type { OpenPopover } from '../../../../src/renderer/views/project-page/move-popover';
import { GROUP_STATE_LABEL, GROUP_STATE_ORDER, PLAN_TABS, PROJECT_DOT_STATES, PROJECT_WORKSPACE_TABS } from '../../../../src/renderer/views/projects/ui-state';

type AnyFn = (...args: never[]) => unknown;

export function installProjectHelpers(target: Record<string, unknown> = window as unknown as Record<string, unknown>): void {
  /** A value the classic scripts read by bare name: a writable property. */
  const publish = (name: string, value: unknown): void => {
    Object.defineProperty(target, name, { value, writable: true, configurable: true, enumerable: true });
  };
  publish('projectsUi', projectsUi());
  publish('PICONS', PICONS);
  publish('PROJECT_WORKSPACE_TABS', PROJECT_WORKSPACE_TABS);
  publish('PLAN_TABS', PLAN_TABS);
  publish('GROUP_STATE_ORDER', GROUP_STATE_ORDER);
  publish('GROUP_STATE_LABEL', GROUP_STATE_LABEL);
  publish('PROJECT_DOT_STATES', PROJECT_DOT_STATES);
  // The project popover of the Sessions tab's Move button (projects-view.js): set and cleared there (the state is move-popover.ts's).
  Object.defineProperty(target, 'openProjectPopover', {
    configurable: true,
    enumerable: true,
    get: () => projectPopoverState().get(),
    set: (value: OpenPopover | null) => { projectPopoverState().set(value); },
  });
  const all = projectHelpers() as unknown as Record<string, AnyFn>;
  for (const [name, fn] of Object.entries(all)) target[name] = (...args: never[]) => fn(...args);
}
