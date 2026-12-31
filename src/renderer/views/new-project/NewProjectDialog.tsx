// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The New project dialog (showNewProjectDialog): a form
// on the left, and on the right what Create will make: the project folder and
// its files, each worktree on its branch, and folders used in place. The same
// markup, ids and classes as legacy; the state and the flow are in
// new-project-controller.ts.
import { useLayoutEffect, useRef, useSyncExternalStore } from 'react';
import type { ReactElement, RefObject } from 'react';
import { present } from '../../../common/present';
import { mountIsland, unmountIsland } from '../../app/mount';
import { appendToPageBody } from '../../ui/overlay-target';
import { activeElementInPage, listenOnBothWindows } from '../sidebar/owner-document';
import { PICONS } from '../worktrees/worktrees-icons';
import { SvgIcon } from '../worktrees/SvgIcon';
import { NP_REPO_KINDS, NewProjectController, pathBasename } from './new-project-controller';
import type { FoundRepo, NewProjectOptions, NpFolder } from './new-project-controller';

/** A checkbox the page sets by property, as legacy does (no checked attribute), and reports its changes. */
function PropCheckbox({ checked, onToggle }: Readonly<{ checked: boolean; onToggle: (on: boolean) => void }>): ReactElement {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    present(ref.current, 'checkbox').checked = checked;
  });
  return <input ref={ref} type="checkbox" onChange={(e) => onToggle(e.currentTarget.checked)} />;
}

/** A text field that starts with `value` and spellcheck off set as properties, as legacy does (no value attribute). */
function PropTextInput({ value, placeholder, onInput }: Readonly<{ value: string; placeholder: string; onInput: (value: string) => void }>): ReactElement {
  const ref = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    const input = present(ref.current, 'text field');
    input.spellcheck = false;
    input.value = value;
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the field starts with `value` once: set again on a later render, it would replace what is being typed
  }, []);
  return <input ref={ref} type="text" className="np-input mono" placeholder={placeholder} onChange={(e) => onInput(e.currentTarget.value)} />;
}

interface ChecklistItem {
  value: string;
  label: string;
  note?: string | undefined;
}

/** A titled list of boxes with Select all / Select none, in a folder row. `selected` is changed in place. */
function Checklist({ title, help, ariaLabel, items, selected, onChange }: Readonly<{ title: string; help: string; ariaLabel: string; items: ChecklistItem[]; selected: Set<string>; onChange: () => void }>): ReactElement {
  const ticked = items.filter((item) => selected.has(item.value)).length;
  const selectItems = (on: boolean): void => {
    for (const item of items) {
      if (on) selected.add(item.value);
      else selected.delete(item.value);
    }
    onChange();
  };
  return (
    <div className="np-folder-env">
      <div className="np-env-toolbar">
        <span className="np-env-title">{title}</span>
        <span className="np-env-count" aria-live="polite">{`${ticked} of ${items.length} selected`}</span>
        <div className="np-env-actions">
          <button type="button" className="np-link" disabled={ticked === items.length} onClick={() => selectItems(true)}>
            Select all
          </button>
          <button type="button" className="np-link" disabled={ticked === 0} onClick={() => selectItems(false)}>
            Select none
          </button>
        </div>
      </div>
      <div className="np-env-help">{help}</div>
      <div className="np-env-files" role="group" aria-label={ariaLabel}>
        {items.map((item) => (
          <label className="ws-check np-env-file" key={item.value}>
            <PropCheckbox
              checked={selected.has(item.value)}
              onToggle={(on) => {
                if (on) selected.add(item.value);
                else selected.delete(item.value);
                onChange();
              }}
            />
            <span className="mono">{item.label}</span>
            {item.note ? <span className="np-check-note">{item.note}</span> : null}
          </label>
        ))}
      </div>
    </div>
  );
}

interface FolderProps {
  c: NewProjectController;
  folder: NpFolder;
}

/** The folder's icon, name, detail line and the button that takes it out. */
function FolderHead({ c, folder }: Readonly<FolderProps>): ReactElement {
  const worktree = folder.mode === 'worktree';
  return (
    <>
      <span className={`np-folder-icon${worktree ? ' is-worktree' : ''}`}>
        <SvgIcon html={worktree ? PICONS.branch(13) : PICONS.folder(13)} />
      </span>
      <span className="np-folder-name">{pathBasename(folder.path)}</span>
      <span className="np-folder-path mono" title={folder.path}>
        {c.details.get(folder)}
      </span>
      <button type="button" className="np-x" title="Remove" onClick={() => c.removeFolder(folder)}>
        &times;
      </button>
    </>
  );
}

/** The one decision a repository needs, asked once, where it matters. */
function FolderAsk({ c, folder }: Readonly<FolderProps>): ReactElement {
  return (
    <div className="np-ask">
      <div className="np-ask-q">This is a git repository. How should the project work in it?</div>
      <div className="np-ask-opts">
        <div className="np-ask-opt">
          <button type="button" className="ws-btn np-ask-btn" data-mode="in-place" onClick={() => c.chooseMode(folder, 'in-place')}>
            As it is
          </button>
          <div className="np-help">Sessions work in the folder, on whatever is checked out.</div>
        </div>
        <div className="np-ask-opt">
          <button type="button" className="ws-btn np-ask-btn np-ask-btn--wt" data-mode="worktree" onClick={() => c.chooseMode(folder, 'worktree')}>
            New worktree
          </button>
          <div className="np-help">A worktree under the project on its branch. Your checkout is untouched.</div>
        </div>
      </div>
    </div>
  );
}

