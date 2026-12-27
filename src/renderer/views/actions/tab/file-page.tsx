// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A workflow file at a branch.
import * as React from 'react';
import { editor, editorAvailable } from '../../../editor/factories';
import { present } from '../../../../common/present';
import { PICONS } from './icons';
import { ErrorBlock, Loading } from './states';
import type { Entry, Page, RepoData, WorkflowFile } from './types';

export function YamlViewer({ text, filePath }: Readonly<{ text: string; filePath: string }>): React.ReactElement {
  // The editor bundle is the main window's: a window without it shows the plain text.
  const hasViewer = editorAvailable();
  const slot = React.useRef<HTMLDivElement>(null);
  React.useEffect(() => {
    if (!hasViewer || !slot.current) return;
    slot.current.replaceChildren();
    editor.createReadOnlyViewer(slot.current, text, filePath.split('/').pop() || 'workflow.yml');
  }, [hasViewer, text, filePath]);
  return (
    <div className="act-yaml" id="act-yaml" ref={slot}>
      {hasViewer ? null : <pre>{text}</pre>}
    </div>
  );
}

export function FilePage({ data, page }: Readonly<{ data: RepoData; page: Extract<Page, { kind: 'file' }> }>): React.ReactElement {
  const entry: Entry<WorkflowFile> | undefined = data.files.get(`${page.path}@${page.ref}`);
  const head = (
    <div className="act-page-head">
      <div className="act-page-title">
        <button type="button" className="act-back act-back--inline" data-act="back">
          {PICONS.back(12)}
        </button>
        <h2>{page.path}</h2>
        <span className="act-subtle">at {page.ref}</span>
      </div>
    </div>
  );
  if (!entry || (!entry.data && entry.loading))
    return (
      <>
        {head}
        <Loading text="Reading the workflow file…" />
      </>
    );
  if (entry.error && !entry.data)
    return (
      <>
        {head}
        <ErrorBlock entry={entry} what="The workflow file" />
      </>
    );
  const file = present(entry.data, 'workflow file');
  return (
    <>
      {head}
      {file.error ? (
        <div className="act-banner act-banner--warn">
          <span>{file.error}</span>
        </div>
      ) : null}
      <YamlViewer text={file.text || ''} filePath={page.path} />
    </>
  );
}
