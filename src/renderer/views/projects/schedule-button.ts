// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Schedules button of a project's header, as markup (helpers.ts gives it out as scheduleButtonHtml).
import { present } from '../../../common/present';
import type { HelpersEnv } from './env';
import type { PProject } from './types';

/** The button's tint: whether the project has scheduled tasks, and whether any is on. */
function tintOf(count: number, on: number): string {
  if (!count) return '';
  return on ? ' has-schedules' : ' has-schedules all-off';
}

function titleOf(count: number): string {
  if (!count) return 'New scheduled task';
  const plural = count === 1 ? '' : 's';
  return `${count} scheduled task${plural}`;
}

/** A count of the project's scheduled tasks, tinted while any is on. */
export function scheduleButton(env: Pick<HelpersEnv, 'schedulesForProject' | 'PICONS'>, project: PProject, id: string, small: boolean): string {
  const schedules = typeof env.schedulesForProject === 'function' ? env.schedulesForProject(project) : [];
  const on = schedules.filter((s) => s.enabled).length;
  const count = schedules.length;
  const size = small ? ' ws-btn--sm' : '';
  const hidden = count ? '' : 'style="display:none"';
  return `<button type="button" class="ws-btn${size} ws-schedule-btn${tintOf(count, on)}" id="${id}" title="${titleOf(count)}">${present(env.PICONS.clock, 'clock icon')(small ? 11 : 12)}<span>Schedules</span><span class="ws-badge" ${hidden}>${count || ''}</span></button>`;
}
