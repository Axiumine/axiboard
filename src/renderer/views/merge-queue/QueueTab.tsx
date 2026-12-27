// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Queue tab of a project page: the project's merge queue, or the screen to turn it on.
import { useEffect } from 'react';
import type { ReactElement } from 'react';
import type { PProject } from '../projects/types';
import { QueueGate } from './QueueGate';
import { QueueView } from './QueueView';
import { useMergeQueue } from './use-merge-queue';

export function QueueTab({ project, body }: Readonly<{ project: PProject; body: HTMLElement }>): ReactElement {
  const { state, error, reload } = useMergeQueue(project.id);
  // The body is the page's: the sheet styles it (a full-width column) while this tab is in it.
  useEffect(() => {
    body.classList.add('fx-body');
    return () => body.classList.remove('fx-body');
  }, [body]);
  let content: ReactElement;
  if (error !== null) {
    content = (
      <div className="fx-note fx-error" role="alert">
        {error}{' '}
        <button type="button" className="fx-link-btn" onClick={reload}>
          Try again
        </button>
      </div>
    );
  } else if (state === null) {
    content = <div className="fx-note">Loading the merge queue...</div>;
  } else {
    content = state.enabled ? <QueueView project={project} state={state} onChanged={reload} /> : <QueueGate project={project} state={state} onChanged={reload} />;
  }
  return <div className="fx-tab-root">{content}</div>;
}
