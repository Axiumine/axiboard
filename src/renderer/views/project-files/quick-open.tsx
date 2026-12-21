// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to File, as VS Code's ⌘P (Ctrl+P): a field over the Files tab that finds a file of the
// project by name, in all its folders, and opens it in the tab's editor. The names come from
// the main process (quick-open.ts) when it opens; the matching is quick-open-match.ts.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { fileIconHtml } from '../../ui/file-icons';
import { placeOverlay } from '../../ui/overlay-target';
import { isMacPlatform } from '../files-common/keys';
import { projectViewerEl } from '../project-page/shell-state';
import { projectHelpers } from '../projects/helpers-island';
import { activeElementInPage } from '../sidebar/owner-document';
import { currentFilesRoot, filesRoots, filesUi, openFileInProjectEditor, renderFilesTab } from './files-tab';
import { Html } from './HtmlNodes';
import { matchFiles } from './quick-open-match';
import type { QuickOpenFile } from './quick-open-match';

type TabProject = Parameters<typeof renderFilesTab>[0];

interface QuickOpenProps {
  /** The project's folders: what each one is called, by path. */
  labels: ReadonlyMap<string, string>;
  /** The files of all of them, being read. */
  reading: Promise<QuickOpenFile[]>;
  onPick: (file: QuickOpenFile) => void;
  onClose: () => void;
}

async function readFiles(folders: string[]): Promise<QuickOpenFile[]> {
  const lists = await window.api.listProjectFileNames(folders) as { folder: string; files: string[] }[];
  return lists.flatMap(({ folder, files }) => files.map(rel => ({ folder, rel })));
}

function FileRow({ file, label, selected, onClick }: Readonly<{ file: QuickOpenFile; label: string | undefined; selected: boolean; onClick: () => void }>) {
  const cut = file.rel.lastIndexOf('/');
  const name = file.rel.slice(cut + 1);
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { if (selected) ref.current?.scrollIntoView({ block: 'nearest' }); }, [selected]);
  return (
    <button type="button" ref={ref} className={`cmdp-row${selected ? ' selected' : ''}`} role="option" aria-selected={selected} tabIndex={-1} title={file.rel} onClick={onClick}>
      <span className="cmdp-row-top">
        <Html html={fileIconHtml(name)} />
        <span className="cmdp-cmd">{name}</span>
        <span className="cmdp-desc">{[label, file.rel.slice(0, Math.max(cut, 0))].filter(Boolean).join(' · ')}</span>
      </span>
    </button>
  );
}

function emptyText(failed: boolean, files: QuickOpenFile[] | null, query: string): string {
  if (failed) return 'Could not read the files of the project.';
  if (!files) return 'Reading the files…';
  return query.trim() ? 'No file matches.' : 'Type a part of a file’s name or path.';
}

function QuickOpen({ labels, reading, onPick, onClose }: Readonly<QuickOpenProps>) {
  const [files, setFiles] = useState<QuickOpenFile[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [query, setQuery] = useState('');
  const [selected, setSelected] = useState(0);
  const found = useMemo(() => matchFiles(files ?? [], query), [files, query]);
  const input = useRef<HTMLInputElement>(null);

  useLayoutEffect(() => { input.current?.focus(); }, []);
  useEffect(() => { reading.then(setFiles, () => { setFailed(true); }); }, [reading]);

  const move = (step: number): void => { if (found.length) setSelected((selected + step + found.length) % found.length); };
  const keys: Partial<Record<string, () => void>> = {
    ArrowDown: () => { move(1); },
    ArrowUp: () => { move(-1); },
    Enter: () => { found.slice(selected, selected + 1).forEach(onPick); },
    Escape: onClose,
  };
  const onKeyDown = (event: ReactKeyboardEvent): void => {
    const act = keys[event.key];
    if (!act || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    act();
  };
  return (
    <div className="quick-open" role="dialog" aria-modal="true" aria-label="Go to File">
      <div className="cmdp-head">
        <input
          ref={input} className="cmdp-search" type="text" placeholder="Go to file" aria-label="Go to file" spellCheck={false} autoComplete="off" value={query}
          onChange={(event) => { setQuery(event.currentTarget.value); setSelected(0); }} onKeyDown={onKeyDown}
        />
      </div>
      <div className="quick-open-list" role="listbox" aria-label="Files">
        {found.map((file, i) => <FileRow key={`${file.folder}\n${file.rel}`} file={file} label={labels.get(file.folder)} selected={i === selected} onClick={() => { onPick(file); }} />)}
        {found.length ? null : <div className="cmdp-empty">{emptyText(failed, files, query)}</div>}
      </div>
    </div>
  );
}

/** Show a file in the Files tab, with its folder to the front. */
async function showFile(project: TabProject, body: HTMLElement, { folder, rel }: QuickOpenFile): Promise<void> {
  if (folder !== currentFilesRoot(project)) {
    filesUi(project).root = folder;
    await renderFilesTab(project, body);
  }
  await openFileInProjectEditor(project, rel, { root: folder });
}

let shown: HTMLElement | null = null;

/** Go to File over a project's Files tab: for its keys, and for the button of the tab's header (go-to-file.ts). */
export function openQuickOpen(project: TabProject, body: HTMLElement): void {
  if (shown) return;
  const before = activeElementInPage() as HTMLElement | null;
  const overlay = document.createElement('div');
  overlay.className = 'quick-open-overlay';
  shown = placeOverlay(overlay);
  const close = (): void => {
    shown = null;
    unmountIsland(overlay, { sync: true });
    overlay.remove();
    before?.focus();
  };
  overlay.addEventListener('mousedown', (event) => { if (event.target === overlay) { event.preventDefault(); close(); } });
  const labels = new Map(filesRoots(project).map(root => [root.path, root.label]));
  mountIsland(overlay, <QuickOpen labels={labels} reading={readFiles([...labels.keys()])} onClose={close} onPick={(file) => { close(); void showFile(project, body, file); }} />, { sync: true });
}

const isQuickOpenKey = (e: KeyboardEvent): boolean => {
  const [mod, other] = isMacPlatform() ? [e.metaKey, e.ctrlKey] : [e.ctrlKey, e.metaKey];
  return e.code === 'KeyP' && mod && !other && !e.shiftKey && !e.altKey;
};

/** ⌘P (Ctrl+P) while a project's Files tab is on screen. installProjectFilesSearch() listens to it. */
export function onQuickOpenShortcut(e: KeyboardEvent): void {
  if (!isQuickOpenKey(e)) return;
  const body = projectViewerEl()?.querySelector<HTMLElement>('.ws-body--files');
  const project = projectHelpers().selectedProject() as unknown as TabProject | null | undefined;
  if (!body?.offsetParent || !project) return;
  e.preventDefault();
  e.stopPropagation();
  openQuickOpen(project, body);
}
