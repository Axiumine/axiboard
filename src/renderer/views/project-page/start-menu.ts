// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu behind a Start button of the Plan and Todos tabs: one row per CLI that launches
// with the item as its first prompt, filed under the item (and a chosen track).
import { ICONS, PICONS } from '../../ui/icons';
import { cliIconClass, harnessIcon, harnessLabel, menuClis } from '../../ui/utils';
import { call } from './shell-page';
import { more } from './tabs-page';
import type { PTrack } from './tabs-page';
import { own } from './tabs-calls';
import type { ShellProject } from './shell-state';
import { actOnFactory } from '../factory/marks';

export interface PlanItemRef {
  file: string;
  itemText: string;
}

/** One row per CLI that launches with a first prompt, filed under the item. */
export function startItemRows(project: ShellProject, track: PTrack | null, prompt: string, planItem: PlanItemRef): Array<{ label: string; icon: string; onClick: () => Promise<void> }> {
  const target = more.launchTargetFor(project, track);
  const launch = async (runtime: string): Promise<void> => {
    const options = await more.resolveDefaultSessionOptions(target);
    options.runtime = runtime;
    options.initialPrompt = prompt;
    options.planItem = planItem;
    more.launchNewSession(target, options);
  };
  return menuClis().map((cli) => ({ label: harnessLabel(cli), icon: harnessIcon(cli, 14, cliIconClass(cli)), onClick: () => launch(cli) }));
}

/** The kinds of item the factory takes: its plan, its todos and its GitHub issues. */
const FACTORY_KINDS: ReadonlySet<string> = new Set(['plan', 'todos', 'issues']);

/**
 * "Build with the factory": the row of the item the menu opened from. The key is the one of the factory
 * mark beside the Start button, which a row draws only while the project's factory is on and no job
 * works on the item, or the one the Start button itself carries (an issue of the Issues view has no mark:
 * it says only that the factory could build it). Only the plan, the todos and the issues of GitHub have one: the factory reads
 * no issue or merge request of GitLab, so the menus of GitLab's views never offer it.
 */
function factoryRows(project: ShellProject, kind: string, anchor: Element): Array<Record<string, unknown>> {
  if (!FACTORY_KINDS.has(kind)) return [];
  const key = anchor.getAttribute('data-factory-key') ?? anchor.parentElement?.querySelector('[data-factory-key]')?.getAttribute('data-factory-key');
  if (!key) return [];
  return [{ label: 'Build with the factory', icon: ICONS.sparkle(13), onClick: () => actOnFactory(project.id, { op: 'enqueue', keys: [key] }) }, { sep: true }];
}

/** What a Start button starts a session on: the kind of its list, its text and the first prompt. */
export interface StartItem {
  kind: string;
  itemText: string;
  prompt: string;
}

export function showStartItemMenu(project: ShellProject, { kind, itemText, prompt }: StartItem, anchor: Element): void {
  const planItem = { file: kind, itemText };
  const items: Array<Record<string, unknown>> = [...factoryRows(project, kind, anchor), { head: 'Start a session on this' }, ...own.startItemRows(project, null, prompt, planItem)];
  const tracks = (project.tracks || []).filter((t) => t.status !== 'done');
  if (tracks.length) {
    items.push({ sep: true }, { head: 'In a track' });
    for (const t of tracks) items.push({ label: t.name, icon: PICONS.list(13), submenu: own.startItemRows(project, t, prompt, planItem) });
  }
  call.showContextMenu(items, { anchor });
}
