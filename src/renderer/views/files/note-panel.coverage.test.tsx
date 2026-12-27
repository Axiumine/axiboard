// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's note (note-panel.tsx): the floating panel and the note's own window, with the viewer stood in for by a
// fake that records what it is asked. The module keeps its panel between calls, so every test loads it afresh.
// Run: npx vitest run src/renderer/views/files/note-panel.coverage.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import type { Mock } from 'vitest';
import type { FilePanel, PanelOptions } from './page';
import { first } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

const alerts = vi.hoisted(() => ({ alertOnTarget: vi.fn() }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<object>()), alertOnTarget: alerts.alertOnTarget }));

const tick = async () => {
  for (let i = 0; i < 6; i++) await new Promise((resolve) => setTimeout(resolve, 0));
};

interface Fake extends Omit<FilePanel, 'open' | 'flush' | 'destroy'> {
  options: PanelOptions;
  host: HTMLElement;
  open: Mock<(...args: unknown[]) => unknown>;
  flush: Mock<() => Promise<unknown>>;
  destroy: Mock<() => void>;
}
let panels: Fake[];
/** The nth viewer panel the module made (the last one with a negative index). */
const panelAt = (index: number): Fake => unchecked<Fake>(panels.at(index));
type Method = Mock<(...args: unknown[]) => unknown>;
let api: Record<'focusProjectWindow' | 'createProjectFile' | 'readFileForPanel' | 'saveFileForPanel' | 'openProjectWindow', Method>;

/** The module, loaded afresh, with its viewer replaced. */
async function load() {
  vi.resetModules();
  const mod = await import('./note-panel');
  const { page } = await import('./page');
  page.newViewerPanel = (host, options) => {
    const panel = {
      options,
      host,
      toolbar: { el: document.createElement('div') },
      previewMode: false,
      editorView: { focus: vi.fn(), requestMeasure: vi.fn() },
      open: vi.fn(),
      goToLocation: vi.fn(),
      isDirty: () => false,
      flush: vi.fn(() => Promise.resolve()),
      destroy: vi.fn(),
    } as Fake;
    panels.push(panel);
    return panel;
  };
  return mod;
}

// The first load of the page's modules is slow on a busy machine.
vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  panels = [];
  alerts.alertOnTarget.mockClear();
  localStorage.clear();
  Object.defineProperty(Element.prototype, 'setPointerCapture', { value: vi.fn(), configurable: true });
  api = {
    focusProjectWindow: vi.fn(() => Promise.resolve(false)),
    createProjectFile: vi.fn(() => Promise.resolve({ ok: true, filePath: '/p/note.md' })),
    readFileForPanel: vi.fn(() => Promise.resolve({ ok: true, content: 'hello' })),
    saveFileForPanel: vi.fn(() => Promise.resolve({ ok: true })),
    openProjectWindow: vi.fn(),
  };
  Object.assign(window, { api });
});
afterEach(() => {
  document.body.replaceChildren();
  delete (Element.prototype as { setPointerCapture?: unknown }).setPointerCapture;
});

const project = { id: 'p1', name: 'Shop' };
const floating = (): HTMLElement => first(document, '.note-float');

test('opening a note makes note.md, reads it, and shows it in the panel with its text', async () => {
  const { openProjectNote } = await load();
  await openProjectNote(project);
  expect(api.createProjectFile).toHaveBeenCalledWith('p1', 'note.md');
  expect(floating().hidden).toBe(false);
  expect(floating().getAttribute('aria-label')).toBe('Shop · Note');
  expect(panels).toHaveLength(1);
  expect(panelAt(0).open).toHaveBeenCalledWith('Shop · Note', '/p/note.md', 'hello', expect.objectContaining({ ok: true }));
  expect(panelAt(0).editorView?.focus).toHaveBeenCalled();
});

test('nothing opens without a project, and a note that has a window of its own is brought forward instead', async () => {
  const { openProjectNote } = await load();
  await openProjectNote(null);
  api.focusProjectWindow.mockResolvedValueOnce(true);
  await openProjectNote(project);
  expect(panels).toHaveLength(0);
  api.focusProjectWindow.mockRejectedValueOnce(new Error('no window'));
  await openProjectNote(project);
  expect(panels).toHaveLength(1);
});

test('a note with no text opens empty, and in preview mode the editor is not focused', async () => {
  const { openProjectNote } = await load();
  api.readFileForPanel.mockResolvedValue({ ok: true });
  await openProjectNote(project);
  const panel = panelAt(0);
  expect(panel.open.mock.calls[0]?.[2]).toBe('');
  expect(panel.editorView?.focus).toHaveBeenCalledTimes(1);
  panel.previewMode = true;
  vi.mocked(unchecked<() => void>(panel.editorView?.focus)).mockClear();
  await unchecked<() => Promise<void>>(panel.options.onClose)();
  await openProjectNote(project);
  expect(panel.editorView?.focus).not.toHaveBeenCalled();
});

