// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a job of a folder without GitHub waits for: the user merges its branch by hand. The note says how, and copies the command.
import { useState } from 'react';
import type { ReactElement } from 'react';
import type { FactoryJobView } from '../../../common/factory/types';
import { localMergeHint } from '../../../../shared/src/factory-board-model';

export function LocalMergeNote({ job }: Readonly<{ job: FactoryJobView }>): ReactElement {
  const [copied, setCopied] = useState(false);
  const { text, command } = localMergeHint(job);
  const copy = (): void => {
    navigator.clipboard.writeText(command).then(
      () => setCopied(true),
      () => setCopied(false),
    );
  };
  return (
    <div className="fx-local-merge">
      <span className="fx-local-merge-text">{text}</span>
      <button type="button" className="fx-btn" onClick={copy}>
        {copied ? 'Copied' : 'Copy command'}
      </button>
    </div>
  );
}
