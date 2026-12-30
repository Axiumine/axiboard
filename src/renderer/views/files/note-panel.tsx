// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's notes pad: note.md in the project folder, made the first time it
// is opened (the Note button in a project's header and the Note row of its
// menu). Was note-panel.js.
//
// It opens in a panel floating over the app, moved by its bar and resized
// from its corner, which opens again where it was left and at the size it
// had. Its pop-out button moves it to a window of its own (main.js
// openProjectWindow, tab 'note'), where the same editor fills the window.
// The editor is the file editor's (ViewerPanel), with the same buttons; the
// note saves itself a second after the typing stops, and Save or Cmd/Ctrl+S
// still save at once.
//
// Each project has its own floating note, which shows only while that project
// is the one in front (showNotesOf, told by app/nav/note-project.ts). Depends
// on the viewer (ViewerPanel, read when called, page.ts).
import type { PointerEvent as ReactPointerEvent, ReactElement } from 'react';
import { createPortal } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { openFileInWindow } from './files-view';
import { page } from './page';
import type { FilePanel, PanelOptions } from './page';
import { followPointer } from '../../ui/follow-pointer';
import { alertOnTarget, pageBody } from '../../ui/overlay-target';
import { listenOnBothWindows } from '../sidebar/owner-document';
import { elementOf } from '../../ui/event-target';
import type { FileReadAnswer } from '../../../common/ipc/types';

const NOTE_FILE = 'note.md';
const NOTE_AUTOSAVE_MS = 1000;
const NOTE_BOUNDS_KEY = 'notePanelBounds';
const NOTE_MIN_SIZE = { width: 320, height: 220 };
const NOTE_DEFAULT_SIZE = { width: 480, height: 440 };
// Room kept at the bottom for the status bar when the panel is first placed.
const NOTE_BOTTOM_GAP = 40;

/** A project as the note needs it. */
export interface NoteProject {
  id: string | number;
  name: string;
}

interface Bounds {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The floating panel. */
interface FloatingNote {
  el: HTMLElement;
  /** What the panel's element shows: drawn by setNoteUi. */
  ui: NoteUi;
  /** Draw the panel's element and its parts as `ui` says, before returning. */
  draw(): void;
  host: HTMLElement;
  panel: FilePanel;
  /** Whose note it is. */
  projectId: string | number;
  /** Opened and not closed: it shows while its project is in front. */
  open: boolean;
  request: number;
}

/** The floating panel's own state: shown or not, its name, being moved. */
interface NoteUi {
  hidden: boolean;
  label: string | null;
  moving: boolean;
}

/** Change what the panel shows, and draw it. */
function setNoteUi(note: FloatingNote, change: Partial<NoteUi>): void {
  note.ui = { ...note.ui, ...change };
  note.draw();
}

/** The editor of a note window. */
interface WindowNote {
  host: HTMLElement;
  panel: FilePanel;
  projectId: string | number;
}

type NoteRead = { ok: true; filePath: string; content: string; read: unknown } | { ok: false; error: string };

const notePanels = new Map<string, FloatingNote>();
/** The project the window has in front: unknown until the window says, and then every open note shows. */
let front: string | null | undefined;
let goToProject: (projectId: string) => void = () => {};
let noteWindowEditor: WindowNote | null = null;

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : '');

/** The options of a note's editor; the same editor as the Files tab, which saves by itself. */
function noteEditorOptions(extra: PanelOptions = {}): PanelOptions {
  return {
    copyPath: true,
    copyContent: true,
    language: 'auto',
    storageKey: 'notePreviewMode',
    autosaveMs: NOTE_AUTOSAVE_MS,
    onSave: saveProjectNote,
    // This editor stays the note's: a linked file opens in a window of its own.
    openLinked: (filePath) => openFileInWindow(filePath),
    ...extra,
  };
}

/** What the note's editor is told of a save: whether it was made, and for a file that changed on disk, so that it asks. */
type NoteSaved = { ok: boolean; code?: string; error?: string; version?: string };
type SaveAnswer = { ok?: boolean; error?: string; code?: string; version?: string };

/** What an answer of the main process to a save means for the note's editor. */
function noteSaved(result: SaveAnswer | null | undefined): NoteSaved {
  // The file was written by something else meanwhile: the editor asks what to do (Reload, Keep Mine, Compare).
  if (result?.code === 'CHANGED') return { ok: false, code: 'CHANGED', ...(result.error ? { error: result.error } : {}) };
  if (!result || result.error || result.ok === false) {
    alertOnTarget(result?.error || 'Could not save the note.');
    return { ok: false };
  }
  // The version of what was written is the one the next save is held to.
  return result.version ? { ok: true, version: result.version } : { ok: true };
}

