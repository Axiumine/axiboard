// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Files dropped on the sidebar (R21) ---
// Dragging a file from outside the app over the sidebar, on any tab, turns it
// into a drop zone of two halves: the upper one opens the file here, in the
// Files tab's editor; the lower one opens it in a window of its own. Either
// way the file joins the Files tab's list (views/files openDroppedFiles).
// Drags inside the app (a pinned file being moved, a session) carry no files
// and are left alone. A project's window has no sidebar, so no drop zone.
// The zone (#sidebar-drop-overlay, the last child of #sidebar) is React; the
// sidebar's drag events are heard on #sidebar itself, wherever it is, and the
// ones that end a drag on both windows (useGlobalEvent).
import { Fragment, useLayoutEffect, useState } from 'react';
import type { Dispatch, SetStateAction } from 'react';
import { createPortal, flushSync } from 'react-dom';
import { mountIsland } from '../../app/mount';
import { projectWindow } from '../../app/shell/window-mode';
import { openDroppedFiles } from '../files/files-view';
import { svgElements } from '../../ui/Icon';
import { useGlobalEvent } from './owner-document';

type DropTarget = 'here' | 'window';

const HERE_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="18" height="18" rx="2"/><path d="M9 3v18"/></svg>';
const WINDOW_ICON = '<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M14 3h7v7"/><path d="M21 3l-9 9"/><path d="M19 14v5a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2h5"/></svg>';

const HALVES: { drop: DropTarget; icon: string; title: string; hint: string }[] = [
  { drop: 'here', icon: HERE_ICON, title: 'Open here', hint: "In the Files tab's editor" },
  { drop: 'window', icon: WINDOW_ICON, title: 'Open in new window', hint: 'An editor of its own' },
];

interface ZoneState {
  hidden: boolean;
  over: DropTarget | null;
  /** The sidebar's box when last shown (kept once hidden, as the legacy style was). */
  box: { left: number; top: number; width: number; height: number } | null;
}

const isFileDrag = (e: DragEvent) => Array.from(e.dataTransfer?.types || []).includes('Files');

/** Not on the column of a compact sidebar, which has no room to say what a drop does; on a list open from it, yes. */
const canDrop = (sidebar: HTMLElement) => !sidebar.classList.contains('collapsed') || sidebar.classList.contains('peeking');

/** The drop zone's state outside React: how deep the drag is in the sidebar, and what shows. */
function dropZone(sidebar: HTMLElement, setState: Dispatch<SetStateAction<ZoneState>>) {
  let depth = 0;
  let shown = false;
  const targetAt = (e: DragEvent): DropTarget => {
    const rect = sidebar.getBoundingClientRect();
    return e.clientY < rect.top + rect.height / 2 ? 'here' : 'window';
  };
  const show = (target: DropTarget) => {
    // Fixed over the sidebar's box, so the sidebar's own layout is untouched.
    const rect = sidebar.getBoundingClientRect();
    shown = true;
    flushSync(() => setState({ hidden: false, over: target, box: { left: rect.left, top: rect.top, width: rect.width, height: rect.height } }));
  };
  const hide = () => {
    depth = 0;
    shown = false;
    flushSync(() => setState((now) => ({ ...now, hidden: true, over: null })));
  };
  const enter = () => {
    depth++;
  };
  const leave = () => {
    depth = Math.max(0, depth - 1);
    if (!depth) hide();
  };
  const hideIfShown = () => {
    if (shown) hide();
  };
  return { targetAt, show, hide, enter, leave, hideIfShown };
}

type DropZone = ReturnType<typeof dropZone>;

/** The paths of the files dropped; a file with none is left out. */
function droppedPaths(e: DragEvent): string[] {
  return Array.from(e.dataTransfer?.files || [])
    .map((file) => {
      try {
        return window.api.getPathForFile(file);
      } catch {
        return '';
      }
    })
    .filter(Boolean);
}

