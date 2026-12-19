// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview's side column (legacy renderSideCards): the plan, the todos, recent files, the
// attached folders, the code graph's card (filled by views/knowledge) and the files added to the
// project. A draw redraws the same tree (draw.tsx): the elements stay, what a new tree started
// afresh does so at each draw.
import { useLayoutEffect, useRef, useState } from 'react';
import { useDraw, useDrawRef, useDrawState } from './draw';
import type { DragEvent, ReactElement } from 'react';
import { flushSync } from 'react-dom';
import { Icon } from '../../ui/Icon';
import { PICONS } from '../../ui/icons';
import { formatDate } from '../../ui/utils';
import { pathBasename } from '../projects/helpers';
import { htmlElements } from './html-elements';
import { Checkbox } from './form-bits';
import { EditableText, TodoInput } from './InlineEdit';
import { recentFileDir, recentFilesByProject } from './recent-files';
import { archivedCounts, planEntryId } from './project-files';
import { planReadOnly } from './plan-model';
import { own as shell } from './shell-calls';
import { call } from './shell-page';
import type { ShellFolder, ShellProject } from './shell-state';
import { own } from './tabs-calls';
import { more } from './tabs-page';
import { alertOnTarget } from '../../ui/overlay-target';
import { RowFactoryMark } from '../factory/FactoryMark';
import { FactoryCard } from './FactoryCard';

const MORE_TODOS = 8;

interface CardProps {
  project: ShellProject;
  /** The side column: where the cards are drawn again after a change. */
  side: HTMLElement;
}

interface Todo { id?: string; line: number; text: string; done: boolean }

function PlanCard({ project }: { project: ShellProject }): ReactElement {
  const plan = more.parsePlan(own.fileContent(project, 'plan-tracker.md'));
  const archive = archivedCounts(project);
  const done = plan.done + archive.phasesDone;
  const total = plan.phases.length + archive.phases;
  const pct = total ? Math.round((done / total) * 100) : 0;
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">Plan</span>
        <span className="ws-card-meta">{total ? `${done} of ${total} phases` : ''}</span>
        <span className="ws-flex"></span>
        <button type="button" className="ws-ghost ws-ghost--sm" id="ws-plan-open" title="The Plan tab: the phases of the plan" onClick={() => shell.showProjectTab(project, 'plan')}>Open</button>
      </div>
      {total ? (
        <>
          <div className="ws-progress"><div className="ws-progress-fill" style={{ width: `${pct}%` }}></div></div>
          <div className="ws-card-row">
            {plan.next
              ? <>{htmlElements(call.stateDot('', 'proj-dot--next'))}<span className="ws-card-strong">{`Next: ${plan.next.title}`}</span></>
              : <>{htmlElements(call.stateDot('', 'proj-dot--done'))}<span className="ws-card-strong">{done === total ? 'Every phase is done' : 'No active phase'}</span></>}
          </div>
        </>
      ) : (
        <div className="ws-card-text muted">No plan yet. Ask a session for one: it adds the phases and their items into Axiboard.</div>
      )}
    </div>
  );
}

function SideTodo({ project, todo, side }: CardProps & { todo: Todo }): ReactElement {
  // A plan not moved into the database yet is only read.
  const readOnly = planReadOnly(own.planState(project).data);
  const [busy, setBusy] = useDrawState(false);
  return (
    <div className="ws-todo" data-line={todo.line}>
      <Checkbox
        ticked={false}
        data-line={todo.line}
        title="Mark done"
        disabled={busy || readOnly}
        onChange={async e => {
          const box = e.currentTarget;
          setBusy(true);
          if (await own.toggleFileLine(project, 'todos.md', Number(box.dataset.line), box.checked)) own.renderSideCards(project, side);
          else flushSync(() => setBusy(false));
        }}
      />
      <EditableText project={project} kind="todos" item={todo} noDoubleClick={readOnly} afterSave={() => own.loadProjectFiles(project, { force: true })} />
      <RowFactoryMark projectId={project.id} source="todo" id={todo.id} />
      <button
        type="button"
        className="ws-item-start"
        data-line={todo.line}
        title="Start a session on this todo"
        onClick={e => {
          e.preventDefault();
          e.stopPropagation();
          // Same Start as the Plan tab: the todo becomes the session's first prompt.
          own.showStartItemMenu(project, 'todos', todo.text, own.todoPrompt(own.planState(project).data, todo), e.currentTarget);
        }}
      ><Icon svg={PICONS.play(10)} /></button>
    </div>
  );
}

