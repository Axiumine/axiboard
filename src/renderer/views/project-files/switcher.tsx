// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Switcher of a project's Files tab, as WebStorm's: with Ctrl held, Tab goes down the open files, the ones used last first
// (Shift+Tab goes up, and so do the arrows); letting Ctrl go opens the file chosen, Escape leaves the one shown. Ctrl on macOS
// too, where Cmd+Tab is the system's.
import { maybe } from '../../../common/maybe';
import { mountIsland, unmountIsland } from '../../app/mount';
import { fileIconHtml } from '../../ui/file-icons';
import { placeOverlay } from '../../ui/overlay-target';
import { projectViewerEl } from '../project-page/shell-state';
import { projectHelpers } from '../projects/helpers-island';
import { editorFileName } from '../viewer/editor-tabs';
import type { ProjectEditor } from './files-tab-state';
import { projectEditors } from './files-tab';
import { Html } from './HtmlNodes';

type Tab = ProjectEditor['tabs']['tabs'][number];
interface Open {
  overlay: HTMLElement;
  editor: ProjectEditor;
  files: Tab[];
  selected: number;
}

let shown: Open | null = null;

function SwitcherRows({ files, selected, onPick }: Readonly<{ files: Tab[]; selected: number; onPick: (index: number) => void }>) {
  return (
    <div className="quick-open" role="dialog" aria-label="Open files">
      <div className="quick-open-list" role="listbox" aria-label="Open files">
        {files.map((tab, i) => (
          <div
            key={tab.path}
            className={`cmdp-row${i === selected ? ' selected' : ''}`}
            role="option"
            aria-selected={i === selected}
            title={tab.path}
            onMouseDown={(e) => {
              e.preventDefault();
              onPick(i);
            }}
          >
            <div className="cmdp-row-top">
              <Html html={fileIconHtml(editorFileName(tab.path))} />
              <span className="cmdp-cmd">{editorFileName(tab.path)}</span>
              <span className="cmdp-desc">{tab.data.rel ?? tab.path}</span>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}

function draw(open: Open): void {
  mountIsland(
    open.overlay,
    <SwitcherRows
      files={open.files}
      selected={open.selected}
      onPick={(index) => {
        open.selected = index;
        finish(true);
      }}
    />,
    { sync: true },
  );
  open.overlay.querySelector('.cmdp-row.selected')?.scrollIntoView({ block: 'nearest' });
}

/** Close it; with `go`, on the file chosen. */
function finish(go: boolean): void {
  if (!shown) return;
  const { overlay, editor, files, selected } = shown;
  shown = null;
  unmountIsland(overlay, { sync: true });
  overlay.remove();
  const tab = maybe(files[selected]);
  if (!go || !tab || tab === editor.tabs.active) return;
  void editor.tabs.select(tab).then(() => {
    editor.panel?.editorView?.focus();
  });
}

function step(open: Open, by: number): void {
  open.selected = (open.selected + by + open.files.length) % open.files.length;
  draw(open);
}

/** The editor of the Files tab on screen, when the keys are its own: a terminal keeps its Ctrl+Tab. */
function editorOnScreen(target: EventTarget | null): ProjectEditor | null {
  const body = projectViewerEl()?.querySelector<HTMLElement>('.ws-body--files');
  const project = projectHelpers().selectedProject();
  if (!body?.offsetParent || !project) return null;
  if (target instanceof Element && target !== document.body && !body.contains(target)) return null;
  return projectEditors.get(project.id) ?? null;
}

function start(e: KeyboardEvent): boolean {
  const editor = editorOnScreen(e.target);
  const files = [...(editor?.tabs.tabs ?? [])].sort((a, b) => b.used - a.used);
  if (!editor || files.length < 2) return false;
  const overlay = document.createElement('div');
  overlay.className = 'quick-open-overlay';
  shown = { overlay: placeOverlay(overlay), editor, files, selected: 0 };
  step(shown, e.shiftKey ? -1 : 1);
  return true;
}

function onOpenKey(open: Open, e: KeyboardEvent): boolean {
  if (e.key === 'Tab') step(open, e.shiftKey ? -1 : 1);
  else if (e.key === 'ArrowDown') step(open, 1);
  else if (e.key === 'ArrowUp') step(open, -1);
  else if (e.key === 'Enter') finish(true);
  else if (e.key === 'Escape') finish(false);
  else return false;
  return true;
}

/** Ctrl+Tab, and the keys while it is open. */
export function onSwitcherKeydown(e: KeyboardEvent): boolean {
  const isStart = e.key === 'Tab' && e.ctrlKey && !e.metaKey && !e.altKey;
  const taken = shown ? onOpenKey(shown, e) : isStart && start(e);
  if (taken) {
    e.preventDefault();
    e.stopPropagation();
  }
  return taken;
}

/** Ctrl let go: the file chosen opens. */
export function onSwitcherKeyup(e: KeyboardEvent): void {
  if (e.key === 'Control') finish(true);
}

/** The window lost the focus, and with it the keyup of Ctrl. */
export function closeSwitcher(): void {
  finish(false);
}
