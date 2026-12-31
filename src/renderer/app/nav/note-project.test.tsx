// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which project's note shows (note-project.ts): the note panel is told the project in front at every change of place.
// Run: npx vitest run src/renderer/app/nav/note-project.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { callArg, callsOf } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const h = vi.hoisted(() => ({
  currentPlace: vi.fn(),
  show: vi.fn(),
  navigator: vi.fn(),
  select: vi.fn(),
  projectForSession: vi.fn(),
}));
vi.mock('./current-place', () => ({ currentPlace: h.currentPlace }));
vi.mock('../../views/files/note-panel', () => ({ showNotesOf: h.show, setNoteNavigator: h.navigator }));
vi.mock('../../views/projects/helpers-island', () => ({ projectHelpers: () => ({ projectForSession: h.projectForSession }) }));
vi.mock('../../views/projects/drawers-render', () => ({ selectProject: h.select }));

vi.setConfig({ testTimeout: 30_000 });

const at = (place: unknown): void => {
  h.currentPlace.mockReturnValue(place);
};
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

async function load() {
  vi.resetModules();
  return {
    ...(await import('./note-project')),
    state: await import('../shell/state'),
    ui: await import('../../views/projects/ui-state'),
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  at(null);
  document.body.innerHTML = '<div id="settings-viewer"></div><div id="process-viewer"></div><div id="terminal-area"></div><div id="agent-viewer"></div>';
});
afterEach(() => {
  document.body.replaceChildren();
});

test('the note panel is told the project of the place in front, once per change', async () => {
  const { installNoteProject, state, ui } = await load();
  at({ kind: 'project', project: { id: 'p1' }, tab: 'overview' });
  installNoteProject();
  expect(h.show).toHaveBeenLastCalledWith('p1');
  h.show.mockClear();
  at({ kind: 'session', session: { sessionId: 's' } });
  h.projectForSession.mockReturnValue({ project: { id: 'p2' } });
  state.app.activeTab = 'projects';
  state.app.activeSessionId = 's';
  await settle();
  expect(callsOf(h.show)).toEqual([['p2']]);
  h.projectForSession.mockReturnValue(null);
  ui.createProjectsUi().selectedProjectId = 'p3';
  await settle();
  expect(h.show).toHaveBeenLastCalledWith(null);
  at({ kind: 'projects' });
  h.show.mockClear();
  state.el('settingsViewer').style.display = 'flex';
  await settle();
  expect(callsOf(h.show)).toEqual([[null]]);
});

test('a note of another project takes the window there', async () => {
  const { installNoteProject } = await load();
  installNoteProject();
  const go = unchecked<(id: string) => void>(callArg(h.navigator, 0, 0));
  h.show.mockClear();
  h.select.mockImplementation((id: string) => {
    at({ kind: 'project', project: { id }, tab: 'overview' });
  });
  go('p9');
  expect(h.select).toHaveBeenCalledWith('p9');
  expect(h.show).toHaveBeenLastCalledWith('p9');
});

test('a page still loading is followed once it is there', async () => {
  const { installNoteProject } = await load();
  const loading = vi.spyOn(document, 'readyState', 'get').mockReturnValue('loading');
  installNoteProject();
  expect(h.navigator).not.toHaveBeenCalled();
  loading.mockRestore();
  document.dispatchEvent(new Event('DOMContentLoaded'));
  expect(h.navigator).toHaveBeenCalledTimes(1);
});
