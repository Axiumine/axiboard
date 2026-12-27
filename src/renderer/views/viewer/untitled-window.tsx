// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new untitled file in a window of its own (file-window.html?untitled=<name>,
// src/main/app/untitled-window.ts): the app's editor with a text that is in no
// file, and of which no copy is kept. Save asks where (the system's dialog, in
// the main process); then `onSaved` shows the file in its place. As the window
// closes with text in it, the question every editor of the app asks.
import { mountIsland, unmountIsland } from '../../app/mount';
import { registerKeys } from '../../app/keymap/keymap';
import { CodeEditor } from '../../editor/CodeEditor';
import { editor } from '../../editor/factories';
import { alertOnTarget } from '../../ui/overlay-target';
import type { EditorView } from '@codemirror/view';
import { createViewerToolbar } from './viewer-toolbar';
import { platformIsMac } from '../../terminal/platform';
import { readViewerFontStep } from './viewer-panel';
import { present } from '../../../common/present';

/** A place in the text, 1-based. */
export interface TextPlace {
  line: number;
  column: number;
}

type OnSaved = (filePath: string, at: TextPlace) => void;

function cursorOf(view: EditorView): TextPlace {
  const { head } = view.state.selection.main;
  const line = view.state.doc.lineAt(head);
  return { line: line.number, column: head - line.from + 1 };
}

/** Cmd+S, or Ctrl+S off the Mac, that the editor did not take as its own (cm-save). */
function isSaveKey(event: KeyboardEvent): boolean {
  const mod = platformIsMac() ? event.metaKey : event.ctrlKey;
  return event.key === 's' && mod && !event.shiftKey && !event.altKey && !event.defaultPrevented;
}

class UntitledEditor {
  private readonly toolbar = createViewerToolbar({ copyContent: true, find: true, save: true });
  private view: EditorView | null = null;
  private dirty = false;
  private saving = false;
  private stops: (() => void)[] = [];
  private readonly host: HTMLElement;
  private readonly name: string;
  private readonly onSaved: OnSaved;

  constructor(host: HTMLElement, name: string, onSaved: OnSaved) {
    this.host = host;
    this.name = name;
    this.onSaved = onSaved;
  }

  private text(): string {
    return editor.getText(this.view);
  }

  private changed(): void {
    const dirty = this.text() !== '';
    if (dirty === this.dirty) return;
    this.dirty = dirty;
    this.toolbar.setDirty(dirty);
    window.api.setUntitledDirty(dirty);
  }

  /** The Save dialog, one at a time: where the text went, or null when it is in no file yet. */
  private async write(): Promise<string | null> {
    if (this.saving) return null;
    this.saving = true;
    const saved = await window.api.saveUntitledFile(this.text()).finally(() => {
      this.saving = false;
    });
    if ('error' in saved) alertOnTarget(saved.error);
    return 'filePath' in saved ? saved.filePath : null;
  }

  private readonly save = (): void => {
    void this.write().then((filePath) => {
      if (filePath) this.leave(filePath);
    });
  };

  /** The window is the file's: its editor takes the place of this one. */
  private leave(filePath: string): void {
    const at = cursorOf(present(this.view, 'editor'));
    for (const stop of this.stops) stop();
    unmountIsland(this.host, { sync: true });
    this.toolbar.el.remove();
    this.onSaved(filePath, at);
  }

  private async askAndClose(): Promise<void> {
    const choice = await window.api.confirmUnsavedChanges(this.name);
    window.api.answerUntitledClose(choice === 'discard' || (choice === 'save' && (await this.write()) !== null));
  }

  private bindToolbar(): void {
    const { saveBtn, findBtn, copyContentBtn } = this.toolbar;
    saveBtn?.addEventListener('click', this.save);
    findBtn?.addEventListener('click', () => {
      editor.openSearch(present(this.view, 'editor'));
    });
    copyContentBtn?.addEventListener('click', () => {
      void window.api.writeClipboard(this.text());
      this.toolbar.flashCopyContent();
    });
  }

  start(): Element | null {
    this.toolbar.setTitle(this.name);
    this.bindToolbar();
    this.stops = [
      registerKeys({
        id: 'untitled-save',
        target: 'document',
        phase: 'bubble',
        windows: 'this',
        handler: (event) => {
          if (isSaveKey(event)) this.save();
        },
      }),
      window.api.onUntitledCloseAsked(() => {
        // At once, before the user is asked: a page that does not say it got the question is not waited for (main, untitled-window.ts).
        window.api.acknowledgeUntitledClose();
        void this.askAndClose();
      }),
    ];
    this.host.style.setProperty('--viewer-font-step', String(readViewerFontStep()));
    mountIsland(
      this.host,
      <CodeEditor
        className="viewer-panel-editor"
        doc=""
        filename={`${this.name}.md`}
        wrap
        onChange={() => {
          this.changed();
        }}
        onSave={this.save}
        onReady={(view) => {
          this.view = view;
          view.focus();
        }}
      />,
      { sync: true },
    );
    this.host.insertBefore(this.toolbar.el, this.host.firstChild);
    return this.toolbar.el.querySelector('.viewer-toolbar-controls');
  }
}

/** The window of the untitled file `name`, in `host`; `onSaved` takes the host over. Returns the toolbar's row of buttons. */
export function startUntitledWindow(host: HTMLElement, name: string, onSaved: OnSaved): Element | null {
  return new UntitledEditor(host, name, onSaved).start();
}
