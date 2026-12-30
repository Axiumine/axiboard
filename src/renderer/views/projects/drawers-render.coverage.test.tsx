// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// drawers-render.ts, the cases the golden scenarios of the drawers do not reach: a drawer drawn outside the list's tree (no model, or the
// drawer is not in it), the detached builds, the search's own toggle of the "No project" drawer, and the selection of a project in a
// page without the terminal header or the list.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { byId, callArg, callsOf, instance, must } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return {
    env: spyBag('AppTheme', 'activeSessionId', 'fileContent', 'findTreeProject', 'projectForSession', 'projectsContent', 'projectsUi', 'saveProjectsUi', 'searchMatchIds', 'sessionMap', 'setActiveSession', 'terminalHeader', 'updateProjectStatusDots'),
    render: spyBag('commitListModel', 'listModel', 'renderDetached', 'renderProjectList', 'ts'),
    model: spyBag('groupSessions', 'otherSessionsOpen', 'paneGroupMode', 'projectDrawerOpen'),
  };
});

vi.mock('./list-env', () => ({ E: bags.env, standIn: (_name: string, fn: unknown) => fn }));
vi.mock('./list-model', () => ({
  commitListModel: bags.render.commitListModel,
  listModel: bags.render.listModel,
  renderDetached: bags.render.renderDetached,
}));
vi.mock('./list-render', () => ({ renderProjectList: bags.render.renderProjectList }));
vi.mock('./drawers-model', () => ({
  GROUP_MODES: [
    ['time', 'Time'],
    ['track', 'Track'],
  ],
  groupSessions: bags.model.groupSessions,
  otherSessionsOpen: bags.model.otherSessionsOpen,
  paneGroupMode: bags.model.paneGroupMode,
  projectDrawerOpen: bags.model.projectDrawerOpen,
}));
vi.mock('./list-rows', () => ({ applyProjectSubline: vi.fn() }));
const reset = vi.hoisted(() => vi.fn());
const after = vi.hoisted(() => vi.fn<(go: () => void, to: object) => void>());
vi.mock('../overview/edit/leave', () => ({ afterOverview: after }));
vi.mock('./order-row', () => ({ resetOrderRowMarks: reset }));
vi.mock('./ProjectList', () => ({ OtherSessionsList: () => null, SessionPaneList: () => null }));

import { buildOtherSessionsDrawer, buildProjectDrawer, buildSessionPaneList, refreshProjectDrawer, refreshProjectDrawers, renderProjectDrawer, selectProject, toggleOtherSessions, wireGroupSelect } from './drawers-render';
import type { PProject } from './types';
import { partly, unchecked } from '../../../../testing/stand-in';
import { wireProjects } from '../../app/wire/projects';

wireProjects();

const { env, render, model } = bags;
const project = partly<PProject>({ id: 'p1', name: 'Alpha' });
let content: HTMLElement;

/** A detached build the way renderDetached makes one: an element with the markup of the drawer. */
const built = (html: string): HTMLElement => {
  const element = document.createElement('div');
  element.append(document.createTextNode(html));
  return element;
};

function drawer(id: string, className = 'proj-drawer'): HTMLElement {
  const element = document.createElement('div');
  element.id = id;
  element.className = className;
  if (id !== 'proj-drawer-other') element.dataset.projectId = id.replace('proj-drawer-', '');
  content.append(element);
  return element;
}

beforeEach(() => {
  vi.resetAllMocks();
  document.body.replaceChildren();
  content = document.createElement('div');
  document.body.append(content);
  Object.assign(env, { projectsContent: content });
  Object.assign(env, { projectsUi: { expandedProjects: {}, searchDrawerOverride: new Map<string, boolean>(), otherOpen: false, selectedProjectId: null, groupMode: 'time' } });
  env.fileContent.mockReturnValue('read');
  Object.assign(env, { searchMatchIds: null });
  Object.assign(env, { AppTheme: undefined });
  render.renderDetached.mockImplementation((element: { props: { children: unknown } }) => built(typeof element.props.children === 'string' ? element.props.children : 'drawer'));
});

describe('the detached builds', () => {
  test('buildProjectDrawer, buildOtherSessionsDrawer and buildSessionPaneList draw their list outside the tree', () => {
    const asked = (): Array<{ type: unknown; options: unknown }> => callsOf(render.renderDetached).map(([element, options]: unknown[]) => ({ type: unchecked<{ type: unknown }>(element).type, options }));
    buildProjectDrawer(project, { rawColors: true });
    buildOtherSessionsDrawer({ rawColors: true });
    buildSessionPaneList(project);
    buildProjectDrawer(project);
    buildOtherSessionsDrawer();
    expect(asked().map((call) => call.type)).toEqual(['div', 'div', expect.any(Function), 'div', 'div']);
    expect(asked().map((call) => call.options)).toEqual([{ rawColors: true }, { rawColors: true }, undefined, { rawColors: false }, { rawColors: false }]);
  });
});

