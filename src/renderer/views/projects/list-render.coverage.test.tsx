// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// list-render.ts, the cases the golden scenarios of the list do not reach: asking for the model of no container, updating a row the
// model does not have, a row that is not the rendered list's, a detached render in the app's own colours, and a list drawn with no tree.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { byId, callArg } from '../../../../testing/must';

const bags = await vi.hoisted(async () => {
  const { spyBag } = await import('../../../../testing/spy-bag');
  return {
    env: spyBag('armProjectWakeTimer', 'currentProjectTree', 'isProjectSnoozed', 'projectSessionsAll', 'projectSearchResults', 'searchInput', 'searchExcluded', 'projectSnoozedKey', 'projectsContent', 'projectsUi', 'searchMatchIds'),
    model: spyBag('entries', 'otherSessionsOpen', 'projectDrawerOpen', 'sessionsWithoutProject'),
    drawers: spyBag('loadProjectCounts', 'refreshProjectDrawers'),
    rows: spyBag('projectListGroups', 'projectRowData', 'projectSortTime'),
  };
});

vi.mock('./list-env', () => ({ E: bags.env }));
vi.mock('./drawers-model', () => ({
  projectDrawerOpen: bags.model.projectDrawerOpen,
  otherSessionsOpen: bags.model.otherSessionsOpen,
  sessionsWithoutProject: bags.model.sessionsWithoutProject,
}));
vi.mock('./drawers-render', () => ({ loadProjectCounts: bags.drawers.loadProjectCounts, refreshProjectDrawers: bags.drawers.refreshProjectDrawers }));
vi.mock('./list-rows', () => ({
  projectListGroups: bags.rows.projectListGroups,
  projectRowData: bags.rows.projectRowData,
  projectSortTime: bags.rows.projectSortTime,
}));
const reset = vi.hoisted(() => vi.fn());
vi.mock('./order-row', () => ({ resetOrderRowMarks: reset }));
vi.mock('./ProjectList', () => ({
  ProjectList: ({ model }: { model: { entries: Array<{ kind: string }> } }) => <div id="list-stub">{model.entries.map((entry) => entry.kind).join(',')}</div>,
  SearchSessionRow: () => null,
}));
vi.mock('../../theme/react', () => ({ RawColors: ({ children }: { children: unknown }) => <div className="raw-colors">{unchecked(children)}</div> }));

import { batchListUpdates, commitList, commitListModel, liveRowId, listModel, renderDetached, updateListRow } from './list-model';
import { bindProjectList, renderProjectList } from './list-render';
import { emptyProjects, setListState } from '../sidebar/list-view';
import type { ListModel } from './ProjectList';
import type { RowData } from './list-rows';
import { partly, unchecked } from '../../../../testing/stand-in';

const { env, model, rows } = bags;
let content: HTMLElement;

const emptyModel = (): ListModel => ({ entries: [], rows: new Map(), drawers: new Map(), searchRows: new Map() });

beforeEach(() => {
  vi.resetAllMocks();
  document.body.replaceChildren();
  content = document.createElement('div');
  document.body.append(content);
  Object.assign(env, { projectsContent: content });
  Object.assign(env, { searchMatchIds: null });
  Object.assign(env, { projectsUi: { searchDrawerOverride: new Map<string, boolean>(), snoozedOpen: false, doneOpen: false } });
  env.currentProjectTree.mockReturnValue(null);
  rows.projectListGroups.mockReturnValue({ starred: [], active: [], snoozed: [], done: [] });
  model.sessionsWithoutProject.mockReturnValue([]);
});

