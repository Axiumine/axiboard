// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A merge request's commits, changes and pipelines, and its own view of one file's diff.
import { FILE_MARKS, mrPart } from '@axiboard/shared/gitlab-model';
import { statusWords } from '@axiboard/shared/gitlab-ci-model';
import type { RepoRef } from '@axiboard/shared/issues-model';
import type { MergeRequestAnswer, MrCommit, MrFile, MrPipeline } from '@axiboard/shared/remote/dto-gitlab';
import { useState, type ReactNode } from 'react';
import { useCopy } from '../../ui/clipboard';
import { useKeys, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { DiffView, List, Message, plainText, State, type ListRow } from '../../ui/kit';
import type { DiffFile } from '../forges/all-diffs';
import { withRemote } from '../forges/repo';
import { joined, when } from '../forges/text';
import { gitlabAnswer } from './gitlab-data';

export type MrTab = 'overview' | 'commits' | 'changes' | 'pipelines';
type Ok = Extract<MergeRequestAnswer, { ok: true }>;

export function usePart(repo: RepoRef, iid: number, part: MrTab): Loaded<Ok> {
  return useLoaded(`mr ${iid} ${part}`, async (link) => gitlabAnswer(await link.request('get-gitlab-merge-request', repo.projectId, repo.folder, withRemote(repo, { iid, part }))));
}

const TOO_LARGE = 'This diff is too large to show: open it in GitLab.';
const noteOf = (file: MrFile): string => (file.tooLarge || file.collapsed ? TOO_LARGE : 'No text changed.');

/** The files as the page of all differences reads them: GitLab sends each diff it will. */
export const diffFiles = (files: readonly MrFile[]): DiffFile[] => files.map((file) => ({ path: file.path, oldPath: file.oldPath || file.path, patch: file.diff, insertions: file.insertions, deletions: file.deletions, note: noteOf(file), read: null }));

// A file's lines and names are others' words: plain text alone reaches the screen.
const gitDiff = (file: MrFile): string => plainText(`--- a/${file.oldPath || file.path}\n+++ b/${file.path}\n${file.diff}`);

/** One file of the list; `f` and `shift+f` go round it. GitLab leaves out the diff of a large or collapsed file. */
export function FilePage({ files, at, focused, onFile }: Readonly<{ files: readonly MrFile[]; at: number; focused: boolean; onFile: (at: number) => void }>): ReactNode {
  const step = (by: 1 | -1): void => onFile((at + by + files.length) % files.length);
  return (
    <>
      {files.slice(at, at + 1).map((file) => (
        <box key={file.path} flexDirection="column" flexGrow={1} flexShrink={1} flexBasis={0} minHeight={1}>
          <Message text={plainText(file.path)} tone="text" />
          {file.diff ? <DiffView diff={gitDiff(file)} path={file.path} focused={focused} onFile={step} /> : <Message text={noteOf(file)} />}
        </box>
      ))}
    </>
  );
}

const Cut = ({ cut }: Readonly<{ cut: boolean }>): ReactNode => (cut ? <Message text="Only the first ones are shown. The rest is on GitLab." tone="warning" /> : null);

const commitRow = (commit: MrCommit): ListRow => ({ title: `${commit.shortId} ${plainText(commit.title)}`, detail: joined(plainText(commit.authorName), when(commit.authoredAt)) });

/** The commits, with the hash and the address of the one under the cursor to copy. */
function Commits({ commits, focused }: Readonly<{ commits: readonly MrCommit[]; focused: boolean }>): ReactNode {
  const { dialogs } = useShell();
  const copy = useCopy();
  const [selected, setSelected] = useState<string>();
  const at = Math.max(
    0,
    commits.findIndex((commit) => commit.sha === selected),
  );
  const address = ({ url }: MrCommit): void => {
    if (url) copy(url);
    else dialogs.notice('GitLab gave no web address.', 'error');
  };
  useKeys(
    focused,
    commits.slice(at, at + 1).flatMap((commit) => [
      { key: 'y', label: 'copy hash', run: () => copy(commit.sha) },
      { key: 'shift+y', label: 'copy address', run: () => address(commit) },
    ]),
  );
  return <List items={commits} keyOf={(one) => one.sha} row={commitRow} focused={focused} onSelect={(one) => setSelected(one.sha)} filterable empty="No commits." />;
}

const fileRow = (file: MrFile): ListRow => ({ mark: FILE_MARKS[file.status], tone: file.status === 'added' ? 'ok' : 'warning', title: plainText(file.oldPath && file.oldPath !== file.path ? `${file.oldPath} → ${file.path}` : file.path), detail: `+${file.insertions} -${file.deletions}` });

export interface PartPlaces {
  readonly file: (file: MrFile, files: readonly MrFile[]) => void;
  readonly pipeline: (id: number) => void;
  readonly all: (files: readonly MrFile[]) => void;
}

function Changes({ files, focused, places }: Readonly<{ files: readonly MrFile[]; focused: boolean; places: PartPlaces }>): ReactNode {
  useKeys(focused, [{ key: 'a', label: 'all differences', run: () => places.all(files) }]);
  return <List items={files} keyOf={(one) => one.path} row={fileRow} focused={focused} onOpen={(one) => places.file(one, files)} filterable empty="No files changed." />;
}

const pipelineRow = (pipeline: MrPipeline): ListRow => ({ title: `#${pipeline.id} ${plainText(pipeline.ref)}`, detail: joined(statusWords(pipeline.status), pipeline.source, when(pipeline.createdAt)) });

export function Part({ repo, iid, tab, focused, places }: Readonly<{ repo: RepoRef; iid: number; tab: Exclude<MrTab, 'overview'>; focused: boolean; places: PartPlaces }>): ReactNode {
  const read = usePart(repo, iid, tab);
  return (
    <State of={read}>
      {(answer) => {
        const commits = mrPart(answer, 'commits');
        const changes = mrPart(answer, 'changes');
        const pipelines = mrPart(answer, 'pipelines');
        if (commits) {
          return (
            <>
              <Cut cut={commits.truncated} />
              <Commits commits={commits.commits} focused={focused} />
            </>
          );
        }
        if (changes) {
          return (
            <>
              <Cut cut={changes.truncated} />
              <Changes files={changes.files} focused={focused} places={places} />
            </>
          );
        }
        return <List items={pipelines?.pipelines ?? []} keyOf={(one) => String(one.id)} row={pipelineRow} focused={focused} onOpen={(one) => places.pipeline(one.id)} empty="No pipelines." />;
      }}
    </State>
  );
}
