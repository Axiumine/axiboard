// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// edit-save.ts — saving an Overview that was composed, unless it was changed somewhere else in the meantime.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { OverviewLayoutDto, ResetOverviewLayoutAnswer, SavedLayout, SaveOverviewLayoutAnswer } from '../remote/dto-overview';
import { holds, savedAt, type Edit } from './edit';
import type { OverviewLayout } from './types';

/** How an app asks its computer. A question that fails is answered with its error: these never reject. */
interface LayoutPort {
  read: (projectId: string) => Promise<OverviewLayoutDto | { error: string }>;
  /** With null, the common layout. */
  save: (projectId: string | null, layout: OverviewLayout, revision: number) => Promise<SaveOverviewLayoutAnswer>;
  reset: (projectId: string) => Promise<ResetOverviewLayoutAnswer>;
}

/** `shown` is what the project shows from now on; `found` is what is saved now in the place of what the edit started from. */
type SaveResult = Written | { state: 'changed'; found: OverviewLayoutDto };
type Written = { state: 'saved'; shown: OverviewLayoutDto } | { state: 'failed'; message: string };

const failed = (message: string): Written => ({ state: 'failed', message });

/** What the project shows once `revision` is saved. */
function shownAfter({ base, scope, items }: Edit, revision: number): OverviewLayoutDto {
  const saved = { layout: { version: 1 as const, items: [...items] }, revision };
  if (scope === 'project') return { ...saved, own: true, common: base.common };
  return { layout: saved.layout, revision: 0, own: false, common: saved };
}

/** The project's own layout goes, as the one of all the projects is now what was composed in it. */
async function dropOwn(port: LayoutPort, projectId: string, shown: OverviewLayoutDto): Promise<Written> {
  const answer = await port.reset(projectId);
  if ('ok' in answer) return { state: 'saved', shown };
  return failed(`It was saved for all projects, but this one still has its own Overview: ${answer.error}`);
}

/** The project's own layout, which is about to go, was changed meanwhile: that is said before anything is written. */
async function whyOwnStays(port: LayoutPort, projectId: string, { revision }: OverviewLayoutDto): Promise<SaveResult | null> {
  const now = await port.read(projectId);
  if ('error' in now) return failed(now.error);
  return now.own && now.revision !== revision ? { state: 'changed', found: now } : null;
}

/** Writes the layout: the revision it has from now on, or why it was not written. */
async function write(port: LayoutPort, projectId: string, { base, scope, items }: Edit): Promise<Pick<SavedLayout, 'revision'> | SaveResult> {
  const answer = await port.save(scope === 'all' ? null : projectId, { version: 1, items: [...items] }, savedAt(base, scope)?.revision ?? 0);
  if ('error' in answer) return failed(answer.error);
  if (!('stale' in answer)) return answer;
  // Read again: the answer has the layout alone, and the project's own may have been removed.
  const found = await port.read(projectId);
  if ('error' in found) return failed(found.error);
  // When it is already what was composed, this save arrived before and its answer did not.
  const there = savedAt(found, scope);
  return there && holds(found, scope, items) ? there : { state: 'changed', found };
}

/**
 * Saves the edit where its scope says. For all the projects from one that has its own Overview, that one goes: the project
 * would go on showing it, and not what was composed.
 */
async function saveEdit(port: LayoutPort, projectId: string, edit: Edit): Promise<SaveResult> {
  const dropsOwn = edit.scope === 'all' && edit.base.own;
  const stopped = dropsOwn ? await whyOwnStays(port, projectId, edit.base) : null;
  if (stopped) return stopped;
  const written = await write(port, projectId, edit);
  if ('state' in written) return written;
  const shown = shownAfter(edit, written.revision);
  return dropsOwn ? dropOwn(port, projectId, shown) : { state: 'saved', shown };
}

/** The project goes back to the common Overview: its own is removed. */
async function followCommon(port: LayoutPort, projectId: string, { common }: OverviewLayoutDto): Promise<Written> {
  const answer = await port.reset(projectId);
  return 'ok' in answer ? { state: 'saved', shown: { layout: common.layout, revision: 0, own: false, common } } : failed(answer.error);
}

export type { LayoutPort, SaveResult };
export { saveEdit, followCommon };