/** What the search for repositories inside the folder says while it runs, or when it could not tell them all. */
function FolderNote({ folder }: Readonly<{ folder: NpFolder }>): ReactElement | null {
  if (!folder.scanning && !folder.foundNote) return null;
  return (
    <div className="np-folder-note" role="status">
      {folder.scanning ? 'Looking for repositories inside…' : folder.foundNote}
    </div>
  );
}

/** The repositories found inside the folder, to tick. */
function FolderRepos({ c, folder, found }: Readonly<FolderProps & { found: FoundRepo[] }>): ReactElement {
  return (
    <Checklist
      title="Repositories inside"
      help="Selected repositories join the project, set up the same way as this folder."
      ariaLabel={`Repositories found inside ${pathBasename(folder.path)}`}
      items={found.map((repo) => ({ value: repo.path, label: repo.rel, note: repo.kind ? NP_REPO_KINDS[repo.kind] : undefined }))}
      selected={folder.foundSelected}
      onChange={() => c.foundChanged()}
    />
  );
}

/**
 * git worktree add checks out tracked files only, so the repository's .env stays behind. Offer the ones it has; an
 * in-place folder keeps its own and needs nothing.
 */
function FolderEnvFiles({ c, folder }: Readonly<FolderProps>): ReactElement {
  return <Checklist title="Environment files" help="Copy selected files into the new worktree. Existing files are kept." ariaLabel={`Environment files for ${pathBasename(folder.path)}`} items={folder.envFiles.map((file) => ({ value: file, label: file }))} selected={folder.copyEnv} onChange={() => c.envChanged()} />;
}

/** The branch of this worktree, when each one names its own. */
function FolderBranch({ c, folder }: Readonly<FolderProps>): ReactElement {
  return (
    <div className="np-folder-branch">
      <SvgIcon html={PICONS.branch(11)} />
      <span>branch</span>
      <PropTextInput value={folder.branch} placeholder={c.rowPlaceholder} onInput={(value) => c.setRowBranch(folder, value)} />
    </div>
  );
}

function FolderRow({ c, folder }: Readonly<FolderProps>): ReactElement {
  const isRepo = folder.git?.git === true;
  const asking = folder.mode === null && isRepo;
  const worktree = folder.mode === 'worktree';
  const found = c.foundRepos(folder);
  return (
    <div className={`np-folder${asking ? ' np-folder--ask' : ''}`} data-path={folder.path}>
      <FolderHead c={c} folder={folder} />
      {asking ? <FolderAsk c={c} folder={folder} /> : null}
      <FolderNote folder={folder} />
      {found.length ? <FolderRepos c={c} folder={folder} found={found} /> : null}
      {worktree && folder.envFiles.length ? <FolderEnvFiles c={c} folder={folder} /> : null}
      {worktree && !c.shared ? <FolderBranch c={c} folder={folder} /> : null}
    </div>
  );
}

interface PartProps {
  c: NewProjectController;
  ready: boolean;
}

/** The folder rows, or the line that says there is none yet. */
export function FolderList({ c, ready }: Readonly<PartProps>): ReactElement {
  return (
    <div className="np-folders" id="np-folders">
      {ready && !c.folders.length ? (
        <div className="np-folder-none" key={`none-${c.gen}`}>
          None yet. A project can work in its own folder alone.
        </div>
      ) : null}
      {ready ? c.folders.map((folder, i) => <FolderRow key={`${c.gen}:${i}`} c={c} folder={folder} />) : null}
    </div>
  );
}

/** Whether the worktrees share a branch or name their own, and the button that changes it. */
function branchChoice(c: NewProjectController): ReactElement {
  return c.shared ? (
    <>
      Worktrees use branch <b className="mono">{c.branchName()}</b> ·{' '}
      <button type="button" className="np-link" id="np-branch-change" onClick={() => c.toggleBranchBox()}>
        Change
      </button>
    </>
  ) : (
    <>
      Each worktree names its own branch ·{' '}
      <button type="button" className="np-link" id="np-branch-change" onClick={() => c.toggleBranchBox()}>
        Change
      </button>
    </>
  );
}

/** Which branch the worktrees use, when there is one. */
function BranchLine({ c, ready }: Readonly<PartProps>): ReactElement {
  const any = c.hasWorktree();
  return (
    <div className="np-branch-line" id="np-branch-line" style={ready && any ? undefined : { display: 'none' }}>
      {ready ? branchChoice(c) : null}
    </div>
  );
}