async function saveProjectNote(filePath: string, content: string, options?: { create?: boolean; expectedVersion?: string }): Promise<NoteSaved> {
  let result: SaveAnswer | null | undefined;
  try {
    result = await window.api.saveFileForPanel(filePath, content, options);
  } catch (err) {
    result = { ok: false, error: errorMessage(err) };
  }
  return noteSaved(result);
}

/** note.md of the project, made when it is not there yet: its path, or why it could not be made. */
async function createNoteFile(project: NoteProject): Promise<{ filePath: string } | { error: string }> {
  let created: { ok?: boolean; filePath?: string; error?: string } | null | undefined;
  try {
    created = await window.api.createProjectFile(project.id, NOTE_FILE);
  } catch (err) {
    created = { error: errorMessage(err) };
  }
  if (!created?.ok || !created.filePath) return { error: created?.error || 'Could not create note.md.' };
  return { filePath: created.filePath };
}

/** The project's note: its path, its text and how to show it. */
async function readProjectNote(project: NoteProject): Promise<NoteRead> {
  const made = await createNoteFile(project);
  if ('error' in made) return { ok: false, error: made.error };
  let read: FileReadAnswer | null | undefined;
  try {
    read = await window.api.readFileForPanel(made.filePath);
  } catch (err) {
    read = { ok: false, error: errorMessage(err) };
  }
  if (!read?.ok) return { ok: false, error: read?.error || 'Could not read note.md.' };
  return { ok: true, filePath: made.filePath, content: typeof read.content === 'string' ? read.content : '', read };
}

function noteTitle(project: NoteProject): string {
  return `${project.name} · Note`;
}

// --- The floating panel ---

function readNoteBounds(): Bounds | null {
  try {
    const saved = JSON.parse(localStorage.getItem(NOTE_BOUNDS_KEY) || 'null') as Bounds | null;
    if (saved && (['x', 'y', 'width', 'height'] as const).every((k) => Number.isFinite(saved[k]))) return saved;
  } catch {
    /* an unreadable saved place is a missing one */
  }
  return null;
}

function saveNoteBounds(bounds: Bounds): void {
  try {
    localStorage.setItem(NOTE_BOUNDS_KEY, JSON.stringify(bounds));
  } catch {
    /* storage is not available */
  }
}

/** `bounds` made to fit the window: never smaller than the minimum, never past an edge. */
function fitNoteBounds(bounds: Bounds): Bounds {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const width = Math.round(Math.min(vw, Math.max(NOTE_MIN_SIZE.width, bounds.width)));
  const height = Math.round(Math.min(vh, Math.max(NOTE_MIN_SIZE.height, bounds.height)));
  const x = Math.round(Math.min(Math.max(0, bounds.x), Math.max(0, vw - width)));
  const y = Math.round(Math.min(Math.max(0, bounds.y), Math.max(0, vh - height)));
  return { x, y, width, height };
}

/** Where the panel opens: where it was left, or at first in the bottom right corner. */
function initialNoteBounds(): Bounds {
  const saved = readNoteBounds();
  if (saved) return fitNoteBounds(saved);
  const { width, height } = NOTE_DEFAULT_SIZE;
  return fitNoteBounds({ x: window.innerWidth - width - 24, y: window.innerHeight - height - NOTE_BOTTOM_GAP, width, height });
}

function placeNotePanel(note: FloatingNote, bounds: Bounds): void {
  const { el } = note;
  el.style.left = `${bounds.x}px`;
  el.style.top = `${bounds.y}px`;
  el.style.width = `${bounds.width}px`;
  el.style.height = `${bounds.height}px`;
}

function currentNoteBounds(note: FloatingNote): Bounds {
  const { el } = note;
  return { x: el.offsetLeft, y: el.offsetTop, width: el.offsetWidth, height: el.offsetHeight };
}

/** Moves or resizes the panel with the pointer pressed on `handle`, by what `move` makes of how far it went; then keeps where it ended up. */
function trackNotePointer(note: FloatingNote, event: PointerEvent, handle: HTMLElement, move: (start: Bounds, dx: number, dy: number) => Bounds): void {
  event.preventDefault();
  const start = currentNoteBounds(note);
  setNoteUi(note, { moving: true });
  followPointer(handle, event, {
    onMove: (dx, dy) => placeNotePanel(note, fitNoteBounds(move(start, dx, dy))),
    onEnd: () => {
      setNoteUi(note, { moving: false });
      saveNoteBounds(currentNoteBounds(note));
      note.panel.editorView?.requestMeasure();
    },
  });
}