test("asking again for the note on screen only focuses it, and another project's note has a panel of its own", async () => {
  const { openProjectNote } = await load();
  await openProjectNote(project);
  const panel = panelAt(0);
  vi.mocked(unchecked<() => void>(panel.editorView?.focus)).mockClear();
  await openProjectNote(project);
  expect(panel.editorView?.focus).toHaveBeenCalledTimes(1);
  expect(api.createProjectFile).toHaveBeenCalledTimes(1);
  await openProjectNote({ id: 'p2', name: 'Blog' });
  expect(panels).toHaveLength(2);
  expect(panelAt(1).open).toHaveBeenLastCalledWith('Blog · Note', '/p/note.md', 'hello', expect.anything());
  expect(panel.open).toHaveBeenCalledTimes(1);
});

const shownNotes = (): (string | null)[] => [...document.querySelectorAll<HTMLElement>('.note-float')].filter((el) => !el.hidden).map((el) => el.getAttribute('aria-label'));

test('a note shows only while its project is in front, and comes back with it', async () => {
  const { openProjectNote, showNotesOf } = await load();
  showNotesOf('p1');
  await openProjectNote(project);
  expect(shownNotes()).toEqual(['Shop · Note']);
  showNotesOf('p2');
  expect(shownNotes()).toEqual([]);
  await openProjectNote({ id: 'p2', name: 'Blog' });
  expect(shownNotes()).toEqual(['Blog · Note']);
  showNotesOf('p1');
  expect(shownNotes()).toEqual(['Shop · Note']);
  expect(panelAt(0).editorView?.requestMeasure).toHaveBeenCalledTimes(2);
  showNotesOf(null);
  expect(shownNotes()).toEqual([]);
  showNotesOf('p1');
  await unchecked<() => Promise<void>>(panelAt(0).options.onClose)();
  showNotesOf('p2');
  showNotesOf('p1');
  expect(shownNotes()).toEqual([]);
});

test('a note asked from another project goes to its project first', async () => {
  const { openProjectNote, showNotesOf, setNoteNavigator } = await load();
  showNotesOf('p2');
  await openProjectNote(project);
  expect(shownNotes()).toEqual([]);
  const go = vi.fn((id: string) => showNotesOf(id));
  setNoteNavigator(go);
  await openProjectNote(project);
  expect(go).toHaveBeenCalledWith('p1');
  expect(shownNotes()).toEqual(['Shop · Note']);
  expect(api.createProjectFile).toHaveBeenCalledTimes(1);
});

test('a hidden note closes without keeping a place, and its buttons do nothing once closed', async () => {
  const { openProjectNote, showNotesOf } = await load();
  await openProjectNote(project);
  const close = unchecked<() => Promise<void>>(panelAt(0).options.onClose);
  showNotesOf(null);
  await close();
  expect(localStorage.getItem('notePanelBounds')).toBeNull();
  await close();
  unchecked<() => void>(panelAt(0).options.onPopOut)();
  await tick();
  expect(panelAt(0).flush).toHaveBeenCalledTimes(1);
  expect(api.openProjectWindow).not.toHaveBeenCalled();
});

test('a note that cannot be made or read is told, and the panel stays shut', async () => {
  const { openProjectNote } = await load();
  api.createProjectFile.mockResolvedValueOnce({ ok: false, error: 'read only folder' });
  await openProjectNote(project);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('read only folder');
  api.createProjectFile.mockResolvedValueOnce(null);
  await openProjectNote(project);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('Could not create note.md.');
  api.createProjectFile.mockRejectedValueOnce(new Error('disk gone'));
  await openProjectNote(project);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('disk gone');
  api.readFileForPanel.mockResolvedValueOnce({ ok: false, error: 'unreadable' });
  await openProjectNote(project);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('unreadable');
  api.readFileForPanel.mockResolvedValueOnce(null);
  await openProjectNote(project);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('Could not read note.md.');
  api.readFileForPanel.mockRejectedValueOnce('a string was thrown');
  await openProjectNote(project);
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('Could not read note.md.');
  expect(floating().hidden).toBe(true);
});

test('a read that a newer open of the same note has passed is dropped', async () => {
  const { openProjectNote } = await load();
  const gate: { release: (value: unknown) => void } = { release: () => undefined };
  api.readFileForPanel.mockImplementationOnce(
    () =>
      new Promise((resolve) => {
        gate.release = resolve;
      }),
  );
  const slow = openProjectNote(project);
  await tick();
  await openProjectNote(project);
  gate.release({ ok: true, content: 'late' });
  await slow;
  const panel = panelAt(0);
  expect(panel.open).toHaveBeenCalledTimes(1);
  expect(panel.open.mock.calls[0]?.[2]).toBe('hello');
});

