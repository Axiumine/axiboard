// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a part of a merge request's page (commits, changes, pipelines, jobs) shows while it is read, when it could not be, and
// when it was cut short.
import type { ReactElement } from 'react';
import { Empty, Reading } from '../parts';
import type { Part } from './model';

export interface ShellProps<T> {
  part: Part<T>;
  /** What the part is, for the words around it ("commits"). */
  what: string;
  retry: () => void;
  /** Where the rest is, for a part that was cut short. */
  more?: () => void;
  children: (data: T) => ReactElement;
}

export function PartShell<T>({ part, what, retry, more, children }: Readonly<ShellProps<T>>): ReactElement {
  if (part.data === null) {
    if (part.error) {
      return (
        <Empty title={`Could not read the ${what}`}>
          {part.error}
          <div>
            <button type="button" className="ws-btn ws-btn--sm" data-act="retry" onClick={retry}>
              Try again
            </button>
          </div>
        </Empty>
      );
    }
    return <Reading what={what} />;
  }
  return (
    <>
      {children(part.data)}
      {part.truncated ? (
        <div className="pr-muted">
          {`Only the first ${what} are shown. `}
          {more ? (
            <button type="button" className="pr-link-btn" data-act="more" onClick={more}>
              Open all on GitLab
            </button>
          ) : null}
        </div>
      ) : null}
      {part.error ? <div className="pr-muted is-error">{part.error}</div> : null}
    </>
  );
}
