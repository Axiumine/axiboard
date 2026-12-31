// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The lists the New worktree form fills in once the branches and the local
// files are read: the options of its four selects and the "Local files to copy"
// boxes (legacy fillBranches and fillEnv wrote them with innerHTML). Each is a
// React root mounted into the select or the slot the dialog's markup holds.
import type { ReactElement } from 'react';
import { WtCheck } from './WtDialogParts';
import { WT_START_OPTIONS, wtShortPath } from './worktrees-list';
import { wtCreateWords } from './worktrees-vcs';
import type { WorktreeRepo, WorktreeSettings } from './worktrees-list';

/** [value, label, disabled?] */
export type WtOption = readonly [string, string, boolean?];

/** The options of a select, as wtOptionsHtml draws them: the chosen one carries the `selected` attribute. */
export function WtOptions({ items, selected }: Readonly<{ items: readonly WtOption[]; selected: string }>): ReactElement {
  return (
    <>
      {items.map(([value, label, disabled], i) => (
        <option
          key={`${i}:${value}`}
          value={value}
          disabled={!!disabled}
          ref={
            value === selected
              ? (el) => {
                  el?.setAttribute('selected', '');
                }
              : undefined
          }
        >
          {label}
        </option>
      ))}
    </>
  );
}

/** The "Local files to copy" list: a box per file, ticked when it is in the defaults. */
export function WtEnvList({ files, defaults }: Readonly<{ files: readonly string[]; defaults: readonly string[] }>): ReactElement {
  const set = new Set(defaults);
  return (
    <>
      <label className="new-project-label">Local files to copy</label>
      <div className="wt-env-list">
        {files.map((name, i) => (
          <label key={i} className="wt-check wt-check--inline">
            <input type="checkbox" data-env={i} defaultChecked={set.has(name)} />
            <span className="mono">{name}</span>
          </label>
        ))}
      </div>
    </>
  );
}

/** The fields of each mode: what to check out. Only the chosen mode's are shown. */
function RefFields({ words }: Readonly<{ words: ReturnType<typeof wtCreateWords> }>): ReactElement {
  return (
    <>
      <div className="wt-c-fields" data-for="new">
        <label className="new-project-label">{words.name}</label>
        <input type="text" className="ws-input wt-field" id="wt-c-branch" placeholder="feature/my-change" spellCheck={false} autoComplete="off" />
        <label className="new-project-label">Start from</label>
        <select className="ws-select wt-field" id="wt-c-start" />
      </div>
      <div className="wt-c-fields" data-for="existing" hidden>
        <label className="new-project-label">{words.pick}</label>
        <select className="ws-select wt-field" id="wt-c-existing" />
      </div>
      <div className="wt-c-fields" data-for="remote" hidden>
        <label className="new-project-label">Remote branch</label>
        <select className="ws-select wt-field" id="wt-c-remote" />
        <label className="new-project-label">Local branch</label>
        <input type="text" className="ws-input wt-field" id="wt-c-local" spellCheck={false} autoComplete="off" />
      </div>
      <div className="wt-c-fields" data-for="detached" hidden>
        <label className="new-project-label">At</label>
        <select className="ws-select wt-field" id="wt-c-detach" />
      </div>
    </>
  );
}

/** The repository: a select of them, or the only one named. */
function repoField(repos: readonly WorktreeRepo[], current: WorktreeRepo, homeDir: string): ReactElement {
  return repos.length > 1 ? (
    <>
      <label className="new-project-label">Repository</label>
      <select className="ws-select wt-field" id="wt-c-repo">
        <WtOptions items={repos.map((item, i): WtOption => [String(i), `${item.name} · ${wtShortPath(item.mainPath, homeDir)}`])} selected={String(repos.indexOf(current))} />
      </select>
    </>
  ) : (
    <div className="add-project-hint">
      In <b>{current.name}</b> · <span className="mono">{wtShortPath(current.mainPath, homeDir)}</span>
    </div>
  );
}

/** The body of the New worktree dialog (createDialogHtml is its markup twin): the repository, the mode, the fields of each mode, the folder, the options. */
export function CreateDialogBody({ repos, current, settings = {}, homeDir = '', hg = false }: Readonly<{ repos: readonly WorktreeRepo[]; current: WorktreeRepo; settings?: WorktreeSettings & { copyPatterns?: string[]; postCreateCmd?: string; startAfterCreate?: string }; homeDir?: string; hg?: boolean }>): ReactElement {
  const words = wtCreateWords(hg);
  return (
    <>
      {repoField(repos, current, homeDir)}
      <label className="new-project-label">Check out</label>
      <div className="wt-modes" role="radiogroup">
        {words.modes.map(([value, label]) => (
          <label key={value} className="wt-mode">
            <input type="radio" name="wt-c-mode" value={value} defaultChecked={value === 'new'} />
            <span>{label}</span>
          </label>
        ))}
      </div>
      <RefFields words={words} />
      <label className="new-project-label">Folder</label>
      <div className="wt-path-row">
        <input type="text" className="ws-input wt-field mono" id="wt-c-path" spellCheck={false} autoComplete="off" />
        <button type="button" className="ws-btn ws-btn--sm" id="wt-c-browse" title="Pick the folder to put the worktree in">
          Choose…
        </button>
      </div>
      <div className="add-project-hint wt-hint">From the folder template in Worktree settings. Change it freely.</div>
      <WtCheck id="wt-c-attach" label="Attach to the project" help={`Listed with the project's folders and in the ${words.tab} tab, and added to new sessions of the project.`} />
      <div id="wt-c-env" />
      {settings.copyPatterns?.length ? (
        <div className="add-project-hint wt-hint">
          Also copies what matches <span className="mono">{settings.copyPatterns.join(', ')}</span>.
        </div>
      ) : null}
      {settings.postCreateCmd ? (
        <WtCheck
          id="wt-c-post"
          checked
          label={
            <>
              Then run <code>{settings.postCreateCmd}</code>
            </>
          }
          help="In the new worktree, before anything opens there."
        />
      ) : null}
      <label className="new-project-label">Then open</label>
      <select className="ws-select wt-field" id="wt-c-after">
        <WtOptions items={WT_START_OPTIONS} selected={settings.startAfterCreate || 'none'} />
      </select>
    </>
  );
}
