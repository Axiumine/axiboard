// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diffs of every file between two revisions, one under the other: find goes over all of them, with their count, and
// `f` from file to file. They are read one after the other, and shown as they come.
import type { FileChange } from '@axiboard/shared/remote/dto-git';
import { splitVcsId } from '@axiboard/shared/vcs-id';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Link } from '../../link/link';
import { DiffView } from '../../ui/diff-view';
import { MOST_LINES } from '../../ui/diff-split';
import { messageOf, useShell } from '../../ui/hooks';
import { Message } from '../../ui/state';
import { useDiffFileKeys } from '../files/diff-keys';
import { revisionDiff, type Revisions } from './revision-diff';

export type Range = Pick<Revisions, 'id' | 'folder' | 'from' | 'to'>;

export interface AllDiffsProps {
  readonly range: Range;
  readonly files: readonly FileChange[];
  readonly focused: boolean;
}

interface Read {
  readonly text: string;
  readonly files: number;
  readonly lines: number;
}

const NOTHING: Read = { text: '', files: 0, lines: 0 };

/** The first file is shown at once, then so many at a time: each time the whole is drawn again. */
const BATCH = 20;

/** One file's diff; a file that cannot be read says why in its place, and the others are read. */
async function diffOf(link: Link, range: Range, file: FileChange): Promise<string> {
  const { path, oldPath, status } = file;
  try {
    return await revisionDiff(link, { ...range, path, oldPath, status });
  } catch (error) {
    return `diff --git a/${path} b/${path}\n${messageOf(error)}\n`;
  }
}

/** Reads the files while the pane is there, until there is more than a diff shows. */
function useAllDiffs({ range, files }: AllDiffsProps): Read {
  const { link } = useShell();
  const [read, setRead] = useState(NOTHING);
  const asked = useRef({ range, files });
  useEffect(() => {
    let left = false;
    // Asked through a call: the pane may be gone by the end of each read.
    const gone = (): boolean => left;
    const readAll = async (): Promise<void> => {
      let done = NOTHING;
      for (const file of asked.current.files) {
        if (gone() || done.lines > MOST_LINES) return;
        const diff = await diffOf(link, asked.current.range, file);
        done = { text: done.text + diff, files: done.files + 1, lines: done.lines + diff.split('\n').length };
        const last = done.files === asked.current.files.length || done.lines > MOST_LINES;
        if (!gone() && (last || done.files % BATCH === 1)) setRead(done);
      }
    };
    void readAll();
    return () => {
      left = true;
    };
  }, [link]);
  return read;
}

/** What is still to come, or was left out. */
function progress({ files, lines }: Read, total: number): string {
  if (files >= total) return '';
  return lines > MOST_LINES ? `Only the first ${files} of ${total} files are read: the rest is more than is shown here.` : `Reading the diffs: ${files} of ${total} files…`;
}

export function AllDiffs(props: AllDiffsProps): ReactNode {
  const { range, files, focused } = props;
  const read = useAllDiffs(props);
  const keys = useDiffFileKeys({ folder: range.folder, projectId: splitVcsId(range.id).projectId });
  const said = progress(read, files.length);
  return (
    <box flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
      {said ? <Message text={said} /> : null}
      {read.files ? <DiffView diff={read.text} focused={focused} keys={keys} /> : null}
    </box>
  );
}