function TodosCard({ project, side }: CardProps): ReactElement {
  // The todos as the page drew them from the plan, each with its entry's id.
  const todos: Todo[] = more.parseTodos(own.fileContent(project, 'todos.md'))
    .map(todo => ({ ...todo, id: planEntryId(project, 'todos.md', todo.line) ?? undefined }));
  const open = todos.filter(t => !t.done);
  const doneTodos = todos.length - open.length + archivedCounts(project).todos;
  const [adding, setAdding] = useDrawState(false);
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">Todos</span>
        <span className="ws-card-meta">{`${open.length ? `${open.length} open` : ''}${doneTodos ? ` · ${doneTodos} done` : ''}`}</span>
        <span className="ws-flex"></span>
        {planReadOnly(own.planState(project).data) ? null : <button type="button" className="ws-ghost ws-ghost--sm" id="ws-todo-add" onClick={() => setAdding(true)}>
          <Icon svg={PICONS.plus(11)} />
          <span>Add</span>
        </button>}
      </div>
      <div id="ws-todos">
        {adding ? (
          <TodoInput
            onCancel={() => setAdding(false)}
            onSubmit={async text => { if (await own.appendTodo(project, text)) own.renderSideCards(project, side); }}
          />
        ) : null}
        {open.length
          ? open.slice(0, MORE_TODOS).map(t => <SideTodo key={t.line} project={project} side={side} todo={t} />)
          : <div className="ws-card-text muted">Nothing open. Any session can add a todo.</div>}
        {open.length > MORE_TODOS ? <button type="button" className="ws-ghost ws-ghost--muted" id="ws-todo-more" onClick={() => shell.showProjectTab(project, 'todos')}>{`+ ${open.length - MORE_TODOS} more`}</button> : null}
      </div>
      <div className="ws-card-hint">Any session can add here. Try "add a todo: …" in a session of this project.</div>
    </div>
  );
}

/** The files of the project folder added lately: a listing reused for a few seconds, drawn again when it arrives. */
function RecentFilesList({ project }: { project: ShellProject }): ReactElement {
  const list = useRef<HTMLDivElement | null>(null);
  const [, redraw] = useState(0);
  // At each draw, as a new list asked.
  const draw = useDraw();
  useLayoutEffect(() => {
    void own.loadRecentFiles(project).then(() => {
      if (!list.current?.isConnected || call.selectedProject()?.id !== project.id) return;
      flushSync(() => redraw(n => n + 1));
    });
  }, [draw]); // eslint-disable-line react-hooks/exhaustive-deps
  const entry = recentFilesByProject.get(project.id);
  let rows: ReactElement | ReactElement[];
  if (!entry || entry.files === null) rows = <div className="ws-card-text muted">Looking for files…</div>;
  else if (entry.error) rows = <div className="ws-card-text muted">{entry.error}</div>;
  else if (!entry.files.length) rows = <div className="ws-card-text muted">Nothing yet besides the brief. Files you or a session add to the project folder show up here.</div>;
  else {
    rows = entry.files.map(file => {
      const dir = recentFileDir(file);
      return (
        <button key={file.relativePath} type="button" className="ws-frow ws-recent-file" data-rel={file.relativePath} title={file.relativePath} onClick={() => own.openProjectFileInEditor(project, file.relativePath)}>
          <span className="ws-frow-icon"><Icon svg={PICONS.file(13)} /></span>
          <span className="ws-recent-file-name">{file.name}</span>
          {dir ? <span className="ws-recent-file-dir">{dir}</span> : null}
          <span className="ws-flex"></span><span className="ws-card-meta">{formatDate(new Date(file.added))}</span>
        </button>
      );
    });
  }
  return <div className="ws-recent-list" id="ws-recent-files" ref={list}>{rows}</div>;
}

function RecentFilesCard({ project }: { project: ShellProject }): ReactElement {
  return (
    <div className="ws-card ws-recent-files-card">
      <div className="ws-card-h">
        <span className="ws-card-title">Recent Files</span>
        <span className="ws-flex"></span>
        <button type="button" className="ws-ghost ws-ghost--sm" id="ws-recent-files-all" title="Every file in the project folder" onClick={() => { call.setProjectTab(project, 'files'); shell.renderOverview(); }}>All files</button>
      </div>
      <RecentFilesList project={project} />
    </div>
  );
}

function FolderRow({ project, folder }: { project: ShellProject; folder: ShellFolder }): ReactElement {
  const isWorktree = folder.mode === 'worktree';
  return (
    <div className="ws-frow" data-path={folder.path} data-detail="mode" title={folder.path}>
      <span className={`ws-frow-icon ${isWorktree ? 'is-worktree' : ''}`}><Icon svg={isWorktree ? PICONS.branch(13) : PICONS.folder(13)} /></span>
      <span className="ws-frow-name">{pathBasename(folder.path)}</span>
      <span className="ws-card-meta mono ws-frow-detail">{shell.folderModeText(project, folder)}</span>
      <button
        type="button"
        className="ws-ghost ws-ghost--sm ws-frow-x"
        title="Detach from the project"
        aria-label={`Detach ${pathBasename(folder.path)}`}
        onClick={() => {
          const found = (project.folders || []).find(f => f.path === folder.path);
          if (found) void call.detachFolderFlow(project, found);
        }}
      ><Icon svg={PICONS.x(12)} /></button>
    </div>
  );
}