/** The sidebar's own drag events; returns the removal. */
function listenForFileDrags(sidebar: HTMLElement, zone: DropZone): () => void {
  const enter = (e: DragEvent) => {
    if (!isFileDrag(e) || !canDrop(sidebar)) return;
    e.preventDefault();
    zone.enter();
    zone.show(zone.targetAt(e));
  };
  const over = (e: DragEvent) => {
    if (!isFileDrag(e) || !canDrop(sidebar)) return;
    e.preventDefault();
    if (e.dataTransfer) e.dataTransfer.dropEffect = 'copy';
    zone.show(zone.targetAt(e));
  };
  const leave = (e: DragEvent) => {
    if (!isFileDrag(e)) return;
    zone.leave();
  };
  const drop = (e: DragEvent) => {
    if (!isFileDrag(e)) return;
    e.preventDefault();
    e.stopPropagation();
    const target = zone.targetAt(e);
    zone.hide();
    if (!canDrop(sidebar)) return;
    void openDroppedFiles(droppedPaths(e), target);
  };
  sidebar.addEventListener('dragenter', enter);
  sidebar.addEventListener('dragover', over);
  sidebar.addEventListener('dragleave', leave);
  sidebar.addEventListener('drop', drop);
  return () => {
    sidebar.removeEventListener('dragenter', enter);
    sidebar.removeEventListener('dragover', over);
    sidebar.removeEventListener('dragleave', leave);
    sidebar.removeEventListener('drop', drop);
  };
}

/** One half of the zone, with the blank text of index.html's markup. */
function DropHalf({ half, over }: Readonly<{ half: (typeof HALVES)[number]; over: DropTarget | null }>) {
  return (
    <div className={over === half.drop ? 'sidebar-drop-half is-over' : 'sidebar-drop-half'} data-drop={half.drop}>
      {'\n        '}
      {svgElements(half.icon)}
      {'\n        '}
      <span className="sidebar-drop-title">{half.title}</span>
      {'\n        '}
      <span className="sidebar-drop-hint">{half.hint}</span>
      {'\n      '}
    </div>
  );
}

export function SidebarFileDrop({ sidebar }: { sidebar: HTMLElement }) {
  const [state, setState] = useState<ZoneState>({ hidden: true, over: null, box: null });
  // The sidebar element is the same for the page's life.
  const [zone] = useState(() => dropZone(sidebar, setState));

  useLayoutEffect(() => listenForFileDrags(sidebar, zone), [sidebar, zone]);

  // A drag that ends elsewhere, or is cancelled, takes the drop zone with it.
  useGlobalEvent('window', 'dragend', zone.hide);
  useGlobalEvent('window', 'blur', zone.hideIfShown);
  useGlobalEvent('document', 'drop', zone.hideIfShown);

  const style = state.box ? { left: `${state.box.left}px`, top: `${state.box.top}px`, width: `${state.box.width}px`, height: `${state.box.height}px` } : undefined;
  // The same nodes index.html's markup had, the blank text between them included (a page's
  // textContent reads them): the zone ends #sidebar, before the line break that closes it.
  return createPortal(
    <>
      <div id="sidebar-drop-overlay" hidden={state.hidden} style={style}>
        {HALVES.map((half) => (
          <Fragment key={half.drop}>
            {'\n      '}
            <DropHalf half={half} over={state.over} />
          </Fragment>
        ))}
        {'\n    '}
      </div>
      {'\n  '}
    </>,
    sidebar,
  );
}

/** What files-drop.js did as it ran: the drop zone over the sidebar (not in a project's window). */
export function startSidebarFileDrop(): boolean {
  if (projectWindow()) return false;
  const sidebar = document.getElementById('sidebar');
  if (!sidebar) return false;
  mountIsland(document.createElement('div'), <SidebarFileDrop sidebar={sidebar} />, { sync: true });
  return true;
}
