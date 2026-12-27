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

interface RepoCheckboxProps {
  repo: RepoTabRepo;
  index: number;
  label: string;
  checked: boolean;
  onToggle: RepoTabsProps['onToggle'];
}

/** The box that shows a repository beside the others, or hides it. */
function RepoCheckbox({ repo, index, label, checked, onToggle }: Readonly<RepoCheckboxProps>) {
  return (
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
  );
}

interface RepoOptionProps {
  repo: RepoTabRepo;
  index: number;
  multi: boolean;
  checked: boolean;
  primary: boolean;
  style: CSSProperties | undefined;
  onOnly: RepoTabsProps['onOnly'];
  onToggle: RepoTabsProps['onToggle'];
  checkable: RepoTabsProps['checkable'];
}

function optionClasses(multi: boolean, checked: boolean, primary: boolean): string {
  const classes = ['gg-repo-option'];
  if (checked) classes.push('active');
  if (multi && checked) classes.push('checked');
  if (primary) classes.push('primary');
  return classes.join(' ');
}

/** One repository's tab: its checkbox when it can be shown beside others, and its name. */
function RepoOption({ repo, index, multi, checked, primary, style, onOnly, onToggle, checkable }: Readonly<RepoOptionProps>) {
  const label = gitRepoTabLabel(repo);
  return (
    <div className={optionClasses(multi, checked, primary)} data-index={index} style={style}>
      {multi && (!checkable || checkable(repo)) ? (
        <RepoCheckbox repo={repo} index={index} label={label} checked={checked} onToggle={onToggle} />
      ) : null}
      <button
        type="button"
        className="gg-repo-name"
        data-index={index}
        role="tab"
        aria-selected={checked}
        title={repo.title || repo.path}
        onClick={() => { if (onOnly) onOnly(repo); }}
      >
        {label}
      </button>
    </div>
  );
}

function pickerClassName(multi: boolean, isMulti: boolean): string {
  const classes = ['gg-repo-picker'];
  if (multi) classes.push('gg-repo-picker--multi');
  if (isMulti) classes.push('is-multi');
  return classes.join(' ');
}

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

  return (
    <div
      className={pickerClassName(multi, isMulti)}
      role="tablist"
      aria-label="Repositories"
      aria-multiselectable={multi ? 'true' : undefined}
    >
      {list.map((repo, index) => {
        const color = colors[repo.colorKey || repo.path];
        return (
          <RepoOption
            key={index}
            repo={repo}
            index={index}
            multi={multi}
            checked={multi ? shown.has(repo.path) : repo.path === primary}
            primary={repo.path === primary}
            style={color ? painter.style({ '--repo-color': color }) : undefined}
            onOnly={onOnly}
            onToggle={onToggle}
            checkable={checkable}
          />
        );
      })}
    </div>
  );
}