function FoldersCard({ project }: { project: ShellProject }): ReactElement {
  const folders = project.folders || [];
  return (
    <div className="ws-card">
      <div className="ws-card-h">
        <span className="ws-card-title">Attached Folders</span>
        <span className="ws-flex"></span>
        <button type="button" className="ws-ghost ws-ghost--sm" id="ws-folders-add" onClick={() => { void call.attachFolderAsk(project); }}>
          <Icon svg={PICONS.plus(11)} />
          <span>Attach</span>
        </button>
      </div>
      {folders.length
        ? folders.map(f => <FolderRow key={f.path} project={project} folder={f} />)
        : <div className="ws-card-text muted">No folders attached. Sessions run in the project folder.</div>}
    </div>
  );
}

interface AddedFile { name: string; relativePath: string }

/** Files dropped on the card are copied into added-files/ in the project folder. */
function AddedFilesCard({ project, side }: CardProps): ReactElement {
  const addedFiles = (project.addedFiles || []) as AddedFile[];
  const depth = useDrawRef(0);
  const [over, setOver] = useDrawState(false);
  const [busy, setBusy] = useDrawState(false);
  const [label, setLabel] = useDrawState('Drop files here');
  const swallow = (event: DragEvent): void => { event.preventDefault(); event.stopPropagation(); };
  const onDrop = async (event: DragEvent): Promise<void> => {
    swallow(event);
    depth.current = 0;
    flushSync(() => setOver(false));
    const sourcePaths = Array.from(event.dataTransfer.files || []).map(file => {
      try { return window.api.getPathForFile(file); } catch { return ''; }
    }).filter(Boolean);
    if (!sourcePaths.length) return;

    setBusy(true);
    setLabel(`Adding ${sourcePaths.length} file${sourcePaths.length === 1 ? '' : 's'}…`);
    let result: { ok?: boolean; error?: string; files?: AddedFile[]; dirPath?: string; errors?: string[] } | undefined;
    try { result = await window.api.addProjectFiles(project.id, sourcePaths) as typeof result; }
    catch (err) { result = { error: (err as Error).message }; }
    if (!result?.ok) {
      flushSync(() => { setBusy(false); setLabel('Drop files here'); });
      alertOnTarget(result?.error || 'Could not add the files.');
      return;
    }

    project.addedFiles = result.files || [];
    project.addedFilesPath = result.dirPath || project.addedFilesPath;
    more.filesState(project, project.root).cache.clear();
    own.renderSideCards(project, side);
    if (result.errors?.length) alertOnTarget(`Some items could not be added:\n\n${result.errors.join('\n')}`);
  };
  return (
    <div className="ws-card ws-added-files-card">
      <div className="ws-card-h">
        <span className="ws-card-title">Added Files</span>
        <span className="ws-card-meta">{addedFiles.length ? `${addedFiles.length} file${addedFiles.length === 1 ? '' : 's'}` : ''}</span>
        <span className="ws-flex"></span>
        {addedFiles.length ? (
          <button
            type="button"
            className="ws-ghost ws-ghost--sm"
            id="ws-added-files-open"
            onClick={async () => {
              const result = await window.api.openPath(project.addedFilesPath) as { error?: string } | undefined;
              if (result?.error) alertOnTarget(result.error);
            }}
          >Open</button>
        ) : null}
      </div>
      <div
        className={`ws-added-drop${over ? ' is-over' : ''}${busy ? ' is-busy' : ''}`}
        id="ws-added-files-drop"
        onDragEnter={event => { swallow(event); depth.current++; flushSync(() => setOver(true)); }}
        onDragOver={event => { swallow(event); event.dataTransfer.dropEffect = 'copy'; }}
        onDragLeave={event => { swallow(event); depth.current = Math.max(0, depth.current - 1); if (!depth.current) flushSync(() => setOver(false)); }}
        onDrop={onDrop}
      >
        <span className="ws-added-drop-icon"><Icon svg={PICONS.plus(14)} /></span>
        <span><span className="ws-added-drop-label">{label}</span><span className="ws-added-drop-hint">Copied into added-files/ in the project folder</span></span>
      </div>
      {addedFiles.length ? (
        <div className="ws-added-list">
          {addedFiles.map(file => (
            <div className="ws-added-file" title={file.relativePath} key={file.relativePath}>
              <span className="ws-frow-icon"><Icon svg={PICONS.file(13)} /></span>
              <span className="ws-added-file-name">{file.name}</span>
            </div>
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** The cards. */
export function SideCards({ project, side }: CardProps): ReactElement {
  return (
    <>
      <PlanCard project={project} />
      <TodosCard project={project} side={side} />
      <FactoryCard project={project} />
      <RecentFilesCard project={project} />
      <FoldersCard project={project} />
      <div className="ws-card kn-side-card" id="ws-kn-card" hidden></div>
      <AddedFilesCard project={project} side={side} />
    </>
  );
}
