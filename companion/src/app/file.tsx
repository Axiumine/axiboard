// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { FileView } from '@/components/files/FileView';
import type { FileSource } from '@/files/file-source';

/**
 * A file of the computer: text and Markdown to read or edit, images to look at.
 * `root` and `path` name a project's file; `listed` a file of the computer's
 * Files tab outside the projects (its absolute path). `line` is the line a
 * search result points at, `section` the heading a link names. `isNew` opens
 * a file to write, which may not be there yet.
 */
export default function FileScreen() {
  const { root, path, isNew, listed, line, section } = useLocalSearchParams<{ root?: string; path?: string; isNew?: string; listed?: string; line?: string; section?: string }>();
  const lineNumber = Number(line);
  const source: FileSource = listed ? { kind: 'listed', filePath: listed } : { kind: 'project', root: root || '', path: path || '', isNew: isNew === '1' };
  return <FileView key={listed || `${root}:${path}`} source={source} line={Number.isInteger(lineNumber) && lineNumber > 0 ? lineNumber : undefined} section={section} />;
}
