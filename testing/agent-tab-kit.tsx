// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// For the tests of an agent's page and of its tabs (src/renderer/views/agent-profiles): how a test starts and ends, and
// what it does on the page.
import { act, fireEvent, within } from '@testing-library/react';
import { vi } from 'vitest';
import type { MockInstance } from 'vitest';
import { app, sessionMap } from '../src/renderer/app/shell/state';
import { fakeApi, project, type FakeApi } from './agent-page-kit';

/** A made-up window.api, the alert and the confirm (answered yes) watched, and one project. */
export function spiedPage(): { page: FakeApi; alert: MockInstance; confirm: MockInstance } {
  const page = fakeApi();
  const alert = vi.spyOn(window, 'alert').mockImplementation(() => {});
  const confirm = vi.spyOn(window, 'confirm').mockReturnValue(true);
  app.cachedProjectTree = { projects: [project('p1', 'Fernwood Shop')] };
  return { page, alert, confirm };
}

export function endTab(): void {
  sessionMap().clear();
  vi.restoreAllMocks();
}

export const flush = (): Promise<void> => act(async () => {});
export const press = async (element: Element): Promise<void> => {
  await act(() => {
    fireEvent.click(element);
    return Promise.resolve();
  });
};
export const button = (name: string | RegExp, scope: HTMLElement = document.body): HTMLElement => within(scope).getByRole('button', { name });