test('saving from the note says when it could not', async () => {
  const { openProjectNote } = await load();
  await openProjectNote(project);
  const save = unchecked<(path: string, content: string, options?: { create?: boolean }) => Promise<{ ok: boolean }>>(panelAt(0).options.onSave);
  expect(await save('/p/note.md', 'text')).toEqual({ ok: true });
  expect(api.saveFileForPanel).toHaveBeenCalledWith('/p/note.md', 'text', undefined);
  api.saveFileForPanel.mockResolvedValueOnce({ ok: false, error: 'disk full' });
  expect(await save('/p/note.md', 'text')).toEqual({ ok: false });
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('disk full');
  api.saveFileForPanel.mockResolvedValueOnce(null);
  await save('/p/note.md', 'text');
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('Could not save the note.');
  api.saveFileForPanel.mockRejectedValueOnce('thrown text');
  await save('/p/note.md', 'text');
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('Could not save the note.');
  api.saveFileForPanel.mockRejectedValueOnce(new Error('offline'));
  await save('/p/note.md', 'text');
  expect(alerts.alertOnTarget).toHaveBeenLastCalledWith('offline');
});

test('a save over a note that changed on disk is not an error for the note: its editor asks, and the version written is handed on', async () => {
  const { openProjectNote } = await load();
  await openProjectNote(project);
  const save = unchecked<(path: string, content: string, options?: { expectedVersion?: string }) => Promise<unknown>>(panelAt(0).options.onSave);
  api.saveFileForPanel.mockResolvedValueOnce({ ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: 'v2' });
  alerts.alertOnTarget.mockClear();
  expect(await save('/p/note.md', 'text', { expectedVersion: 'v1' })).toEqual({ ok: false, code: 'CHANGED', error: 'The file changed on the computer' });
  api.saveFileForPanel.mockResolvedValueOnce({ ok: false, code: 'CHANGED' });
  expect(await save('/p/note.md', 'text', { expectedVersion: 'v1' })).toEqual({ ok: false, code: 'CHANGED' });
  expect(alerts.alertOnTarget).not.toHaveBeenCalled();
  api.saveFileForPanel.mockResolvedValueOnce({ ok: true, version: 'v3' });
  expect(await save('/p/note.md', 'text', { expectedVersion: 'v1' })).toEqual({ ok: true, version: 'v3' });
  expect(api.saveFileForPanel).toHaveBeenLastCalledWith('/p/note.md', 'text', { expectedVersion: 'v1' });
});

test('a linked file opens in a window of its own, not in the note', async () => {
  const { openProjectNote } = await load();
  await openProjectNote(project);
  const files = await import('./files-view');
  const open = vi.spyOn(files, 'openFileInWindow').mockImplementation(() => Promise.resolve());
  panelAt(0).options.openLinked?.('/p/other.md');
  expect(open).toHaveBeenCalledWith('/p/other.md');
});

test('Close saves what is typed, keeps where the panel was, and hides it; closing a closed panel does nothing', async () => {
  const { openProjectNote } = await load();
  await openProjectNote(project);
  const panel = panelAt(0);
  const onClose = unchecked<() => Promise<void>>(panel.options.onClose);
  await onClose();
  expect(panel.flush).toHaveBeenCalledTimes(1);
  expect(panel.destroy).toHaveBeenCalledTimes(1);
  expect(floating().hidden).toBe(true);
  expect(JSON.parse(unchecked<string>(localStorage.getItem('notePanelBounds')))).toHaveProperty('width');
  await onClose();
  expect(panel.flush).toHaveBeenCalledTimes(1);
});

test('Pop out moves the note to its own window, and with no note open does nothing', async () => {
  const { openProjectNote } = await load();
  api.createProjectFile.mockResolvedValueOnce({ ok: false, error: 'nope' });
  await openProjectNote(project);
  const popOut = unchecked<() => Promise<void>>(panelAt(0).options.onPopOut);
  await popOut();
  expect(api.openProjectWindow).not.toHaveBeenCalled();
  await openProjectNote(project);
  await popOut();
  expect(api.openProjectWindow).toHaveBeenCalledWith('p1', 'note');
  expect(floating().hidden).toBe(true);
});

function pointer(type: string, init: MouseEventInit & { pointerId?: number }): Event {
  return Object.assign(new MouseEvent(type, { bubbles: true, cancelable: true, ...init }), { pointerId: init.pointerId ?? 1 });
}