describe('listModel', () => {
  test('is the model of the container that was rendered, and nothing for no container or one that was not', () => {
    expect(listModel(null)).toBeUndefined();
    expect(listModel(content)).toBeUndefined();
    const made = emptyModel();
    commitList(content, made);
    expect(listModel(content)).toBe(made);
    expect(listModel()).toBe(made);
  });

  test('commitListModel draws the model again, and does nothing when there is no container or no model', () => {
    commitListModel();
    expect(content.textContent).toBe('');
    commitList(content, partly<ListModel>({ ...emptyModel(), entries: [{ kind: 'toolbar' }] }));
    expect(byId('list-stub').textContent).toBe('toolbar');
    Object.assign(env, { projectsContent: null });
    commitListModel();
  });
});

describe('updateListRow and liveRowId', () => {
  test('a row the model does not have, or a list with no model, is not updated', () => {
    expect(updateListRow('p1', () => ({}))).toBe(false);
    commitList(content, emptyModel());
    expect(updateListRow('p1', () => ({}))).toBe(false);
  });

  test('a row of the model is updated and the list is drawn again', () => {
    const made = emptyModel();
    made.rows.set('p1', partly<RowData>({ id: 'p1', name: 'Alpha' }));
    commitList(content, made);
    expect(updateListRow('p1', (data) => ({ name: data.name + '!' }))).toBe(true);
    expect(made.rows.get('p1')).toMatchObject({ name: 'Alpha!' });
  });

  test('updates made in a batch draw the list once, at the end', () => {
    const made = emptyModel();
    made.rows.set('p1', partly<RowData>({ id: 'p1', name: 'Alpha' }));
    made.entries = unchecked([{ kind: 'row', id: 'p1' }]);
    commitList(content, made);
    batchListUpdates(() => {
      updateListRow('p1', () => ({ name: 'Beta' }));
      updateListRow('p1', () => ({ name: 'Gamma' }));
      expect(byId('list-stub').textContent).toBe('row');
      made.entries = unchecked([]);
      expect(byId('list-stub').textContent).toBe('row');
    });
    expect(byId('list-stub').textContent).toBe('');
    expect(made.rows.get('p1')).toMatchObject({ name: 'Gamma' });
  });

  test('a batch that changed nothing, or one inside another, draws nothing by itself', () => {
    const made = emptyModel();
    made.rows.set('p1', partly<RowData>({ id: 'p1', name: 'Alpha' }));
    commitList(content, made);
    made.entries = unchecked([{ kind: 'row', id: 'p1' }]);
    expect(batchListUpdates(() => batchListUpdates(() => 'inner'))).toBe('inner');
    expect(byId('list-stub').textContent).toBe('');
    batchListUpdates(() => batchListUpdates(() => updateListRow('p1', () => ({}))));
    expect(byId('list-stub').textContent).toBe('row');
  });

  test("a row is live when it is in the list, is its project's row, and the model has it", () => {
    const made = emptyModel();
    made.rows.set('p1', partly<RowData>({ id: 'p1' }));
    commitList(content, made);
    const row = (id: string, projectId = id): HTMLElement => {
      const element = document.createElement('div');
      element.id = id;
      element.dataset.projectId = projectId;
      content.append(element);
      return element;
    };
    expect(liveRowId(row('proj-p1', 'p1'))).toBe('p1');
    expect(liveRowId(row('proj-p2', 'p2'))).toBeNull();
    expect(liveRowId(row('other', 'p1'))).toBeNull();
    expect(liveRowId(document.createElement('div'))).toBeNull();
    expect(liveRowId(null)).toBeNull();
    Object.assign(env, { projectsContent: null });
    expect(liveRowId(row('proj-p1', 'p1'))).toBeNull();
  });
});

describe('renderDetached', () => {
  test("is the element of its own, in the colours of the page or in the app's own", () => {
    const plain = renderDetached(<span id="made">x</span>);
    expect(plain.id).toBe('made');
    const raw = renderDetached(<span id="made">x</span>, { rawColors: true });
    expect(raw.className).toBe('raw-colors');
    expect(raw.querySelector('#made')).not.toBeNull();
  });
});

