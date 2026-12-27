// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A signal asked for from elsewhere (wanted-signal.ts): the Activity tab opens with its search on the actions the signal was
// counted from, over the last 30 days, and takes the search into sight once.
// Run: npx vitest run src/renderer/views/activity/wanted-signal.test.tsx
import { render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { byId } from '../../../../testing/must';
import { ALL_ON, changeListeners, installApi, makeAction, makeOverview, makePage, makeProject, makeSignal } from './activity.scenarios';
import { keepTabState, resetTabState } from '../factory/tab-state';
import { ActivityTab } from './ActivityTab';
import { wantSignal } from './wanted-signal';

const project = makeProject();
const signal = makeSignal();
const searchActivity = vi.fn();
const scrolled = vi.fn<(element: Element) => void>();
let restore: () => void = () => undefined;

beforeEach(() => {
  vi.clearAllMocks();
  resetTabState();
  searchActivity.mockResolvedValue(makePage([makeAction({ id: 7, target: 'git push' })]));
  restore = installApi({
    getActivity: vi.fn().mockResolvedValue(makeOverview()),
    getActivitySettings: vi.fn().mockResolvedValue(ALL_ON),
    searchActivity,
    onActivityChanged: changeListeners().api,
  });
  // After installApi, which puts one of its own.
  Element.prototype.scrollIntoView = function scrollIntoView() {
    scrolled(this);
  };
});
afterEach(() => {
  restore();
  resetTabState();
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

const open = async (): Promise<void> => {
  render(<ActivityTab project={project} body={document.body.appendChild(document.createElement('div'))} onLeave={vi.fn()} />);
  await screen.findByText('git push');
};

test('the tab opens on its actions of the last 30 days, with the search in sight', async () => {
  keepTabState(project.id, 'period', 'week');
  wantSignal(project.id, signal);
  await open();
  expect(screen.getByText(/^Signal: /)).toBeInTheDocument();
  expect(screen.getByRole('button', { name: 'Last 30 days' })).toHaveAttribute('aria-pressed', 'true');
  expect(searchActivity.mock.lastCall?.[1]).toMatchObject({ signal: { kind: signal.kind, subject: signal.subject } });
  await waitFor(() => {
    expect(scrolled).toHaveBeenLastCalledWith(byId('ac-search'));
  });
});

test('once: opened again, and for another project, the tab stays where it is', async () => {
  wantSignal(project.id, signal);
  wantSignal('another', signal);
  await open();
  document.body.replaceChildren();
  scrolled.mockClear();
  await open();
  expect(scrolled).not.toHaveBeenCalled();
});
