// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a job's stages wrote (the spec, the reviews, the gate's log, the patch):
// their names, and the text of the one the user picks.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { FILE_NOTES } from '../../../../shared/src/factory-log-text';
import { Markdown } from './Markdown';
import { useJobFile } from './use-job-file';
import type { FileAnswer } from './use-job-file';

function FileView({ name, answer }: Readonly<{ name: string; answer: FileAnswer | null }>): ReactElement {
  if (answer === null) return <div className="fx-file-note">{FILE_NOTES.loading}</div>;
  if ('error' in answer)
    return (
      <div className="fx-file-note fx-error" role="alert">
        {answer.error}
      </div>
    );
  if (answer.text === null) return <div className="fx-file-note">{FILE_NOTES.missing}</div>;
  return name.endsWith('.md') ? <Markdown text={answer.text} /> : <pre className="fx-file-text">{answer.text}</pre>;
}

function FileNames({ answer, selected, onPick }: Readonly<{ answer: FileAnswer | null; selected: string | null; onPick: (name: string) => void }>): ReactElement {
  if (answer === null) return <div className="fx-file-note">{FILE_NOTES.loading}</div>;
  if ('error' in answer)
    return (
      <div className="fx-file-note fx-error" role="alert">
        {answer.error}
      </div>
    );
  if (answer.names.length === 0) return <div className="fx-file-note">{FILE_NOTES.empty}</div>;
  return (
    <ul className="fx-file-list">
      {answer.names.map((name) => (
        <li key={name}>
          <button type="button" className={`fx-file-name${name === selected ? ' fx-file-selected' : ''}`} aria-pressed={name === selected} onClick={() => onPick(name)}>
            {name}
          </button>
        </li>
      ))}
    </ul>
  );
}

export function JobFiles({ projectId, job }: Readonly<{ projectId: string; job: FactoryJobView }>): ReactElement {
  const [selected, setSelected] = useState<string | null>(null);
  const list = useJobFile(projectId, job.id, '', job.updatedAt);
  const file = useJobFile(projectId, job.id, selected, job.updatedAt);
  return (
    <section className="fx-files" aria-label="Files">
      <h4 className="fx-drawer-head">Files</h4>
      <FileNames answer={list} selected={selected} onPick={setSelected} />
      {selected !== null && <FileView name={selected} answer={file} />}
    </section>
  );
}
