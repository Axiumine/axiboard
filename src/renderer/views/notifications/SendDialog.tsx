// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Send: a text, files and who gets them. It goes when the main process has
// copied the files (src/main/sent-center.ts); until then the dialog waits.
import { useEffect, useRef, useState } from 'react';
import type { ReactElement } from 'react';
import type { PickedFile } from '../../../common/ipc/sent-api';
import { pickTarget, sendProblem, targetNote } from '../../../../shared/src/send-model';
import type { SendTarget, SendTo } from '../../../../shared/src/send-model';
import { formatBytes } from '../../../../shared/src/usage-chart';
import { FormDialog } from '../../ui/FormDialog';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { useSendFiles } from './send-files';

function FileLine({ file, onRemove }: Readonly<{ file: PickedFile; onRemove: () => void }>): ReactElement {
  return (
    <li className={`send-file${file.problem ? ' problem' : ''}`}>
      <span className="send-file-name" title={file.path}>
        {file.problem || file.name}
      </span>
      {file.problem ? null : <span className="send-file-size">{formatBytes(file.size)}</span>}
      <button type="button" className="tool-window-btn" title="Remove" aria-label={`Remove ${file.name}`} onClick={onRemove}>
        <Icon svg={PICONS.x(12)} />
      </button>
    </li>
  );
}

function Target({ target, to, onPick }: Readonly<{ target: SendTarget; to: SendTo; onPick: (to: SendTo) => void }>): ReactElement {
  const note = targetNote(target);
  return (
    <label className={`send-target${target.ready ? '' : ' disabled'}`}>
      <input
        type="checkbox"
        disabled={!target.ready}
        checked={to !== 'all' && to.includes(target.id)}
        onChange={() => {
          onPick(pickTarget(to, target.id));
        }}
      />
      <span className="send-target-name">{target.name}</span>
      {note ? <span className="send-target-note">{note}</span> : null}
    </label>
  );
}

function Targets({ to, onPick }: Readonly<{ to: SendTo; onPick: (to: SendTo) => void }>): ReactElement | null {
  const [targets, setTargets] = useState<readonly SendTarget[] | null>(null);
  useEffect(() => {
    void window.api.getSendTargets().then(setTargets);
  }, []);
  if (!targets) return null;
  if (!targets.length) return <p className="send-none">No device is paired yet. Turn on Mobile app access and pair a phone or another computer.</p>;
  return (
    <fieldset className="send-to">
      <legend>To</legend>
      <label className="send-target">
        <input
          type="checkbox"
          checked={to === 'all'}
          onChange={() => {
            onPick(to === 'all' ? [] : 'all');
          }}
        />
        <span className="send-target-name">All devices</span>
      </label>
      {targets.map((target) => (
        <Target key={target.id} target={target} to={to} onPick={onPick} />
      ))}
    </fieldset>
  );
}

export function SendDialog({ onClose }: Readonly<{ onClose: () => void }>): ReactElement {
  const inside = useRef<HTMLDivElement>(null);
  const { files, choose, remove, dragging } = useSendFiles(inside);
  const [text, setText] = useState('');
  const [to, setTo] = useState<SendTo>('all');
  // What it throws, the dialog says.
  const send = async (): Promise<void> => {
    const problem = files.map((file) => file.problem).find(Boolean) ?? sendProblem({ to, text, files });
    if (problem) throw new Error(problem);
    const answer = await window.api.sendNotification({ to, text, paths: files.map((file) => file.path) });
    if ('error' in answer) throw new Error(answer.error);
    onClose();
  };
  return (
    <FormDialog title="Send" primaryLabel="Send" className="send-dialog" modifierEnterOnly onSubmit={send} onCancel={onClose}>
      <div ref={inside}>
        <textarea
          className="send-text"
          rows={4}
          placeholder="Write something…"
          aria-label="Text"
          value={text}
          onChange={(event) => {
            setText(event.target.value);
          }}
        />
        <div className={`send-drop${dragging ? ' dragging' : ''}`}>
          <span>Drop files here, or</span>
          <button type="button" className="send-choose" onClick={choose}>
            Choose files…
          </button>
        </div>
        {files.length ? (
          <ul className="send-files">
            {files.map((file) => (
              <FileLine
                key={file.path}
                file={file}
                onRemove={() => {
                  remove(file.path);
                }}
              />
            ))}
          </ul>
        ) : null}
        <Targets to={to} onPick={setTo} />
      </div>
    </FormDialog>
  );
}
