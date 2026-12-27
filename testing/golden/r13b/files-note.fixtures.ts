// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scenarios of the project's note panel, part of files.fixtures.ts.

import type { Scenario } from './files-page';
import { element } from '../read';

// --- the project note panel ---

const project = { id: 'p1', name: 'Demo shop' };

const NOTE_API = (extra: Record<string, unknown> = {}): Record<string, unknown> => ({
  focusProjectWindow: () => Promise.resolve(false),
  createProjectFile: (id: string) => Promise.resolve({ ok: true, filePath: `/work/demo/${id}/note.md` }),
  readFileForPanel: () => Promise.resolve({ ok: true, content: '# Notes\n', mtime: 3 }),
  saveFileForPanel: () => Promise.resolve({ ok: true }),
  openProjectWindow: () => Promise.resolve(),
  ...extra,
});

export const NOTE_SCENARIOS: Record<string, () => Scenario> = {
  'open-first-time': () => ({
    results: NOTE_API(),
    run: async (d) => {
      await d.call('openProjectNote', project);
      d.snap('the panel opens in the bottom right corner');
      await d.call('openProjectNote', project);
      d.snap('opened again: the editor is focused');
      await d.call('openProjectNote', null);
      d.snap('no project, nothing');
    },
  }),
  'open-where-it-was-left': () => ({
    results: NOTE_API(),
    localStorage: { notePanelBounds: JSON.stringify({ x: 100, y: 50, width: 500, height: 300 }) },
    run: async (d) => {
      await d.call('openProjectNote', project);
      d.snap('saved bounds');
    },
  }),
  'saved-bounds-fit-the-window': () => ({
    results: NOTE_API(),
    localStorage: { notePanelBounds: JSON.stringify({ x: 5000, y: -20, width: 10, height: 99999 }) },
    run: async (d) => {
      await d.call('openProjectNote', project);
      d.snap('too big and out of the window: made to fit');
      d.evalPage('window.innerWidth = 400; window.innerHeight = 300');
      await d.windowEvent('resize');
      d.snap('a smaller window keeps the panel inside');
    },
  }),
  'broken-bounds-in-storage': () => ({
    results: NOTE_API(),
    localStorage: { notePanelBounds: 'not json' },
    run: async (d) => {
      await d.call('openProjectNote', project);
      d.snap('default place');
    },
  }),
  'preview-mode': () => ({
    results: NOTE_API(),
    run: async (d) => {
      d.evalPage('window.__preview = true');
      await d.call('openProjectNote', project);
      d.snap('a note shown as a preview is not focused');
    },
  }),
  'note-window-elsewhere': () => ({
    results: NOTE_API({ focusProjectWindow: () => Promise.resolve(true) }),
    run: async (d) => {
      await d.call('openProjectNote', project);
      d.snap('its window is brought forward, no panel');
      d.setResult('focusProjectWindow', () => Promise.reject(new Error('gone')));
      await d.call('openProjectNote', project);
      d.snap('a failing lookup opens the panel');
    },
  }),
  'read-errors': () => ({
    results: NOTE_API({ createProjectFile: () => Promise.resolve({ ok: false, error: 'No folder' }) }),
    run: async (d) => {
      await d.call('openProjectNote', project);
      d.snap('cannot create note.md');
      d.setResult('createProjectFile', () => Promise.resolve({ ok: false }));
      await d.call('openProjectNote', project);
      d.snap('cannot create, no reason');
      d.setResult('createProjectFile', () => Promise.reject(new Error('Disk error')));
      await d.call('openProjectNote', project);
      d.snap('create throws');
      d.setResult('createProjectFile', () => Promise.resolve({ ok: true, filePath: '/work/demo/p1/note.md' }));
      d.setResult('readFileForPanel', () => Promise.resolve({ ok: false, error: 'Unreadable' }));
      await d.call('openProjectNote', project);
      d.snap('cannot read note.md');
      d.setResult('readFileForPanel', () => Promise.resolve({ ok: false }));
      await d.call('openProjectNote', project);
      d.snap('cannot read, no reason');
      d.setResult('readFileForPanel', () => Promise.reject(new Error('Read failed')));
      await d.call('openProjectNote', project);
      d.snap('read throws');
    },
  }),
  save: () => ({
    results: NOTE_API(),
    run: async (d) => {
      await d.call('openProjectNote', project);
      d.evalPage("window.__result = null; window.__panels[0].options.onSave('/work/demo/p1/note.md', 'hello', { x: 1 }).then(r => { window.__result = r; })");
      await d.tick(0);
      d.record('saved', d.evalPage('window.__result'));
      d.snap('saved through the file panel call');
      d.setResult('saveFileForPanel', () => Promise.resolve({ ok: false, error: 'Read only' }));
      d.evalPage("window.__panels[0].options.onSave('/work/demo/p1/note.md', 'hello', {}).then(r => { window.__result = r; })");
      await d.tick(0);
      d.record('refused', d.evalPage('window.__result'));
      d.setResult('saveFileForPanel', () => Promise.resolve(null));
      d.evalPage("window.__panels[0].options.onSave('/work/demo/p1/note.md', 'hello', {}).then(r => { window.__result = r; })");
      await d.tick(0);
      d.record('no answer', d.evalPage('window.__result'));
      d.setResult('saveFileForPanel', () => Promise.reject(new Error('')));
      d.evalPage("window.__panels[0].options.onSave('/work/demo/p1/note.md', 'hello', {}).then(r => { window.__result = r; })");
      await d.tick(0);
      d.snap('errors are alerted');
    },
  }),
  'close-and-reopen': () => ({
    results: NOTE_API(),
    run: async (d) => {
      await d.call('openProjectNote', project);
      d.evalPage('window.__panels[0].options.onClose()');
      await d.tick(0);
      d.snap('closed: saved, hidden, bounds kept');
      d.evalPage('window.__panels[0].options.onClose()');
      await d.tick(0);
      d.snap('closing a closed panel does nothing');
      await d.call('openProjectNote', project);
      d.snap('opens again where it was');
      d.evalPage('window.__panels[0].options.onClose()');
      await d.tick(0);
      d.snap('the close button');
    },
  }),
  'pop-out': () => ({
    results: NOTE_API(),
    run: async (d) => {
      await d.call('openProjectNote', project);
      d.evalPage('window.__panels[0].options.onPopOut()');
      await d.tick(0);
      d.snap('moved to a window of its own');
    },
  }),
  'move-and-resize': () => ({
    results: NOTE_API(),
    run: async (d) => {
      await d.call('openProjectNote', project);
      const press = async (selector: string, x: number, y: number, button = 0): Promise<void> => {
        await d.env.run((win) => {
          const el = element(win.document.querySelector(selector));
          el.setPointerCapture = () => {
            /* jsdom has no pointer capture */
          };
          const event = new win.MouseEvent('pointerdown', { bubbles: true, cancelable: true, button, clientX: x, clientY: y });
          Object.defineProperty(event, 'pointerId', { value: 1 });
          el.dispatchEvent(event);
        });
      };
      const pointer = async (selector: string, type: string, x: number, y: number): Promise<void> => {
        await d.env.run((win) => {
          const el = element(win.document.querySelector(selector));
          el.dispatchEvent(new win.MouseEvent(type, { bubbles: true, cancelable: true, clientX: x, clientY: y, buttons: type === 'pointermove' ? 1 : 0 }));
        });
      };
      await press('.note-float-bar', 10, 10);
      d.snap('dragging the bar');
      await pointer('.note-float-bar', 'pointermove', 60, 40);
      d.snap('moved');
      await pointer('.note-float-bar', 'pointerup', 60, 40);
      d.snap('released: the place is saved');
      await press('.note-float-resize', 10, 10);
      await pointer('.note-float-resize', 'pointermove', 40, 30);
      await pointer('.note-float-resize', 'pointercancel', 40, 30);
      d.snap('resized, then cancelled');
      await press('.note-float-bar', 10, 10, 2);
      d.snap('a right button does not drag');
    },
  }),
  'unload-flushes': () => ({
    results: NOTE_API(),
    run: async (d) => {
      await d.call('openProjectNote', project);
      await d.windowEvent('beforeunload');
      d.snap('typing in the last second is written out');
      d.evalPage('window.__panels[0].options.onClose()');
      await d.tick(0);
      d.snap('closed');
      await d.windowEvent('beforeunload');
      d.snap('nothing open: nothing to write');
    },
  }),
  'note-window': () => ({
    results: NOTE_API(),
    run: async (d) => {
      d.evalPage("window.__body = document.createElement('div'); window.__body.id = 'note-window-body'; document.body.appendChild(window.__body)");
      await d.call('renderNoteWindow', project, d.evalPage('window.__body'));
      d.snap('the window body holds the editor');
      await d.call('renderNoteWindow', project, d.evalPage('window.__body'));
      d.snap('a re-render keeps the editor');
      d.evalPage("window.__body2 = document.createElement('div'); window.__body2.id = 'note-window-body-2'; document.body.appendChild(window.__body2)");
      await d.call('renderNoteWindow', project, d.evalPage('window.__body2'));
      d.snap('a new body takes the same editor');
      await d.call('renderNoteWindow', { id: 'p2', name: 'Blog' }, d.evalPage('window.__body2'));
      d.snap('another project, a new editor');
      await d.windowEvent('beforeunload');
      d.snap('beforeunload flushes the window editor');
    },
  }),
  'note-window-error': () => ({
    results: NOTE_API({ createProjectFile: () => Promise.resolve({ ok: false, error: 'No folder' }) }),
    run: async (d) => {
      d.evalPage("window.__body = document.createElement('div'); window.__body.id = 'note-window-body'; document.body.appendChild(window.__body)");
      await d.call('renderNoteWindow', project, d.evalPage('window.__body'));
      d.snap('an error in the window');
    },
  }),
  'linked-file-opens-in-a-window': () => ({
    results: NOTE_API(),
    run: async (d) => {
      await d.call('openProjectNote', project);
      d.evalPage("window.__panels[0].options.openLinked('/work/demo/p1/other.md')");
      await d.tick(0);
      d.snap('a linked file opens in a window of its own');
    },
  }),
};
