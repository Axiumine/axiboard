// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What another device sent: its text whole, to select or copy, and its files,
// to save where the user wants them. A file is never opened from here.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { SentFile, UserNotification } from '../../../../shared/src/notifications-model';
import { formatBytes } from '../../../../shared/src/usage-chart';
import { FormDialog } from '../../ui/FormDialog';

type Saved = { path: string } | { problem: string } | null;

function SentFileLine({ file }: Readonly<{ file: SentFile }>): ReactElement {
  const [saved, setSaved] = useState<Saved>(null);
  const save = async (): Promise<void> => {
    const answer = await window.api.saveSentFile(file.id);
    if ('saved' in answer) setSaved({ path: answer.saved });
    else if ('error' in answer) setSaved({ problem: answer.error });
  };
  const path = saved && 'path' in saved ? saved.path : null;
  return (
    <li className={`send-file${file.gone ? ' gone' : ''}`}>
      <span className="send-file-name" title={path ?? file.name}>
        {file.name}
      </span>
      <span className="send-file-size">{file.gone ? 'No longer available' : formatBytes(file.size)}</span>
      {path ? (
        <button
          type="button"
          className="send-choose"
          onClick={() => {
            void window.api.revealFile(path);
          }}
        >
          Show in folder
        </button>
      ) : null}
      {file.gone ? null : (
        <button
          type="button"
          className="send-choose"
          aria-label={`Save ${file.name}`}
          onClick={() => {
            void save();
          }}
        >
          Save…
        </button>
      )}
      {saved && 'problem' in saved ? (
        <span className="send-file-problem" role="alert">
          {saved.problem}
        </span>
      ) : null}
    </li>
  );
}

function SentText({ text }: Readonly<{ text: string }>): ReactElement {
  const [copied, setCopied] = useState(false);
  const copy = (): void => {
    void window.api.writeClipboard(text);
    setCopied(true);
  };
  return (
    <>
      <div className="sent-text">{text}</div>
      <button type="button" className="send-choose" onClick={copy}>
        {copied ? 'Copied' : 'Copy text'}
      </button>
    </>
  );
}

export function SentDialog({ item, onClose }: Readonly<{ item: UserNotification; onClose: () => void }>): ReactElement {
  const at = new Date(item.lastAt);
  return (
    <FormDialog title={item.title} primaryLabel="Close" singleButton className="send-dialog" onSubmit={onClose} onCancel={onClose}>
      <time className="sent-time" dateTime={at.toISOString()}>
        {at.toLocaleString()}
      </time>
      {item.body ? <SentText text={item.body} /> : null}
      {item.files?.length ? (
        <ul className="send-files">
          {item.files.map((file) => (
            <SentFileLine key={file.id} file={file} />
          ))}
        </ul>
      ) : null}
    </FormDialog>
  );
}
