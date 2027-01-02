// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Settings form drawn on its own: which value each field starts from (the folder's, the global one, the app's default,
// the fallback), the engine and the folder, and a form that makes its own state of what is saved.
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { dropPage, resetPage } from './settings.scenarios';

const openFirstSteps = vi.hoisted(() => vi.fn());
vi.mock('../onboarding/open', () => ({ openFirstSteps }));

import { FALLBACKS, SettingsForm, valuesOf } from './SettingsForm';
import type { FormData } from './SettingsForm';
import { ImproverStore, KnowledgeStore } from './sections';
import { FieldState } from './field-state';
import { must } from '../../../../testing/must';

beforeEach(() => {
  resetPage();
});
afterEach(() => {
  cleanup();
  dropPage();
  vi.restoreAllMocks();
});

const data = (extra: Partial<FormData> = {}): FormData => ({
  isProject: false,
  current: {},
  globalSettings: {},
  appDefaults: {},
  harnesses: [],
  shellProfiles: [],
  accent: null,
  ...extra,
});

const draw = async (form: FormData, fields?: FieldState): Promise<HTMLElement> => {
  const stores = { knowledge: new KnowledgeStore(), improver: new ImproverStore() };
  const view = render(<SettingsForm data={form} repositoryUrl="https://example.com/repo" stores={stores} {...(fields ? { fields } : {})} />);
  await act(async () => {
    await Promise.resolve();
  });
  return view.container;
};
const value = (container: HTMLElement, id: string): string => must(container.querySelector<HTMLInputElement>(`#${id}`)).value;

test("a field starts from the folder's own value, else the global one, else the app's default, else the fallback", () => {
  const values = valuesOf(data({ isProject: true, current: { chrome: false }, globalSettings: { worktreeName: 'global' }, appDefaults: { addDirs: '/app', worktreeName: 'app' } }));
  expect(values.usesGlobal('chrome')).toBe(false);
  expect(values.usesGlobal('worktreeName')).toBe(true);
  expect(values.fieldValue('chrome')).toBe(false);
  expect(values.fieldValue('worktreeName')).toBe('global');
  expect(values.fieldValue('addDirs')).toBe('/app');
  expect(values.fieldValue('codexModel')).toBe(FALLBACKS.codexModel);
  expect(values.inheritedValue('worktreeName')).toBe('global');
  expect(values.inheritedValue('addDirs')).toBe('/app');
  expect(values.inheritedValue('chrome')).toBe(FALLBACKS.chrome);
  const global = valuesOf(data({ current: { visibleSessionCount: 7 }, appDefaults: { sessionMaxAgeDays: 9 } }));
  expect(global.usesGlobal('visibleSessionCount')).toBe(false);
  expect(global.fieldValue('visibleSessionCount')).toBe(7);
  expect(global.fieldValue('sessionMaxAgeDays')).toBe(9);
  expect(global.fieldValue('navBackDepth')).toBe(FALLBACKS.navBackDepth);
});

test('a field with no value anywhere is empty', async () => {
  const saved = { addDirs: FALLBACKS.addDirs, agentSessionsForbid: FALLBACKS.agentSessionsForbid };
  delete FALLBACKS.addDirs;
  delete FALLBACKS.agentSessionsForbid;
  try {
    const container = await draw(data());
    expect(value(container, 'sv-add-dirs')).toBe('');
    expect(value(container, 'sv-agent-sessions-forbid')).toBe('');
  } finally {
    Object.assign(FALLBACKS, saved);
  }
});

test('the terminal engine and the projects folder are what the settings hold, else herdr-core and none', async () => {
  const set = await draw(data({ current: { terminalEngine: 'inside', projectsRoot: '/work' } }));
  expect(value(set, 'sv-terminal-engine')).toBe('inside');
  expect(value(set, 'sv-projects-root')).toBe('/work');
  cleanup();
  const unset = await draw(data({ current: { terminalEngine: 'other', projectsRoot: 5 } }));
  expect(value(unset, 'sv-terminal-engine')).toBe('hc');
  expect(value(unset, 'sv-projects-root')).toBe('');
});

test("a form drawn without the panel's state keeps one of its own; with it, the panel's notes show", async () => {
  const alone = await draw(data({ harnesses: [{ id: 'claude', label: 'Claude Code', enabled: true }] }));
  expect(alone.querySelector('.sv-harness-toggle')).not.toBeNull();
  cleanup();
  const fields = new FieldState();
  const container = await draw(data({ harnesses: [{ id: 'claude', label: 'Claude Code', enabled: true }] }), fields);
  act(() => {
    fields.noteSaved('harness:claude');
    fields.setLocked(new Set(['claude']));
  });
  expect(container.textContent).toContain('Saved');
  expect(container.textContent).toContain('Kept on');
});

test('a switch that is not for this computer yet is off, whatever is saved, cannot be turned on, and says why', async () => {
  const toggle = (container: HTMLElement) => must(container.querySelector<HTMLInputElement>('#sv-axiboard-uses-screen'));
  const disabled = (container: HTMLElement) => container.querySelectorAll('.settings-toggle input:disabled').length;
  const saved = { current: { axiboardUsesScreen: true } };
  const here = await draw(data({ ...saved, appDefaults: { notHere: {} } }));
  expect([toggle(here).checked, toggle(here).disabled]).toEqual([true, false]);
  const others = disabled(here);
  cleanup();
  const container = await draw(data({ ...saved, appDefaults: { notHere: { axiboardUsesScreen: 'Not on this computer yet.' } } }));
  expect([toggle(container).checked, toggle(container).disabled]).toEqual([false, true]);
  expect(must(toggle(container).closest('.settings-field')).querySelector('.settings-notice')?.textContent).toBe('Not on this computer yet.');
  expect(disabled(container)).toBe(others + 1);
});

test('the permissions of a folder follow the last choice, and say so; its other fields follow the global default', async () => {
  const container = await draw(data({ isProject: true }));
  const named = (words: string) => [...container.querySelectorAll<HTMLInputElement>('.use-global-cb')].filter((box) => box.closest('label')?.textContent.trim() === words).map((box) => box.dataset.field);
  expect(named('Use my last choice')).toEqual(['permissionMode', 'codexSandbox', 'codexApproval']);
  expect(named('Use global default')).toHaveLength(container.querySelectorAll('.use-global-cb').length - 3);
});

test('a folder\'s form has the CLIs sections alone, each field with its "Use global default"', async () => {
  const container = await draw(data({ isProject: true, current: { chrome: true } }));
  expect(container.querySelector('.settings-tabs')).toBeNull();
  expect(container.querySelectorAll('.use-global-cb').length).toBeGreaterThan(5);
  expect(container.querySelector<HTMLInputElement>('.use-global-cb[data-field="chrome"]')?.checked).toBe(false);
  expect(container.querySelector('#sv-remove-btn')).not.toBeNull();
  expect(container.querySelector('#sv-agent-sessions-max-children')).toBeNull();
});

test('Set up Axiboard opens every one of the first steps again', async () => {
  await draw(data());
  fireEvent.click(screen.getByRole('button', { name: 'Open' }));
  expect(openFirstSteps).toHaveBeenCalledWith('all');
});