describe('a drawer drawn outside the tree of the list', () => {
  test('renderProjectDrawer puts a detached build in the drawer when the list has no model, and leaves it as it is when nothing changed', () => {
    render.listModel.mockReturnValue(null);
    const el = drawer('proj-drawer-p1');
    renderProjectDrawer(project, el);
    expect(el.textContent).toBe('drawer');
    expect(render.commitListModel).not.toHaveBeenCalled();
    const child = must(el.firstChild);
    renderProjectDrawer(project, el);
    expect(el.firstChild).toBe(child);
  });

  test("is drawn the same way when the drawer is not one the model lists, or is not in the page's list", () => {
    const el = drawer('proj-drawer-p1');
    render.listModel.mockReturnValue({ entries: [{ kind: 'drawer', id: 'other-project' }], drawers: new Map<string, unknown>() });
    renderProjectDrawer(project, el);
    expect(el.textContent).toBe('drawer');
    Object.assign(env, { projectsContent: document.createElement('div') });
    renderProjectDrawer(project, el);
    Object.assign(env, { projectsContent: null });
    renderProjectDrawer(project, el);
    expect(render.commitListModel).not.toHaveBeenCalled();
  });

  test('is put in the tree when the model lists it, and the list commits once', () => {
    const el = drawer('proj-drawer-p1');
    const drawers = new Map<string, unknown>();
    render.listModel.mockReturnValue({ entries: [{ kind: 'drawer', id: 'p1' }], drawers });
    renderProjectDrawer(project, el);
    expect(drawers.has('p1')).toBe(true);
    expect(render.commitListModel).toHaveBeenCalledTimes(1);
    expect(el.textContent).toBe('');
    const forgets = unchecked<(group: string) => boolean>(callArg(reset, 0, 0));
    expect([forgets('pinned:p1'), forgets('pinned:p2')]).toEqual([true, false]);
  });

  test('takes the colours of the app theme before the new build is compared with the old', () => {
    const paint = vi.fn();
    Object.assign(env, { AppTheme: { paint } });
    render.listModel.mockReturnValue(null);
    renderProjectDrawer(project, drawer('proj-drawer-p1'));
    expect(paint).toHaveBeenCalledTimes(1);
  });
});

describe('refreshProjectDrawers', () => {
  test('does nothing in a page without the list', () => {
    Object.assign(env, { projectsContent: null });
    refreshProjectDrawers();
    expect(render.commitListModel).not.toHaveBeenCalled();
  });

  test('draws each drawer of a project the tree holds and skips one it does not, the "No project" one last', () => {
    const [a, b, other] = [drawer('proj-drawer-a'), drawer('proj-drawer-b'), drawer('proj-drawer-other', 'proj-drawer proj-drawer--other')];
    env.findTreeProject.mockImplementation((id: string) => (id === 'a' ? { id: 'a' } : null));
    render.listModel.mockReturnValue(null);
    refreshProjectDrawers();
    expect(a.textContent).toBe('drawer');
    expect(b.textContent).toBe('');
    expect(other.textContent).toBe('drawer');
    expect(render.commitListModel).not.toHaveBeenCalled();
  });

  test('commits the list once when a drawer was put in its tree, the "No project" one included', () => {
    drawer('proj-drawer-a');
    drawer('proj-drawer-other', 'proj-drawer proj-drawer--other');
    env.findTreeProject.mockReturnValue({ id: 'a' });
    render.listModel.mockReturnValue({ entries: [{ kind: 'other-drawer' }], drawers: new Map<string, unknown>() });
    refreshProjectDrawers();
    expect(render.commitListModel).toHaveBeenCalledTimes(1);
  });

  test('refreshProjectDrawer needs the list, an id, its drawer and its project', () => {
    env.findTreeProject.mockReturnValue(project);
    render.listModel.mockReturnValue(null);
    refreshProjectDrawer('');
    Object.assign(env, { projectsContent: null });
    refreshProjectDrawer('p1');
    Object.assign(env, { projectsContent: content });
    refreshProjectDrawer('p1');
    expect(render.renderDetached).not.toHaveBeenCalled();
    const el = drawer('proj-drawer-p1');
    refreshProjectDrawer('p1');
    expect(el.textContent).toBe('drawer');
    env.findTreeProject.mockReturnValue(null);
    el.replaceChildren();
    refreshProjectDrawer('p1');
    expect(el.textContent).toBe('');
  });
});

