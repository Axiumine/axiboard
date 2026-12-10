// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The menu behind a Start button of the Plan, Todos and side cards: one row per CLI that launches
// with the item as its first prompt, filed under the item (and a chosen track).
import { PICONS } from '../../ui/icons';
import { LAUNCH_CLIS, cliIconClass, harnessIcon, harnessLabel } from '../../ui/utils';
import { call } from './shell-page';
import { more } from './tabs-page';
import type { PTrack } from './tabs-page';
import { own } from './tabs-calls';
import type { ShellProject } from './shell-state';

export interface PlanItemRef { file: string; itemText: string }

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
  return LAUNCH_CLIS.map(cli => ({ label: harnessLabel(cli), icon: harnessIcon(cli, 14, cliIconClass(cli)), onClick: () => launch(cli) }));
}

export function showStartItemMenu(project: ShellProject, kind: string, itemText: string, prompt: string, anchor: Element): void {
  const planItem = { file: kind, itemText };
  const items: Array<Record<string, unknown>> = [{ head: 'Start a session on this' }, ...own.startItemRows(project, null, prompt, planItem)];
  const tracks = (project.tracks || []).filter(t => t.status !== 'done');
  if (tracks.length) {
    items.push({ sep: true }, { head: 'In a track' });
    for (const t of tracks) items.push({ label: t.name, icon: PICONS.list(13), submenu: own.startItemRows(project, t, prompt, planItem) });
  }
  call.showContextMenu(items, { anchor });
}