describe('renderProjectList', () => {
  test('does nothing in a page without the list', () => {
    Object.assign(env, { projectsContent: null });
    renderProjectList();
    expect(env.currentProjectTree).not.toHaveBeenCalled();
  });

  test('draws an empty list, with a toolbar and a line that says there are no projects, when the page has no tree', () => {
    renderProjectList();
    expect(byId('list-stub').textContent).toBe('toolbar,empty');
    expect(env.projectSnoozedKey).toHaveBeenCalledWith([]);
    expect(env.armProjectWakeTimer).toHaveBeenCalledWith([]);
    expect(bags.drawers.refreshProjectDrawers).toHaveBeenCalledTimes(1);
  });

  test('forgets the marks of a drag among the Starred rows only', () => {
    renderProjectList();
    const forgets = unchecked<(group: string) => boolean>(callArg(reset, 0, 0));
    expect([forgets('starred'), forgets('pinned:p1')]).toEqual([true, false]);
  });
});

describe('bindProjectList', () => {
  test('has nothing to bind: the rows are bound as they render', () => {
    commitList(content, emptyModel());
    const before = content.innerHTML;
    bindProjectList();
    expect(content.innerHTML).toBe(before);
  });
});

describe('All sessions', () => {
  const projects = [{ id: 'quiet' }, { id: 'busy' }];
  const draw = (): string => {
    commitList(content, emptyModel());
    renderProjectList();
    return (listModel(content)?.entries ?? []).map((entry) => ('text' in entry ? entry.text : entry.kind)).join('|');
  };

  beforeEach(() => {
    env.currentProjectTree.mockReturnValue({ projects });
    env.projectSessionsAll.mockImplementation((project: { id: string }) => (project.id === 'busy' ? [{ sessionId: 's' }] : [{ sessionId: 'old', archived: 1 }]));
    rows.projectListGroups.mockReturnValue({ starred: [], active: projects, snoozed: [], done: [] });
    setListState({ view: 'sessions', showsEmpty: true });
  });

  afterEach(() => {
    setListState({ view: 'projects', showsEmpty: true });
  });

  test('the projects with no session stand under their own heading, and are counted', () => {
    expect(draw()).toContain('No sessions yet');
    expect(emptyProjects.get()).toBe(1);
  });

  test('a search, or the choice not to show them, leaves them out', () => {
    Object.assign(env, { searchMatchIds: new Set(['x']), searchInput: { value: '' }, searchExcluded: { projects: new Set(), sessions: new Set() } });
    env.projectSearchResults.mockReturnValue([]);
    expect(draw()).not.toContain('No sessions yet');
    Object.assign(env, { searchMatchIds: null });
    setListState({ showsEmpty: false });
    expect(draw()).not.toContain('No sessions yet');
    expect(emptyProjects.get()).toBe(1);
  });
});

test('a search over no projects says that none matches', () => {
  Object.assign(env, { searchMatchIds: new Set(['x']), searchInput: { value: 'x' }, searchExcluded: { projects: new Set(), sessions: new Set() } });
  env.projectSearchResults.mockReturnValue([]);
  commitList(content, emptyModel());
  renderProjectList();
  expect(listModel(content)?.entries).toContainEqual({ kind: 'empty', text: 'No project matches.' });
});

test('with the projects without sessions hidden, a starred one without them is left out too', () => {
  env.currentProjectTree.mockReturnValue({ projects: [{ id: 'quiet' }] });
  env.projectSessionsAll.mockReturnValue([]);
  rows.projectListGroups.mockReturnValue({ starred: [{ id: 'quiet' }], active: [], snoozed: [], done: [] });
  setListState({ showsEmpty: false });
  commitList(content, emptyModel());
  renderProjectList();
  expect(listModel(content)?.entries.map((entry) => ('id' in entry ? entry.id : entry.kind))).toEqual(['toolbar']);
  setListState({ showsEmpty: true });
});