/**
 * What the floating panel holds, rendered into its element: the slot the
 * viewer builds the editor in (it never moves, and React leaves what the
 * viewer puts in it alone) and the corner that resizes the panel.
 */
function NoteFloatParts({ onHost, onGripDown }: Readonly<{ onHost: (host: HTMLElement | null) => void; onGripDown: (event: ReactPointerEvent<HTMLDivElement>) => void }>): ReactElement {
  return (
    <>
      <div className="note-float-body" ref={onHost} />
      <div className="note-float-resize" title="Drag to resize" onPointerDown={onGripDown} />
    </>
  );
}

/** The editor of a note window: its slot, and the error when the note could not be read. */
function NoteWindowParts({ onHost, error }: Readonly<{ onHost: (host: HTMLElement | null) => void; error: string | null }>): ReactElement {
  return (
    <div className="note-window-body" ref={onHost}>
      {error !== null && <div className="note-window-error">{error}</div>}
    </div>
  );
}

/** Show the panel when it is open and its project is in front, hide it otherwise. */
function syncNote(note: FloatingNote): void {
  const hidden = !(note.open && (front === undefined || front === String(note.projectId)));
  if (hidden === note.ui.hidden) return;
  setNoteUi(note, { hidden });
  if (hidden) return;
  placeNotePanel(note, initialNoteBounds());
  note.panel.editorView?.requestMeasure();
}

/** The window has `projectId` in front (null: no project): its note shows, every other is hidden. */
export function showNotesOf(projectId: string | null): void {
  front = projectId;
  for (const note of notePanels.values()) syncNote(note);
}

/** How the window goes to a project, for a note asked while another one is in front. */
export function setNoteNavigator(go: (projectId: string) => void): void {
  goToProject = go;
}

/** The bar moves the panel, by its name and its path too; its buttons do not. */
function bindNoteBar(note: FloatingNote): void {
  const bar = note.panel.toolbar.el;
  bar.classList.add('note-float-bar');
  bar.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || elementOf(e.target)?.closest('button, input, a')) return;
    trackNotePointer(note, e, bar, (start, dx, dy) => ({ ...start, x: start.x + dx, y: start.y + dy }));
  });
}

/** The corner resizes the panel with the pointer. */
function resizeFromCorner(note: FloatingNote, e: ReactPointerEvent<HTMLDivElement>): void {
  if (e.button !== 0) return;
  // Growing stops at the window's edge rather than pushing the panel back.
  trackNotePointer(note, e.nativeEvent, e.currentTarget, (start, dx, dy) => ({
    ...start,
    width: Math.min(start.width + dx, window.innerWidth - start.x),
    height: Math.min(start.height + dy, window.innerHeight - start.y),
  }));
}

/** Keeps the panel in the window, and what is typed in it from being lost with the window. */
function followWindow(note: FloatingNote): void {
  // A smaller window keeps the panel inside it, without forgetting where it was put.
  listenOnBothWindows('window', 'resize', () => {
    if (!note.el.hidden) placeNotePanel(note, fitNoteBounds(readNoteBounds() || currentNoteBounds(note)));
  });
  // Typing in the last second before the window goes: write it out.
  window.addEventListener('beforeunload', () => {
    if (note.open) void note.panel.flush();
  });
}

/** The floating panel's element, drawn at once: it, the slot of its editor, and how to draw it again as `read` says. */
function drawNoteFloat(read: () => NoteUi, onGripDown: (event: ReactPointerEvent<HTMLDivElement>) => void): Pick<FloatingNote, 'el' | 'host' | 'draw'> {
  // The panel is drawn at the end of the page's body, through a portal (its root sits on an element outside the page).
  // Its place and size are written on its element as it is moved (placeNotePanel), never by React.
  const root = document.createElement('div');
  // What the refs found, read once it is drawn.
  const drawn: { el: HTMLElement | null; host: HTMLElement | null } = { el: null, host: null };
  const draw = (): void => {
    const ui = read();
    mountIsland(
      root,
      createPortal(
        <div
          className={ui.moving ? 'note-float note-float--moving' : 'note-float'}
          role="dialog"
          aria-label={ui.label ?? undefined}
          hidden={ui.hidden}
          ref={(node) => {
            if (node) drawn.el = node;
          }}
        >
          <NoteFloatParts
            onHost={(slot) => {
              if (slot) drawn.host = slot;
            }}
            onGripDown={onGripDown}
          />
        </div>,
        pageBody(),
      ),
      { sync: true },
    );
  };
  draw();
  const { el, host } = drawn;
  if (!el || !host) throw new Error('note panel: its body did not render');
  return { el, host, draw };
}

