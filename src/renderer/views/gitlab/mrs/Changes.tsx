// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes tab of a merge request's page: the files it changes with their diffs, each opened or closed, Expand all and
// Collapse all. A diff GitLab did not send (too large, or collapsed to keep the page small) says so and points to GitLab.
import type { ReactElement } from 'react';
import { Icon } from '../../issues/parts';
import { pageDeps } from '../page-deps';
import type { MrCtx } from './mr-actions';
import { loadPart } from './mr-controller';
import type { FileView } from './model';
import { PartShell } from './PartShell';

const STATUS_WORDS: Record<FileView['status'], string> = { added: 'added', deleted: 'deleted', renamed: 'renamed', modified: 'modified' };

/** Why a file has no diff to show. */
export function noDiffWords(file: FileView): string {
  if (file.tooLarge) return 'This diff is too large for GitLab to send here.';
  if (file.collapsed) return 'GitLab left this diff out to keep the page small.';
  if (file.status === 'renamed') return 'Renamed, nothing else changed.';
  return 'No text changed: a binary file, or an empty one.';
}

function FileDiff({ file, url }: Readonly<{ file: FileView; url: string }>): ReactElement {
  // nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- gitDiffLines escapes every line of the diff
  if (file.diff) return <pre className="git-diff pr-file-diff" dangerouslySetInnerHTML={{ __html: pageDeps.gitDiffLines(file.diff, { filename: file.path }) }} />;
  const onGitLab = file.tooLarge || file.collapsed;
  return (
    <div className="pr-file-note">
      <span>{noDiffWords(file)}</span>
      {onGitLab ? (
        <button
          type="button"
          className="pr-link-btn"
          onClick={() => {
            void window.api.openExternal(`${url}/diffs`);
          }}
        >
          Open on GitLab
        </button>
      ) : null}
    </div>
  );
}

function File({ ctx, file }: Readonly<{ ctx: MrCtx; file: FileView }>): ReactElement {
  const { detail, ctl, head } = ctx;
  const open = detail.open.has(file.path);
  const toggle = (): void => {
    if (!detail.open.delete(file.path)) detail.open.add(file.path);
    ctl.bump();
  };
  return (
    <div className="pr-file" data-path={file.path}>
      <button type="button" className="pr-file-line" aria-expanded={open} onClick={toggle}>
        <span className="pr-file-name mono">{file.path}</span>
        {file.status === 'renamed' ? <span className="pr-file-from">{`from ${file.oldPath}`}</span> : null}
        <span className="pr-muted">{STATUS_WORDS[file.status]}</span>
        <span className="pr-stats">
          <span className="pr-add">{`+${file.insertions}`}</span> <span className="pr-del">{`-${file.deletions}`}</span>
        </span>
      </button>
      {open ? <FileDiff file={file} url={head.url} /> : null}
    </div>
  );
}

function Files({ ctx, files }: Readonly<{ ctx: MrCtx; files: FileView[] }>): ReactElement {
  const { detail, ctl } = ctx;
  const sum = (field: 'insertions' | 'deletions'): number => files.reduce((all, file) => all + file[field], 0);
  const setAll = (open: boolean): void => {
    detail.open.clear();
    if (open) for (const file of files) detail.open.add(file.path);
    ctl.bump();
  };
  return (
    <div className="pr-files">
      <div className="pr-files-head">
        <span>{`${files.length} file${files.length === 1 ? '' : 's'} changed`}</span>
        <span className="pr-stats">
          <span className="pr-add">{`+${sum('insertions')}`}</span> <span className="pr-del">{`-${sum('deletions')}`}</span>
        </span>
        <span className="pr-files-tools">
          <button type="button" className="git-view-btn" data-act="files-expand-all" title="Expand all" aria-label="Expand all" onClick={() => setAll(true)}>
            <Icon name="expandAll" size={13} />
          </button>
          <button type="button" className="git-view-btn" data-act="files-collapse-all" title="Collapse all" aria-label="Collapse all" onClick={() => setAll(false)}>
            <Icon name="collapseAll" size={13} />
          </button>
        </span>
      </div>
      {files.length ? files.map((file) => <File key={file.path} ctx={ctx} file={file} />) : <div className="pr-files-empty">No files changed.</div>}
    </div>
  );
}

export function Changes({ ctx }: Readonly<{ ctx: MrCtx }>): ReactElement {
  const { ctl, iid, detail, head } = ctx;
  return (
    <PartShell
      part={detail.changes}
      what="changed files"
      retry={() => {
        void loadPart(ctl, iid, 'changes');
      }}
      more={() => {
        void window.api.openExternal(`${head.url}/diffs`);
      }}
    >
      {(files) => <Files ctx={ctx} files={files} />}
    </PartShell>
  );
}
