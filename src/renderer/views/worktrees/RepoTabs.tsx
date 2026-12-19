// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repository tabs (legacy gitRepoTabsHtml + gitWireRepoTabs): the same
// markup for the same arguments, and the same two interactions as callbacks.
import type { CSSProperties, MouseEvent } from 'react';
import type { RepoSelection, RepoTabRepo, RepoTabsOpts } from './repo-tabs';
import { gitRepoTabLabel } from './repo-tabs';
import { usePainter } from '../../theme/react';

export interface RepoTabsProps extends RepoTabsOpts {
  repos: readonly RepoTabRepo[] | null | undefined;
  selection: Partial<RepoSelection> | null | undefined;
  /** A click on a repository's name. */
  onOnly?: (repo: RepoTabRepo) => void;
  /**
   * A click on a checkbox. Returns false when nothing changed (the last
   * repository shown cannot be taken away): the checkbox goes back as it was.
   * Without it a click changes nothing.
   */
  onToggle?: (repo: RepoTabRepo) => boolean | void;
  /** With `multi`, whether a repository can be shown beside others (default: each one): one that cannot has no checkbox. */
  checkable?: (repo: RepoTabRepo) => boolean;
}

const noop = (): void => {};

/** The tabs, or nothing with one repository or none. */
export function RepoTabs({ repos, selection, multi: multiProp, colors: colorsProp, onOnly, onToggle, checkable }: RepoTabsProps) {
  const painter = usePainter();
  const list = repos || [];
  if (list.length <= 1) return null;
  const multi = !!multiProp;
  const shown = new Set((selection && selection.paths) || []);
  const primary = selection && selection.primary;
  const isMulti = multi && shown.size > 1;
  const colors = colorsProp || {};

  const pickerClasses = ['gg-repo-picker'];
  if (multi) pickerClasses.push('gg-repo-picker--multi');
  if (isMulti) pickerClasses.push('is-multi');

  return (
    <div
      className={pickerClasses.join(' ')}
      role="tablist"
      aria-label="Repositories"
      aria-multiselectable={multi ? 'true' : undefined}
    >
      {list.map((repo, index) => {
        const label = gitRepoTabLabel(repo);
        const checked = multi ? shown.has(repo.path) : repo.path === primary;
        const active = checked;
        const color = colors[repo.colorKey || repo.path];
        const classes = ['gg-repo-option'];
        if (active) classes.push('active');
        if (multi && checked) classes.push('checked');
        if (repo.path === primary) classes.push('primary');
        const style = color ? painter.style({ '--repo-color': color } as CSSProperties) : undefined;
        return (
          <div key={index} className={classes.join(' ')} data-index={index} style={style}>
            {multi && (!checkable || checkable(repo)) ? (
              <input
                // New element when the state changes, as the legacy redraw makes one: React sets the checked attribute at mount only.
                key={checked ? 'on' : 'off'}
                type="checkbox"
                className="gg-repo-check"
                data-index={index}
                checked={checked}
                onChange={noop}
                onClick={(event: MouseEvent<HTMLInputElement>) => {
                  event.stopPropagation();
                  // The box has already flipped; React puts it back to `checked` unless the caller's change moves it on.
                  if (onToggle) onToggle(repo);
                }}
                aria-label={checked ? `Hide ${label}` : `Also show ${label}`}
                title={checked ? 'Hide this repository' : 'Also show this repository'}
              />
            ) : null}
            <button
              type="button"
              className="gg-repo-name"
              data-index={index}
              role="tab"
              aria-selected={active}
              title={repo.title || repo.path}
              onClick={() => { if (onOnly) onOnly(repo); }}
            >
              {label}
            </button>
          </div>
        );
      })}
    </div>
  );
}
