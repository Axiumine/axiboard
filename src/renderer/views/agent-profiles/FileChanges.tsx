// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Files beside what they say now where they go: a changed one is open, with its differences; the others open when asked.
import { useState } from 'react';
import type { ReactElement } from 'react';
import { MergeView } from '../../editor/MergeView';
import { fileState, isChanged, type FileChange } from './repository-words';

function ChangedText({ path, text, before }: Readonly<FileChange & { before: string }>): ReactElement {
  return (
    <div role="group" aria-label={`What changes in ${path}`}>
      <MergeView key={`${before}\u0000${text}`} className="agp-merge" original={before} modified={text} filename={path} readOnly mergeControls={false} collapse={false} />
    </div>
  );
}

function File({ file }: Readonly<{ file: FileChange }>): ReactElement {
  const { path, text, before } = file;
  const [isOpen, setOpen] = useState(isChanged(file));
  const shown = before !== null && isChanged(file) ? <ChangedText path={path} text={text} before={before} /> : <pre className="agp-package-text">{text}</pre>;
  return (
    <details className="agp-package-file" open={isOpen} onToggle={(event) => setOpen(event.currentTarget.open)}>
      <summary className="agp-mono">
        {path} <span className="ws-chip">{fileState(file)}</span>
      </summary>
      {isOpen ? shown : null}
    </details>
  );
}

export function FileChanges({ files }: Readonly<{ files: readonly FileChange[] }>): ReactElement | null {
  if (!files.length) return null;
  return (
    <div className="agp-file-changes">
      {files.map((file) => (
        <File key={`${file.path}\u0000${fileState(file)}`} file={file} />
      ))}
    </div>
  );
}