/** The box Change opens: one branch name for every worktree, or one each. */
function BranchBox({ c, ready, branchRef }: Readonly<PartProps & { branchRef: RefObject<HTMLInputElement | null> }>): ReactElement {
  const help = c.shared ? 'One branch name, checked out in every worktree.' : 'Each worktree gets its own branch. Name them on the rows above; empty means the project name.';
  return (
    <div className="np-branch" id="np-branch" style={c.branchOpen ? undefined : { display: 'none' }}>
      <label className="new-project-label" htmlFor="np-branch-name">
        Worktree branch
      </label>
      <div className="np-inline">
        <input ref={branchRef} type="text" id="np-branch-name" className="np-input mono" spellCheck={false} title="One branch name for every worktree" placeholder={ready ? c.slug() : undefined} style={ready && !c.shared ? { display: 'none' } : undefined} onChange={(e) => c.setBranch(e.currentTarget.value)} />
        <label className="ws-check">
          <input type="checkbox" id="np-shared-branch" defaultChecked onChange={(e) => c.setShared(e.currentTarget.checked)} /> Same branch in every repo
        </label>
      </div>
      <div className="np-help" id="np-branch-help">
        {ready ? help : null}
      </div>
    </div>
  );
}

/** Cancel and Create. */
function DialogActions({ c, ready }: Readonly<PartProps>): ReactElement {
  return (
    <div className="add-project-actions">
      <button
        className="add-project-cancel-btn"
        type="button"
        onClick={() => {
          if (ready) c.close();
        }}
      >
        Cancel
      </button>
      <button
        className="add-project-add-btn"
        type="button"
        disabled={c.createDisabled}
        title={c.createTitle}
        onClick={() => {
          if (ready) void c.create();
        }}
      >
        {c.createLabel}
      </button>
    </div>
  );
}

/** The name and shared branch fields: the focus the flow asks for, and Escape and Enter. */
function useDialogFields(c: NewProjectController) {
  const nameRef = useRef<HTMLInputElement>(null);
  const branchRef = useRef<HTMLInputElement>(null);
  const { ready } = c;

  // Focus asked for by the flow (the name when opened or left empty, the branch when Change opens it), once it is in the page.
  useLayoutEffect(() => {
    const request = c.focusRequest;
    if (!request) return;
    c.focusRequest = null;
    (request === 'branch' ? branchRef.current : nameRef.current)?.focus();
  });

  // Escape closes; Enter in the name or the branch creates.
  useLayoutEffect(() => {
    if (!ready) return undefined;
    const onKey = (e: KeyboardEvent): void => {
      if (e.key === 'Escape') c.close();
      if (e.key === 'Enter' && (activeElementInPage() === nameRef.current || activeElementInPage() === branchRef.current)) void c.create();
    };
    return listenOnBothWindows('document', 'keydown', onKey);
  }, [ready, c]);

  return { nameRef, branchRef, ready };
}

export function NewProjectDialog({ controller: c }: Readonly<{ controller: NewProjectController }>): ReactElement {
  useSyncExternalStore(c.subscribe, c.getVersion);
  const { nameRef, branchRef, ready } = useDialogFields(c);

  return (
    <div className="add-project-overlay np-overlay">
      <div className="add-project-dialog np-dialog">
        <div className="np-form">
          <h3>New project</h3>
          <label className="new-project-label" htmlFor="np-name">
            Name
          </label>
          <div className="folder-input-row">
            <input ref={nameRef} type="text" id="np-name" placeholder="Website redesign" autoComplete="off" spellCheck={false} defaultValue={c.initialName} onChange={(e) => c.setName(e.currentTarget.value)} />
          </div>
          <div className="np-row-head">
            <label className="new-project-label">Works in</label>
            <button
              type="button"
              className="np-link"
              id="np-add-folder"
              onClick={() => {
                if (ready) void c.browse();
              }}
            >
              <SvgIcon html={PICONS.plus(11)} />
              <span>Add folder</span>
            </button>
          </div>
          <FolderList c={c} ready={ready} />
          <BranchLine c={c} ready={ready} />
          <BranchBox c={c} ready={ready} branchRef={branchRef} />
          <div className="add-project-error" id="np-error" style={c.errorDisplay ? { display: c.errorDisplay } : undefined}>
            {c.error}
          </div>
          <DialogActions c={c} ready={ready} />
        </div>
        {/* nosemgrep: typescript.react.security.audit.react-dangerouslysetinnerhtml.react-dangerouslysetinnerhtml -- previewMarkup escapes every name and path it puts in; the icons are the app's own SVG */}
        <div className="np-preview" id="np-preview" dangerouslySetInnerHTML={{ __html: ready ? c.previewHtml() : '' }} />
      </div>
    </div>
  );
}

/**
 * New project: the dialog in the page's body. Pass `folders` to open with
 * folders already attached (a "new project from this folder" flow). Resolves
 * once the dialog is ready; it stays open.
 */
export async function showNewProjectDialog(options: NewProjectOptions = {}): Promise<void> {
  const controller = new NewProjectController(options);
  const container = document.createElement('div');
  // A container with no class: it stays in this page's body and brings nothing forward.
  appendToPageBody(container);
  controller.onClose = () => {
    container.remove();
    unmountIsland(container);
  };
  mountIsland(container, <NewProjectDialog controller={controller} />, { sync: true });
  await controller.open();
}
