// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Driving a view on the test renderer: one view by id, its dialogs answered, a moment waited.
import assert from 'node:assert/strict';
import type { ViewDefinition } from '../../src/ui/contract';
import type { Rendered } from '../support/render-view';

export function viewOf(views: readonly ViewDefinition[], id: string): ViewDefinition {
  const found = views.find((view) => view.id === id);
  assert.ok(found, `No view ${id}`);
  return found;
}

/** Answers the dialog on screen: true or false to a question, a text or an id to the others, null to leave it. */
export async function answer(screen: Rendered, value: string | boolean | null): Promise<void> {
  await screen.run(() => {
    const [asked] = screen.hosts.dialogs.asked.get();
    assert.ok(asked, 'No dialog is open');
    if (asked.kind === 'confirm') asked.answer(value === true);
    else asked.answer(typeof value === 'string' ? value : null);
  });
}

export const titleOfDialog = (screen: Rendered): string | undefined => screen.hosts.dialogs.asked.get()[0]?.title;

export const notice = (screen: Rendered): string | undefined => screen.hosts.dialogs.notice.get()?.text;

/** For what waits on a timer, such as a search that follows the typing. */
export const pause = (screen: Rendered, ms = 500): Promise<void> => screen.run(() => new Promise((done) => setTimeout(done, ms)));