describe('toggleOtherSessions', () => {
  test('opens or closes the drawer, and during a search remembers the choice of that search', () => {
    const ui = unchecked<{ otherOpen: boolean; searchDrawerOverride: Map<string, boolean> }>(env.projectsUi);
    model.otherSessionsOpen.mockReturnValue(false);
    toggleOtherSessions();
    expect(ui.otherOpen).toBe(true);
    expect(ui.searchDrawerOverride.size).toBe(0);
    Object.assign(env, { searchMatchIds: new Set() });
    model.otherSessionsOpen.mockReturnValue(true);
    toggleOtherSessions();
    expect(ui.otherOpen).toBe(false);
    expect(ui.searchDrawerOverride.get('other')).toBe(false);
    expect(env.saveProjectsUi).toHaveBeenCalledTimes(2);
    expect(render.renderProjectList).toHaveBeenCalledTimes(2);
  });
});

describe('selectProject', () => {
  beforeEach(() => {
    after.mockReset().mockImplementation((go) => {
      go();
    });
    env.findTreeProject.mockReturnValue(null);
    Object.assign(env, { sessionMap: new Map([['s1', { sessionId: 's1' }]]) });
  });

  test('moving away from a session of another project drops it, with or without a terminal header', () => {
    const live = document.createElement('div');
    live.className = 'terminal-container visible';
    const row = document.createElement('div');
    row.className = 'session-item active';
    document.body.append(live, row);
    Object.assign(env, { activeSessionId: 's1' });
    env.projectForSession.mockReturnValue({ project: { id: 'other' } });
    const header = document.createElement('div');
    Object.assign(env, { terminalHeader: header });
    selectProject('p1');
    expect(env.setActiveSession).toHaveBeenCalledWith(null);
    expect(live.classList.contains('visible')).toBe(false);
    expect(row.classList.contains('active')).toBe(false);
    expect(header.style.display).toBe('none');
    Object.assign(env, { terminalHeader: undefined });
    selectProject('p1');
    expect(env.setActiveSession).toHaveBeenCalledTimes(2);
    expect(unchecked<{ selectedProjectId: string }>(env.projectsUi).selectedProjectId).toBe('p1');
  });

  test('a project that woke from its snooze is opened for good, even when main cannot be told', async () => {
    const woke = { id: 'p1', snoozedUntil: '2020-01-01T00:00:00Z', snoozedAt: 'x' };
    env.findTreeProject.mockReturnValue(woke);
    const api = unchecked<{ api: { updateProject: ReturnType<typeof vi.fn> } }>(window);
    api.api = { updateProject: vi.fn().mockRejectedValue(new Error('offline')) };
    selectProject('p1');
    await new Promise((resolve) => {
      setTimeout(resolve, 0);
    });
    expect(woke).toMatchObject({ snoozedUntil: null, snoozedAt: null });
    expect(api.api.updateProject).toHaveBeenCalledWith('p1', { snoozedUntil: null });
    expect(env.updateProjectStatusDots).toHaveBeenCalledTimes(1);
  });

  test('an Overview that is not saved is asked about first, told where the user goes: nothing is selected until then', () => {
    let go = (): void => undefined;
    after.mockImplementation((then) => {
      go = then;
    });
    const picked = (): string => unchecked<{ selectedProjectId: string }>(env.projectsUi).selectedProjectId;
    const before = picked();
    selectProject('p9', { tab: 'plan' });
    expect(after).toHaveBeenCalledWith(expect.any(Function), { projectId: 'p9', tab: 'plan' });
    expect(picked()).toBe(before);
    go();
    expect(picked()).toBe('p9');
  });

  test('keeps the session of the project it selects', () => {
    Object.assign(env, { activeSessionId: 's1' });
    env.projectForSession.mockReturnValue({ project: { id: 'p1' } });
    selectProject('p1');
    expect(env.setActiveSession).not.toHaveBeenCalled();
  });

  test('a page without the list cannot select, as the bare read of the list could not', () => {
    Object.assign(env, { projectsContent: null });
    expect(() => {
      selectProject('p1');
    }).toThrow(TypeError);
  });
});

describe('wireGroupSelect', () => {
  test('puts the grouping in the combo, and changes it with the combo', () => {
    document.body.insertAdjacentHTML('beforeend', '<select id="projects-group-select"><option value="time">Time</option><option value="track">Track</option></select>');
    model.paneGroupMode.mockReturnValue('track');
    wireGroupSelect();
    const select = instance(byId('projects-group-select'), HTMLSelectElement);
    expect(select.value).toBe('track');
    select.value = 'time';
    select.dispatchEvent(new Event('change'));
    expect(unchecked<{ groupMode: string }>(env.projectsUi).groupMode).toBe('time');
  });

  test('does nothing in a page without the combo', () => {
    expect(() => {
      wireGroupSelect();
    }).not.toThrow();
  });
});
