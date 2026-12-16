// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of Send: chosen in the system's dialog, or dropped anywhere in the
// window while the dialog is open. The main process says which cannot go.
import { useCallback, useEffect, useState } from 'react';
import type { RefObject } from 'react';
import type { PickedFile } from '../../../common/ipc/sent-api';

export interface SendFiles {
  files: readonly PickedFile[];
  choose: () => void;
  remove: (path: string) => void;
  /** Files are being dragged over the window. */
  dragging: boolean;
}

const hasFiles = (event: DragEvent): boolean => event.dataTransfer?.types.includes('Files') === true;

/** Something dragged from a page or another program, which is in no file here. */
const placeless = ({ name, size }: File): PickedFile => ({ path: name, name, size, problem: `${name} is not a file of this computer` });

async function describeDropped(dropped: readonly File[]): Promise<PickedFile[]> {
  const places = dropped.map(file => window.api.getPathForFile(file));
  const found = await window.api.describeFilesToSend(places.filter(Boolean));
  return [...found, ...dropped.filter((_, index) => !places[index]).map(placeless)];
}

/** Follows a drag over the window `inside` is in; `onDrop` gets its files. Nothing else in the page hears it. */
function useDrop(inside: RefObject<HTMLElement | null>, onDrop: (files: File[]) => void): boolean {
  const [dragging, setDragging] = useState(false);
  useEffect(() => {
    const page = inside.current?.ownerDocument ?? document;
    const heard = (handle: (event: DragEvent) => void) => (event: DragEvent): void => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.stopPropagation();
      handle(event);
    };
    const over = heard(() => { setDragging(true); });
    const leave = heard((event) => { if (!event.relatedTarget) setDragging(false); });
    const drop = heard((event) => {
      setDragging(false);
      onDrop([...(event.dataTransfer?.files ?? [])]);
    });
    page.addEventListener('dragover', over, true);
    page.addEventListener('dragleave', leave, true);
    page.addEventListener('drop', drop, true);
    return () => {
      page.removeEventListener('dragover', over, true);
      page.removeEventListener('dragleave', leave, true);
      page.removeEventListener('drop', drop, true);
    };
  }, [inside, onDrop]);
  return dragging;
}

export function useSendFiles(inside: RefObject<HTMLElement | null>): SendFiles {
  const [files, setFiles] = useState<readonly PickedFile[]>([]);
  // One already there is not added again.
  const add = useCallback((more: readonly PickedFile[]) => {
    setFiles(there => [...there, ...more.filter(file => !there.some(one => one.path === file.path))]);
  }, []);
  const drop = useCallback((dropped: File[]) => { void describeDropped(dropped).then(add); }, [add]);
  const dragging = useDrop(inside, drop);
  return {
    files, dragging,
    choose: () => { void window.api.chooseFilesToSend().then(add); },
    remove: (path) => { setFiles(there => there.filter(file => file.path !== path)); },
  };
}