test('the bar moves the panel and the corner resizes it, each kept where it was left', async () => {
  const { openProjectNote } = await load();
  await openProjectNote(project);
  const panel = panelAt(0);
  const bar = panel.toolbar.el;
  const button = document.createElement('button');
  bar.appendChild(button);
  // The drag follows the window: the bar is in the page, as it is in the app.
  document.body.append(bar);
  // A press on a button of the bar, or with another button, moves nothing.
  button.dispatchEvent(pointer('pointerdown', { button: 0 }));
  bar.dispatchEvent(pointer('pointerdown', { button: 2 }));
  expect(floating().classList.contains('note-float--moving')).toBe(false);
  bar.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 100, clientY: 100 }));
  expect(floating().classList.contains('note-float--moving')).toBe(true);
  bar.dispatchEvent(pointer('pointermove', { clientX: 130, clientY: 140, buttons: 1 }));
  bar.dispatchEvent(pointer('pointerup', {}));
  expect(floating().classList.contains('note-float--moving')).toBe(false);
  expect(localStorage.getItem('notePanelBounds')).not.toBeNull();
  expect(panel.editorView?.requestMeasure).toHaveBeenCalled();
  const grip = first(document, '.note-float-resize');
  grip.dispatchEvent(pointer('pointerdown', { button: 2 }));
  expect(floating().classList.contains('note-float--moving')).toBe(false);
  grip.dispatchEvent(pointer('pointerdown', { button: 0, clientX: 10, clientY: 10 }));
  expect(floating().classList.contains('note-float--moving')).toBe(true);
  grip.dispatchEvent(pointer('pointermove', { clientX: 60, clientY: 70, buttons: 1 }));
  const grown = floating().style.width;
  expect(grown).not.toBe('');
  grip.dispatchEvent(pointer('pointercancel', {}));
  expect(floating().classList.contains('note-float--moving')).toBe(false);
});

test('a smaller window keeps the panel inside it, and the window flushes the typing before it goes', async () => {
  const { openProjectNote } = await load();
  await openProjectNote(project);
  const panel = panelAt(0);
  window.dispatchEvent(new Event('resize'));
  expect(floating().style.width).not.toBe('');
  localStorage.setItem('notePanelBounds', JSON.stringify({ x: 5, y: 6, width: 400, height: 300 }));
  window.dispatchEvent(new Event('resize'));
  expect(floating().style.left).toBe('5px');
  localStorage.setItem('notePanelBounds', '{not json');
  window.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new Event('beforeunload'));
  expect(panel.flush).toHaveBeenCalledTimes(1);
  await unchecked<() => Promise<void>>(panel.options.onClose)();
  window.dispatchEvent(new Event('resize'));
  window.dispatchEvent(new Event('beforeunload'));
  expect(panel.flush).toHaveBeenCalledTimes(2);
});

test('the note window shows the note, keeps its editor across the redraws, and says when it could not be read', async () => {
  const { renderNoteWindow } = await load();
  const body = document.createElement('div');
  document.body.appendChild(body);
  renderNoteWindow(project, body);
  await tick();
  const panel = panelAt(0);
  expect(panel.open).toHaveBeenCalledWith('Shop · Note', '/p/note.md', 'hello', expect.anything());
  expect(panel.editorView?.focus).toHaveBeenCalled();
  expect(body.querySelector('.note-window-body')).not.toBeNull();
  const other = document.createElement('div');
  renderNoteWindow(project, other);
  expect(other.querySelector('.note-window-body')).not.toBeNull();
  renderNoteWindow(project, other);
  expect(panels).toHaveLength(1);
  window.dispatchEvent(new Event('beforeunload'));
  expect(panel.flush).toHaveBeenCalledTimes(1);
});

test('the note window shows an error line when the note cannot be made, and a preview is not focused', async () => {
  const { renderNoteWindow } = await load();
  api.createProjectFile.mockResolvedValueOnce({ ok: false, error: 'no folder' });
  const body = document.createElement('div');
  renderNoteWindow(project, body);
  await tick();
  expect(body.querySelector('.note-window-error')?.textContent).toBe('no folder');
  expect(panelAt(0).open).not.toHaveBeenCalled();
  const preview = document.createElement('div');
  const { renderNoteWindow: again } = await load();
  const { page } = await import('./page');
  const originalNew = page.newViewerPanel;
  page.newViewerPanel = (host, options) => {
    const panel = unchecked<Fake>(originalNew(host, options));
    panel.previewMode = true;
    return panel;
  };
  again({ id: 'p9', name: 'Preview' }, preview);
  await tick();
  expect(panelAt(-1).editorView?.focus).not.toHaveBeenCalled();
});