function ensureNotePanel(projectId: string | number): FloatingNote {
  const made = notePanels.get(String(projectId));
  if (made) return made;
  let ui: NoteUi = { hidden: true, label: null, moving: false };
  const { el, host, draw } = drawNoteFloat(
    () => ui,
    (e) => resizeFromCorner(note, e),
  );

  const panel = page.newViewerPanel(
    host,
    noteEditorOptions({
      onClose: () => closeProjectNote(note),
      onPopOut: () => popOutProjectNote(note),
    }),
  );
  const note: FloatingNote = {
    el,
    get ui() {
      return ui;
    },
    set ui(value: NoteUi) {
      ui = value;
    },
    draw,
    host,
    panel,
    projectId,
    open: false,
    request: 0,
  };
  notePanels.set(String(projectId), note);
  bindNoteBar(note);
  followWindow(note);
  return note;
}

/** Open the project's note in its floating panel, or bring its window forward when it has one. */
export async function openProjectNote(project: NoteProject | null | undefined): Promise<void> {
  if (!project) return;
  // Already in a window of its own: the same file edited in two places would fight.
  try {
    if (await window.api.focusProjectWindow(project.id, 'note')) return;
  } catch {
    /* no window to bring forward */
  }
  // Its panel shows only in its project: go there first.
  if (front !== undefined && front !== String(project.id)) goToProject(String(project.id));
  const np = ensureNotePanel(project.id);
  const request = ++np.request;
  if (np.open) {
    np.panel.editorView?.focus();
    return;
  }
  const note = await readProjectNote(project);
  if (request !== np.request) return;
  if (!note.ok) {
    alertOnTarget(note.error);
    return;
  }
  showInPanel(np, noteTitle(project), note);
}

/** The note that was read, in the project's floating panel. */
function showInPanel(np: FloatingNote, title: string, note: Extract<NoteRead, { ok: true }>): void {
  setNoteUi(np, { label: title });
  np.panel.open(title, note.filePath, note.content, note.read);
  np.open = true;
  syncNote(np);
  if (!np.panel.previewMode) np.panel.editorView?.focus();
}

/** Save what is typed and close the panel; it opens again where it is now. */
async function closeProjectNote(np: FloatingNote): Promise<void> {
  if (!np.open) return;
  np.request++;
  await np.panel.flush();
  if (!np.el.hidden) saveNoteBounds(currentNoteBounds(np));
  np.open = false;
  syncNote(np);
  np.panel.destroy();
}

/** Move the note to a window of its own. */
async function popOutProjectNote(np: FloatingNote): Promise<void> {
  if (!np.open) return;
  await closeProjectNote(np);
  void window.api.openProjectWindow(np.projectId, 'note');
}

// --- The note in a window of its own (PROJECT_WINDOW.tab === 'note') ---

/**
 * The window's body: the note's editor, filling it. Kept across the
 * re-renders every project change triggers, so typing is never lost.
 */
export function renderNoteWindow(project: NoteProject, body: HTMLElement): void {
  if (noteWindowEditor && noteWindowEditor.projectId === project.id) {
    if (noteWindowEditor.host.parentElement !== body) body.replaceChildren(noteWindowEditor.host);
    return;
  }
  // The editor's slot lives in a root of its own, apart from the page, and is put in the window's body: it is kept
  // across the body's re-renders, so what is typed stays. Only its error line is drawn again.
  const stage = document.createElement('div');
  const drawn: { host: HTMLElement | null } = { host: null };
  const draw = (error: string | null): void => {
    mountIsland(
      stage,
      <NoteWindowParts
        onHost={(slot) => {
          if (slot) drawn.host = slot;
        }}
        error={error}
      />,
      { sync: true },
    );
  };
  draw(null);
  const slot = drawn.host;
  if (!slot) throw new Error('note window: its body did not render');
  const panel = page.newViewerPanel(slot, noteEditorOptions());
  noteWindowEditor = { host: slot, panel, projectId: project.id };
  body.replaceChildren(slot);
  window.addEventListener('beforeunload', () => void panel.flush());
  void readProjectNote(project).then((note) => {
    if (!note.ok) {
      draw(note.error);
      return;
    }
    panel.open(noteTitle(project), note.filePath, note.content, note.read);
    if (!panel.previewMode) panel.editorView?.focus();
  });
}
