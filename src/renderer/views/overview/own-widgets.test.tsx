// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The widgets no common shape can draw, each in its card: the quick actions, the field for a todo, the tracks, the files
// added and the commit graph. And a card that fails, or is still.
import { act, createEvent, fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { nth, query, queryOf } from '../../../../testing/test-dom';
import { partly, unchecked } from '../../../../testing/stand-in';
import type { WidgetId } from '../../../../shared/src/overview/catalog';
import type { SourceData } from '../../../../shared/src/overview/sources';
import type { CommitRef, GraphCommit } from '../../../../shared/src/overview/sources-git';
import type { WidgetInput } from '../../../../shared/src/overview/widget';
import type { PProject } from '../projects/types';
import { cellsOf } from './cells';
import { gridDeps } from './grid-deps';
import { NOW, planOf, readyAnswer } from './overview.scenarios';
import { Added } from './own/Added';
import { Graph } from './own/Graph';
import { Widget } from './Widget';

const reportError = vi.hoisted(() => vi.fn());
vi.mock('../../app/report-error', () => ({ reportError }));

const projectOf = (id: string): PProject => partly<PProject>({ id, name: 'Shop', root: '/work/shop', sessions: [] });
const PROJECT = projectOf('p1');

const runAction = vi.fn<typeof gridDeps.runAction>();
const addFiles = vi.fn<typeof gridDeps.addFiles>();
const readGraphStyle = vi.fn<typeof gridDeps.readGraphStyle>();
const graphLines = vi.fn<typeof gridDeps.graphLines>();
const newTrack = vi.fn<typeof gridDeps.newTrack>();

beforeEach(() => {
  vi.resetAllMocks();
  runAction.mockResolvedValue(true);
  addFiles.mockResolvedValue(undefined);
  readGraphStyle.mockResolvedValue(undefined);
  graphLines.mockReturnValue('<svg class="lines"></svg>');
  Object.assign(gridDeps, { runAction, addFiles, readGraphStyle, graphLines, newTrack, TrackCards: ({ project }: { project: PProject }) => <p>The tracks of {project.name}</p> });
});

const widget = (id: WidgetId, sources: WidgetInput['sources'] = {}, { h = 6, project = PROJECT, isStill = false }: { h?: number; project?: PProject; isStill?: boolean } = {}) => (
  <Widget id={id} cell={nth(cellsOf([{ id, x: 0, y: 0, w: 6, h }], 'grid'), 0)} project={project} sources={sources} now={NOW} isStill={isStill} />
);
const button = (name: string | RegExp): HTMLElement => screen.getByRole('button', { name });
const flush = (): Promise<void> =>
  act(async () => {
    await Promise.resolve();
  });
const asked = (): unknown[] => runAction.mock.calls.map(([, action]) => action);

describe('the quick actions', () => {
  const field = (): HTMLElement => screen.getByRole('textbox', { name: 'Add a todo' });

  test('each does the command it is named with', async () => {
    render(widget('actions'));
    for (const name of ['New session', 'Commit', 'Open a pull request', 'Run a task']) fireEvent.click(button(name));
    await flush();
    expect(asked()).toEqual([{ op: 'new-session' }, { op: 'commit' }, { op: 'new-pull-request' }, { op: 'pick-task' }]);
    expect(nth(runAction.mock.calls, 1)[0]).toBe(PROJECT);
    expect(nth(runAction.mock.calls, 1)[2]).toMatchObject({ sources: [] });
    expect(nth(runAction.mock.calls, 1)[2].anchor).toBe(button('Commit'));
  });

  test('a todo is written in their place, and the focus is back on its button', async () => {
    render(widget('actions'));
    fireEvent.click(button('Add a todo'));
    expect(screen.queryByRole('button', { name: 'Commit' })).toBeNull();
    expect(field()).toHaveFocus();
    fireEvent.change(field(), { target: { value: 'Call the bank' } });
    fireEvent.submit(queryOf(document, 'form', HTMLFormElement));
    await flush();
    expect(asked()).toEqual([{ op: 'add-todo', text: 'Call the bank' }]);
    expect(button('Add a todo')).toHaveFocus();
  });

  test('the field stays when the todo could not be added', async () => {
    runAction.mockResolvedValue(false);
    render(widget('actions', {}, { project: projectOf('fails') }));
    fireEvent.click(button('Add a todo'));
    fireEvent.change(field(), { target: { value: 'Call the bank' } });
    fireEvent.submit(queryOf(document, 'form', HTMLFormElement));
    await flush();
    expect(field()).toHaveValue('Call the bank');
  });

  test('Escape leaves it, and what was written is there the next time', () => {
    render(widget('actions', {}, { project: projectOf('escape') }));
    fireEvent.click(button('Add a todo'));
    fireEvent.change(field(), { target: { value: 'Call' } });
    fireEvent.keyDown(field(), { key: 'a' });
    expect(field()).toBeInTheDocument();
    fireEvent.keyDown(field(), { key: 'Escape' });
    expect(button('Add a todo')).toHaveFocus();
    fireEvent.click(button('Add a todo'));
    expect(field()).toHaveValue('Call');
    // With something in it, it waits for the user who went elsewhere.
    fireEvent.blur(field());
    expect(field()).toBeInTheDocument();
  });

  test('an empty field goes when the user goes elsewhere, and does not take them back', () => {
    render(
      <>
        {widget('actions', {}, { project: projectOf('blur') })}
        <input aria-label="elsewhere" />
      </>,
    );
    fireEvent.click(button('Add a todo'));
    act(() => {
      screen.getByLabelText('elsewhere').focus();
    });
    expect(button('Add a todo')).toBeInTheDocument();
    expect(screen.getByLabelText('elsewhere')).toHaveFocus();
  });
});

test('the field for a todo is always there, and never takes the focus by itself', () => {
  render(widget('quicktodo', { plan: readyAnswer(planOf(1, 2)) }));
  const field = screen.getByPlaceholderText('What is left to do?');
  expect(document.body).toHaveFocus();
  fireEvent.keyDown(field, { key: 'Escape' });
  fireEvent.blur(field);
  expect(field).toBeInTheDocument();
});

test('the tracks are the cards of the project page, with a way to add one', () => {
  const tree = partly<SourceData['tree']>({ total: 3, tracks: 1 });
  render(widget('tracks', { tree: readyAnswer(tree) }));
  expect(screen.getByText('The tracks of Shop')).toBeInTheDocument();
  fireEvent.click(button('New track…'));
  expect(newTrack).toHaveBeenCalledExactlyOnceWith(PROJECT);
});

describe('the files added', () => {
  const FILES = readyAnswer({
    files: [
      { path: 'added-files/brief.pdf', at: NOW },
      { path: 'added-files/logo.svg', at: NOW },
    ],
    total: 5,
  });
  const place = (): HTMLElement => screen.getByRole('status');
  const zone = (): HTMLElement => query(document, '.ov-w-added');
  /** A drag of files over the widget, or of something else. */
  const drag = (type: 'dragEnter' | 'dragOver' | 'dragLeave' | 'drop', { files = [] as string[], types = ['Files'], to = null as Node | null } = {}): Event => {
    const event = createEvent[type](zone(), { dataTransfer: { types, files: files.map((name) => new File([], name)), dropEffect: '' } });
    // jsdom has no drag events: what they add to an event is put on it here.
    Object.defineProperty(event, 'relatedTarget', { value: to });
    fireEvent(zone(), event);
    return event;
  };
  const effect = (event: Event): string => unchecked<DragEvent>(event).dataTransfer?.dropEffect ?? '';

  beforeEach(() => {
    window.api = partly<typeof window.api>({
      getPathForFile: (file: File) => {
        // What is dragged from a page is in no file.
        if (file.name === 'page') throw new Error('not a file');
        return file.name === 'nowhere' ? '' : `/home/me/${file.name}`;
      },
    });
  });

  test('have a place for more, and the latest ones under it', async () => {
    render(widget('added', { added: FILES }));
    expect(place()).toHaveTextContent('Drop files hereCopied into added-files/');
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
    fireEvent.click(button(/^brief\.pdf/));
    await flush();
    expect(asked()).toEqual([{ op: 'open-file', path: 'added-files/brief.pdf' }]);
    expect(screen.getByText('+3 more')).toBeInTheDocument();
  });

  test('have only the place where there are none, or no room for them', () => {
    const { rerender } = render(widget('added', { added: readyAnswer({ files: [], total: 0 }) }));
    expect(place()).toHaveTextContent('Drop a file here');
    expect(screen.queryByRole('list')).toBeNull();
    rerender(widget('added', { added: FILES }, { h: 3 }));
    expect(screen.queryByRole('list')).toBeNull();
    // In a low card it is one line.
    rerender(widget('added', { added: FILES }, { h: 2 }));
    expect(query(document, '.ov-w-drop')).toHaveClass('is-low');
    expect(place()).toHaveTextContent('Drop files here');
    expect(place()).not.toHaveTextContent('Copied');
  });

  test('show where to drop while something is dragged over, whatever part it is over', () => {
    render(widget('added', { added: FILES }));
    expect(drag('dragEnter').defaultPrevented).toBe(true);
    expect(place()).toHaveClass('is-over');
    expect(effect(drag('dragOver'))).toBe('copy');
    drag('dragLeave', { to: place() });
    expect(place()).toHaveClass('is-over');
    drag('dragLeave');
    expect(place()).not.toHaveClass('is-over');
    // A text of a page is not for it.
    expect(drag('dragEnter', { types: ['text/plain'] }).defaultPrevented).toBe(false);
    expect(place()).not.toHaveClass('is-over');
  });

  test('are copied one drop at a time, and nothing else of the page hears of it', async () => {
    const heard = vi.fn();
    document.addEventListener('drop', heard);
    let end = (): void => undefined;
    addFiles.mockReturnValue(
      new Promise((resolve) => {
        end = resolve;
      }),
    );
    render(widget('added', { added: FILES }));
    drag('drop', { files: ['page', 'nowhere'] });
    expect(addFiles).not.toHaveBeenCalled();
    drag('dragEnter');
    drag('drop', { files: ['a.txt', 'page', 'b.txt'] });
    expect(addFiles).toHaveBeenCalledExactlyOnceWith(PROJECT, ['/home/me/a.txt', '/home/me/b.txt']);
    expect(place()).toHaveTextContent('Adding 2 files…');
    expect(place()).not.toHaveClass('is-over');
    // Another one waits for this to be over.
    drag('dragEnter');
    expect(place()).not.toHaveClass('is-over');
    expect(effect(drag('dragOver'))).toBe('none');
    drag('drop', { files: ['c.txt'] });
    expect(addFiles).toHaveBeenCalledOnce();
    end();
    await flush();
    expect(place()).toHaveTextContent('Drop files here');
    expect(heard).not.toHaveBeenCalled();
    document.removeEventListener('drop', heard);
  });
});

describe('the commit graph', () => {
  const ref = (kind: CommitRef['kind'], name: string): CommitRef => ({ kind, name });
  const commit = (hash: string, over: Partial<GraphCommit> = {}): GraphCommit => ({ hash, parents: [], subject: `Change ${hash}`, author: 'Ada', at: NOW - 3_600_000, refs: [], ...over });
  const REFS = [ref('remote', 'origin/main'), ref('tag', 'v1'), ref('branch', 'next'), ref('head', 'main'), ref('remote', 'origin/old')];
  const part = (name: string, items: GraphCommit[]) => ({ key: name, name, service: 'git' as const, repoPath: `/work/${name}`, items, total: items.length, readAt: NOW });
  const SHOP = part('shop', [commit('aaaaaaaaaa', { refs: REFS }), commit('bbbbbbbbbb', { subject: '' }), commit('cccccccccc')]);
  const API = part('shop-api', [commit('dddddddddd', { refs: [ref('head', 'main')] })]);
  const graph = (...parts: (typeof SHOP)[]): WidgetInput['sources'] => ({ graph: readyAnswer({ parts }) });
  const names = (): (string | null)[] => [...document.querySelectorAll('.gg-pill')].map((one) => one.textContent);

  test('has the lines of the History, and each commit opens there', async () => {
    render(widget('graph', graph(SHOP)));
    expect(graphLines).toHaveBeenLastCalledWith('p1', SHOP.items, { rowHeight: 24, laneWidth: 12 });
    expect(query(document, '.ov-w-lanes').innerHTML).toContain('class="lines"');
    // What is checked out first; the branch of the remote that is the same says nothing.
    expect(names()).toEqual(['main', 'next']);
    expect(screen.getByText('+2')).toBeInTheDocument();
    expect(screen.getByText('bbbbbbb')).toBeInTheDocument();
    fireEvent.click(button(/^Change aaaaaaaaaa/));
    await flush();
    expect(asked()).toEqual([{ op: 'open-commit', vcs: 'git', repoPath: '/work/shop', hash: 'aaaaaaaaaa' }]);
  });

  test('has as many commits as fit', () => {
    render(widget('graph', graph(SHOP), { h: 3 }));
    expect(screen.getAllByRole('listitem')).toHaveLength(2);
  });

  test('is of one repository at a time, and stays on the one that was picked', () => {
    const project = projectOf('several');
    const { unmount } = render(widget('graph', graph(SHOP, API, part('empty', [])), { project }));
    const picker = screen.getByRole('combobox', { name: 'Repository' });
    expect(
      within(picker)
        .getAllByRole('option')
        .map((one) => one.textContent),
    ).toEqual(['shop', 'shop-api']);
    fireEvent.change(picker, { target: { value: '/work/shop-api' } });
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    unmount();
    const again = render(widget('graph', graph(SHOP, API), { project }));
    expect(screen.getByRole('combobox')).toHaveValue('/work/shop-api');
    // It left the project: the first one takes its place.
    again.rerender(widget('graph', graph(SHOP), { project }));
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(3);
  });

  test('says the repository beside each commit where there is no room to pick one', () => {
    render(widget('graph', graph(SHOP, API), { h: 2 }));
    expect(screen.queryByRole('combobox')).toBeNull();
    expect(screen.getAllByRole('listitem')).toHaveLength(1);
    expect(query(document, '.ov-w-row')).toHaveTextContent(/shop · 1h/);
  });

  test('takes the style of the History when it is read, if it is still there', async () => {
    let end = (): void => undefined;
    readGraphStyle.mockReturnValue(
      new Promise((resolve) => {
        end = resolve;
      }),
    );
    const { unmount } = render(widget('graph', graph(SHOP)));
    const before = graphLines.mock.calls.length;
    end();
    await flush();
    expect(graphLines.mock.calls.length).toBeGreaterThan(before);
    unmount();
    readGraphStyle.mockReturnValue(
      new Promise((resolve) => {
        end = resolve;
      }),
    );
    render(widget('graph', graph(SHOP))).unmount();
    const last = graphLines.mock.calls.length;
    end();
    await flush();
    expect(graphLines).toHaveBeenCalledTimes(last);
  });
});

test('with no answer yet, the place for files is there, and there is no graph to draw', () => {
  const props = { project: PROJECT, sources: {}, now: NOW, room: 200, onAction: () => Promise.resolve(true) };
  const { container, rerender } = render(<Added {...props} />);
  expect(screen.getByRole('status')).toHaveTextContent('Drop a file here');
  rerender(<Graph {...props} />);
  expect(container).toBeEmptyDOMElement();
});

test('a widget that fails says so in its card, and the log hears of it once', () => {
  const broken = { plan: readyAnswer(unchecked<SourceData['plan']>({})) };
  const { rerender } = render(widget('plan', broken));
  expect(screen.getByText('Could not show this widget.')).toBeInTheDocument();
  rerender(widget('plan', { plan: readyAnswer(unchecked<SourceData['plan']>({})) }));
  expect(reportError).toHaveBeenCalledExactlyOnceWith('render', expect.any(TypeError), 'the widget plan of the Overview');
});

test('a still one, as in the editor, does nothing whatever is pressed', async () => {
  render(widget('actions', {}, { isStill: true }));
  fireEvent.click(button('Commit'));
  await flush();
  expect(runAction).not.toHaveBeenCalled();
  expect(button('Commit')).not.toHaveAttribute('aria-busy');
});
