// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Resume with config on a session that has a launch (it ended before it wrote a transcript): the form opens with what
// the launch chose, so that what the user does not change goes on as launched. The form and the dialog are the real ones.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';

/** What each session was started with (open-session.ts's launchOf says it, asking main: its row's launch, main's, or the storage of the launches). */
const launches = vi.hoisted(() => new Map<string, unknown>());

vi.mock('../../app/shell/open-session', () => ({ launchNewSession: vi.fn(), openSession: vi.fn(), launchOf: (session: { sessionId: string }) => Promise.resolve(launches.get(session.sessionId)) }));
vi.mock('../../app/shell/projects', () => ({ loadProjects: vi.fn() }));

import { showResumeSessionDialog } from './dialogs';
import type { LaunchSession } from './session-launch';
import { must } from '../../../../testing/must';

const api = { getEffectiveSettings: vi.fn() };
const session: LaunchSession = { sessionId: 's1', projectPath: '/work/p', runtime: 'claude', summary: 'New session' };

const resumeSpy = () => vi.fn<(session: LaunchSession, options: Record<string, unknown>) => void>();

/** The control of the form with this label. */
function control(label: string): HTMLInputElement | HTMLSelectElement {
  return must(document.querySelector<HTMLInputElement | HTMLSelectElement>(`[aria-label="${label}"]`));
}

/** Opens the dialog and presses Resume: the options it hands to `resumeWith`. */
async function resumed(): Promise<Record<string, unknown>> {
  const resumeWith = resumeSpy();
  await showResumeSessionDialog(session, resumeWith);
  (must(document.querySelector<HTMLButtonElement>('.new-session-start-btn'))).click();
  expect(resumeWith).toHaveBeenCalledOnce();
  return must(resumeWith.mock.calls[0])[1];
}

beforeEach(() => {
  // The folder's defaults: a form that opens with them for what the launch chose is the bug.
  api.getEffectiveSettings.mockReset().mockResolvedValue({ model: '', effort: '', permissionMode: null });
  Reflect.set(window, 'api', api);
});

afterEach(() => {
  document.body.innerHTML = '';
  launches.clear();
  Reflect.deleteProperty(window, 'api');
});

test('opens with the model, the effort and the permission the launch chose, and resumes with them', async () => {
  launches.set('s1', { options: { model: 'sonnet', effort: 'high', permissionMode: 'plan', projectId: 'proj1', runtime: 'claude' }, started: true });
  const resumeWith = resumeSpy();
  await showResumeSessionDialog(session, resumeWith);
  expect(control('Model').value).toBe('sonnet');
  expect(control('Effort').value).toBe('high');
  (must(document.querySelector<HTMLButtonElement>('.new-session-start-btn'))).click();
  const picked = must(resumeWith.mock.calls[0])[1];
  expect(picked).toMatchObject({ model: 'sonnet', effort: 'high', permissionMode: 'plan' });
});

test('hands over what the user changed over what the launch chose', async () => {
  launches.set('s1', { options: { model: 'sonnet', effort: 'high' }, started: true });
  const resumeWith = resumeSpy();
  await showResumeSessionDialog(session, resumeWith);
  const model = control('Model');
  model.value = 'opus';
  model.dispatchEvent(new Event('input', { bubbles: true }));
  (must(document.querySelector<HTMLButtonElement>('.new-session-start-btn'))).click();
  expect(must(resumeWith.mock.calls[0])[1]).toMatchObject({ model: 'opus', effort: 'high' });
});

test('opens with the defaults of the folder for a session with no launch, and for the settings its launch left out', async () => {
  api.getEffectiveSettings.mockResolvedValue({ model: 'haiku', effort: 'low', permissionMode: null });
  expect(await resumed()).toMatchObject({ model: 'haiku', effort: 'low' });
  launches.set('s1', { options: { model: 'sonnet' }, started: true });
  document.body.innerHTML = '';
  expect(await resumed()).toMatchObject({ model: 'sonnet', effort: 'low' });
});
