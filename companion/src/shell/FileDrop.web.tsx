// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef, useState } from 'react';
import { StyleSheet, Text, View, type ViewInstance } from 'react-native';

import { colors, spacing } from '@/theme';
import type { GivenFile } from './FileDrop';
import { keepPicked } from './shims/file-system';

const hasFiles = (event: DragEvent) => !!event.dataTransfer?.types.includes('Files');

/** The files of a drop or a paste, without the folders, which have no bytes of their own. */
export function filesOf(transfer: DataTransfer | null): File[] {
  return [...(transfer?.items ?? [])].filter((item) => item.kind === 'file' && !item.webkitGetAsEntry?.()?.isDirectory).flatMap((item) => item.getAsFile() ?? []);
}

/** A pasted picture has no name of its own ("image.png" from every program). */
const given = (file: File): GivenFile => ({ uri: keepPicked(file), name: file.name || 'pasted', mimeType: file.type || undefined, size: file.size });

/**
 * Files dropped over the view this is in, or (`paste`) pasted while something in
 * it has the focus. A layer covers the view while files are dragged over the
 * window: without it a terminal's frame would take the drop for itself.
 */
export function FileDrop({ label, onFiles, paste = false }: { label: string; onFiles: (files: GivenFile[]) => void; paste?: boolean }) {
  const marker = useRef<ViewInstance>(null);
  const layer = useRef<ViewInstance>(null);
  const [dragging, setDragging] = useState(false);
  const [over, setOver] = useState(false);
  const take = useRef(onFiles);
  useEffect(() => {
    take.current = onFiles;
  }, [onFiles]);

  useEffect(() => {
    // Entering a child leaves its parent: only the count says when the files are out of the window.
    let inside = 0;
    const enter = (event: DragEvent) => {
      if (hasFiles(event)) {
        inside++;
        setDragging(true);
      }
    };
    const leave = (event: DragEvent) => {
      if (hasFiles(event) && --inside <= 0) {
        inside = 0;
        setDragging(false);
        setOver(false);
      }
    };
    const end = () => {
      inside = 0;
      setDragging(false);
      setOver(false);
    };
    const pasted = (event: ClipboardEvent) => {
      const host = (marker.current as unknown as HTMLElement | null)?.parentElement;
      if (!host?.contains(event.target as Node)) return;
      const files = filesOf(event.clipboardData);
      // Text with a picture of itself (a spreadsheet's cells) is text.
      if (!files.length || event.clipboardData?.types.includes('text/plain')) return;
      event.preventDefault();
      take.current(files.map(given));
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('drop', end);
    window.addEventListener('dragend', end);
    if (paste) window.addEventListener('paste', pasted);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('drop', end);
      window.removeEventListener('dragend', end);
      window.removeEventListener('paste', pasted);
    };
  }, [paste]);

  useEffect(() => {
    const element = layer.current as unknown as HTMLElement | null;
    if (!dragging || !element) return;
    const hover = (event: DragEvent) => {
      if (!hasFiles(event)) return;
      event.preventDefault();
      event.dataTransfer!.dropEffect = 'copy';
      setOver(true);
    };
    const out = () => setOver(false);
    const drop = (event: DragEvent) => {
      event.preventDefault();
      const files = filesOf(event.dataTransfer);
      if (files.length) take.current(files.map(given));
    };
    element.addEventListener('dragover', hover);
    element.addEventListener('dragleave', out);
    element.addEventListener('drop', drop);
    return () => {
      element.removeEventListener('dragover', hover);
      element.removeEventListener('dragleave', out);
      element.removeEventListener('drop', drop);
    };
  }, [dragging]);

  return (
    <>
      <View ref={marker} style={styles.marker} />
      {dragging ? (
        <View ref={layer} style={[styles.layer, over && styles.over]}>
          <Text style={styles.label}>{label}</Text>
        </View>
      ) : null}
    </>
  );
}

const styles = StyleSheet.create({
  marker: { display: 'none' },
  layer: {
    ...StyleSheet.absoluteFill,
    zIndex: 10,
    margin: spacing.sm,
    borderRadius: 12,
    borderWidth: 2,
    borderStyle: 'dashed',
    borderColor: colors.border,
    backgroundColor: 'rgba(17,17,24,0.82)',
    alignItems: 'center',
    justifyContent: 'center',
  },
  over: { borderColor: colors.accent },
  label: { color: colors.text, fontSize: 16, fontWeight: '600' },
});
