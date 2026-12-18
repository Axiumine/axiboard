// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files a job's stages wrote (the spec, the reviews, the gate's log, the patch):
// their names, and the text of the one the user picks.
import { useEffect, useMemo, useState } from 'react';
import type { MouseEvent, ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { pageMarked } from '../../app/page-vendors';
import { sanitizeMarkdownHtml } from '../../ui/markdown-html';
import { factoryApi } from './api';

type FileAnswer = { names: string[]; text: string | null } | { error: string };

/** What readFactoryJobFile answered for `name`; null while it is on its way. */
function useJobFile(projectId: string, jobId: string, name: string | null, stamp: string): FileAnswer | null {
  const [got, setGot] = useState<{ name: string | null; answer: FileAnswer } | null>(null);
  useEffect(() => {
    if (name === null) return undefined;
    let live = true;
    const done = (answer: FileAnswer): void => { if (live) setGot({ name, answer }); };
    factoryApi().readFactoryJobFile(projectId, jobId, name).then(done, (error: unknown) => done({ error: error instanceof Error ? error.message : String(error) }));
    return () => { live = false; };
  }, [projectId, jobId, name, stamp]);
  return got !== null && got.name === name ? got.answer : null;
}

/** A link in the text opens in the browser; nothing navigates the app's window. */
function onLinkClick(event: MouseEvent<HTMLElement>): void {
  const link = (event.target as Element).closest('a');
  if (!link) return;
  event.preventDefault();
  const href = link.getAttribute('href') ?? '';
  if (/^(?:https?:|mailto:)/i.test(href)) void window.api.openExternal(href);
}

function Markdown({ text }: Readonly<{ text: string }>): ReactElement {
  const html = useMemo(() => {
    const marked = pageMarked() as { parse(source: string): string } | null;
    return marked ? sanitizeMarkdownHtml(marked.parse(text)) : null;
  }, [text]);
  if (html === null) return <pre className="fx-file-text">{text}</pre>;
  return <article className="fx-file-markdown markdown-body" onClick={onLinkClick} dangerouslySetInnerHTML={{ __html: html }} />;
}

function FileView({ name, answer }: Readonly<{ name: string; answer: FileAnswer | null }>): ReactElement {
  if (answer === null) return <div className="fx-file-note">Loading…</div>;
  if ('error' in answer) return <div className="fx-file-note fx-error" role="alert">{answer.error}</div>;
  if (answer.text === null) return <div className="fx-file-note">This file is not there.</div>;
  return name.endsWith('.md') ? <Markdown text={answer.text} /> : <pre className="fx-file-text">{answer.text}</pre>;
}

function FileNames({ answer, selected, onPick }: Readonly<{ answer: FileAnswer | null; selected: string | null; onPick: (name: string) => void }>): ReactElement {
  if (answer === null) return <div className="fx-file-note">Loading…</div>;
  if ('error' in answer) return <div className="fx-file-note fx-error" role="alert">{answer.error}</div>;
  if (answer.names.length === 0) return <div className="fx-file-note">No files yet.</div>;
  return (
    <ul className="fx-file-list">
      {answer.names.map(name => (
        <li key={name}>
          <button type="button" className={`fx-file-name${name === selected ? ' fx-file-selected' : ''}`} aria-pressed={name === selected} onClick={() => onPick(name)}>{name}</button>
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
