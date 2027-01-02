// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Workboard tab of a project page: for now the name of its first board.
import { useEffect } from 'react';
import type { ReactElement } from 'react';
import type { PProject } from '../projects/types';
import { useWorkboards } from './use-workboards';

export function WorkboardTab({ project, body }: Readonly<{ project: PProject; body: HTMLElement }>): ReactElement {
  const { boards, error, reload } = useWorkboards(project.id);
  // The body is the page's: the sheet makes it a full-height column while this tab is in it.
  useEffect(() => {
    body.classList.add('wb-body');
    return () => body.classList.remove('wb-body');
  }, [body]);
  let content: ReactElement;
  if (error !== null) {
    content = (
      <div className="wb-note wb-error" role="alert">
        {error}{' '}
        <button type="button" className="wb-link-btn" onClick={reload}>
          Try again
        </button>
      </div>
    );
  } else if (boards === null) {
    content = <div className="wb-note">Loading the boards...</div>;
  } else if (boards[0] === undefined) {
    content = <div className="wb-note">No board yet.</div>;
  } else {
    content = (
      <header className="wb-head">
        <h2 className="wb-title">{boards[0].name}</h2>
      </header>
    );
  }
  return <div className="wb-tab-root">{content}</div>;
}
