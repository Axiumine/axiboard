// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A commit of the History opened: who, when, its message, and the files it changed with their diffs. Its parents and
// children are followed from here, and a file is reset to it.
import type { CommitInfo, FileChange } from '@axiboard/shared/remote/dto-git';
import { useState, type ReactNode } from 'react';
import { useKeys, useLoaded, useShell } from '../../ui/hooks';
import { plainText } from '../../ui/plain-text';
import { Scroll } from '../../ui/scroll';
import { State } from '../../ui/state';
import { CommitHeader } from './commit-header';
import { refused } from './failure';
import { FilesPane } from './files-pane';
import type { Walk } from './graph-jumps';
import type { Runner } from './runner';

/** What a root commit is compared with, as on the desktop. */
export const EMPTY_TREE = '4b825dc642cb6eb9a060e54bf8d69288fbee4904';
/** A long message is cut over the files, which need the room: m shows it whole. */
const BODY_LINES = 8;

export interface CommitDetailsProps {
  readonly id: string;
  readonly folder: string;
  readonly hash: string;
  readonly focused: boolean;
  readonly onClose: () => void;
  readonly runner: Runner;
  readonly markdown: boolean;
  /** The repository shows authors' pictures. */
  readonly avatar: boolean;
  readonly walk: Walk;
}

interface Shown extends CommitDetailsProps {
  readonly commit: CommitInfo;
  readonly files: readonly FileChange[];
}

/** p and shift+p to a parent, n and shift+n to a child: along the branch, or across a fork or a merge. */
function useWalkKeys({ focused, commit, walk }: Shown): void {
  const { dialogs } = useShell();
  const go = (hash: string | null | undefined): void => {
    if (hash) walk.go(hash);
  };
  const across = async (): Promise<void> => {
    // With more parents than two, which one is asked.
    if (commit.parents.length <= 2) go(walk.near(commit.hash, false, true) ?? commit.parents[1]);
    else go(await dialogs.pick({ title: 'Parents', choices: commit.parents.map((parent) => ({ id: parent, title: parent.slice(0, 10) })) }));
  };
  useKeys(focused, [
    { key: 'p', label: 'parent', run: () => go(walk.near(commit.hash, false, false) ?? commit.parents[0]) },
    { key: 'shift+p', run: () => void across() },
    { key: 'n', label: 'child', run: () => go(walk.near(commit.hash, true, false)) },
    { key: 'shift+n', run: () => go(walk.near(commit.hash, true, true)) },
  ]);
}

/** "Reset File to this Revision…", after the desktop's question. */
function useReset({ id, folder, commit, runner }: Shown): (path: string) => Promise<void> {
  const { link, dialogs } = useShell();
  const label = 'Reset File to this Revision';
  return async (path) => {
    const text = `Reset "${plainText(path)}" in the working tree to its content at ${commit.shortHash}? Uncommitted changes to this file will be lost.`;
    if (!(await dialogs.confirm({ title: label, text, yes: 'Reset File', danger: true }))) return;
    const run = async (): Promise<unknown> => refused(await link.computer('run-git-graph-action', id, folder, 'resetFileToRevision', { commit: commit.hash, relPath: path }));
    await runner.track({ label, actionId: 'resetFileToRevision', folder, run });
  };
}

function Details(shown: Shown): ReactNode {
  const { id, folder, commit, files, focused, markdown, walk, onClose } = shown;
  const [whole, setWhole] = useState(false);
  const reset = useReset(shown);
  useWalkKeys(shown);
  useKeys(focused, [{ key: 'm', label: whole ? 'files' : 'message', run: () => setWhole(!whole) }, ...(whole ? [{ key: 'escape', label: 'back', run: () => setWhole(false) }] : [])]);
  const picture = shown.avatar ? { id, folder } : null;
  const header = (lines: number): ReactNode => <CommitHeader commit={commit} folder={folder} markdown={markdown} picture={picture} lines={lines} onParent={walk.go} />;
  return (
    <>
      {whole ? (
        <Scroll focused={focused} wrap>
          {header(Number.POSITIVE_INFINITY)}
        </Scroll>
      ) : null}
      <box visible={!whole} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
        <FilesPane id={id} folder={folder} from={commit.parents[0] ?? EMPTY_TREE} to={commit.hash} files={files} focused={focused && !whole} head={header(BODY_LINES)} record={{ review: commit.hash, reset: (path) => void reset(path) }} onClose={onClose} />
      </box>
    </>
  );
}

export function CommitDetails(props: CommitDetailsProps): ReactNode {
  const { id, folder, hash, focused, onClose } = props;
  const loaded = useLoaded(`git-commit:${id}\n${folder}\n${hash}`, async (link) => {
    const answer = await link.request('get-git-graph-commit-detail', id, folder, hash);
    if (answer.error || !answer.commit) throw new Error(answer.error ?? 'Could not load the details');
    return { commit: answer.commit, files: answer.files ?? [] };
  });
  useKeys(focused && loaded.data === undefined, [{ key: 'escape', label: 'back', run: onClose }]);
  return <State of={loaded}>{({ commit, files }) => <Details {...props} commit={commit} files={files} />}</State>;
}
