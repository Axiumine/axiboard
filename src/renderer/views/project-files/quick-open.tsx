// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to File and the command palette, as VS Code's ⌘P and ⇧⌘P (Ctrl+P, Ctrl+Shift+P): one field over the page. Without a > in
// front it finds a file of the project by name, in all its folders, and opens it in the Files tab's editor (the names come from
// the main process, quick-open.ts; the matching is quick-open-match.ts). With a > it runs a command (palette/palette-commands.ts).
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode } from 'react';
import { mountIsland, unmountIsland } from '../../app/mount';
import { fileIconHtml } from '../../ui/file-icons';
import { placeOverlay } from '../../ui/overlay-target';
import { filesKeyHint, isMacPlatform } from '../files-common/keys';
import { projectViewerEl } from '../project-page/shell-state';
import { projectHelpers } from '../projects/helpers-island';
import { activeElementInPage } from '../sidebar/owner-document';
import { currentFilesRoot, filesRoots, filesUi, openFileInProjectEditor, renderFilesTab } from './files-tab';
import { Html } from './HtmlNodes';
import { matchFiles } from './quick-open-match';
import { appCommands, matchCommands, paletteCommands, rememberCommand } from '../palette/palette-commands';
import { paletteJumps } from '../palette/palette-jumps';
import { openFilesSearch } from './search';
import type { PaletteCommand } from '../palette/palette-commands';
import { currentPlace } from '../../app/nav/current-place';
import { projectOf } from '../../app/shortcuts/new-here';
import { showProjectTab } from '../project-page/routing';
import type { QuickOpenFile } from './quick-open-match';

type TabProject = Parameters<typeof renderFilesTab>[0];

/** The files the box finds by name: the project's folders by path, with what each is called, and their files being read. */
interface FilesSource {
  labels: ReadonlyMap<string, string>;
  reading: Promise<QuickOpenFile[]>;
  /** Open the file picked. */
  open: (file: QuickOpenFile) => void;
}

interface QuickOpenProps {
  /** None out of a project: only the commands then. */
  files: FilesSource | null;
  commands: PaletteCommand[];
  /** The places it goes to by name, among the commands once something is typed. */
  jumps: PaletteCommand[];
  /** What the field starts with: '>' for the commands. */
  initial: string;
  onRun: (command: PaletteCommand) => void;
  onClose: () => void;
}

async function readFiles(folders: string[]): Promise<QuickOpenFile[]> {
  const lists = await window.api.listProjectFileNames(folders) as { folder: string; files: string[] }[];
  return lists.flatMap(({ folder, files }) => files.map(rel => ({ folder, rel })));
}

/** A row of the list, scrolled into view when it is the one chosen. */
function Row({ title, selected, onClick, children }: Readonly<{ title: string; selected: boolean; onClick: () => void; children: ReactNode }>) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => { if (selected) ref.current?.scrollIntoView({ block: 'nearest' }); }, [selected]);
  return (
    <button type="button" ref={ref} className={`cmdp-row${selected ? ' selected' : ''}`} role="option" aria-selected={selected} tabIndex={-1} title={title} onClick={onClick}>
      <span className="cmdp-row-top">{children}</span>
    </button>
  );
}

function FileRow({ file, label, selected, onClick }: Readonly<{ file: QuickOpenFile; label: string | undefined; selected: boolean; onClick: () => void }>) {
  const cut = file.rel.lastIndexOf('/');
  const name = file.rel.slice(cut + 1);
  return (
    <Row title={file.rel} selected={selected} onClick={onClick}>
      <Html html={fileIconHtml(name)} />
      <span className="cmdp-cmd">{name}</span>
      <span className="cmdp-desc">{[label, file.rel.slice(0, Math.max(cut, 0))].filter(Boolean).join(' · ')}</span>
    </Row>
  );
}

function CommandRow({ command, selected, onClick }: Readonly<{ command: PaletteCommand; selected: boolean; onClick: () => void }>) {
  return (
    <Row title={command.label} selected={selected} onClick={onClick}>
      <span className="cmdp-cmd">{command.label}</span>
      <span className="cmdp-desc">{command.group}</span>
      {command.keys ? <kbd className="quick-open-keys">{command.keys}</kbd> : null}
    </Row>
  );
}

/** What the list says when it has no row. */
function emptyText(asCommands: boolean, files: QuickOpenFile[] | null | undefined, failed: boolean, query: string): string {
  if (asCommands) return 'No command matches.';
  if (files === undefined) return 'No project here: type > for the commands.';
  if (failed) return 'Could not read the files of the project.';
  if (!files) return 'Reading the files…';
  return query.trim() ? 'No file matches.' : 'Type a part of a file’s name or path, or > for the commands.';
}

/** The project's files once read: null while they are, undefined without a project. */
function useFiles(source: FilesSource | null): { files: QuickOpenFile[] | null | undefined; failed: boolean } {
  const [files, setFiles] = useState<QuickOpenFile[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => { void source?.reading.then(setFiles, () => { setFailed(true); }); }, [source]);
  return { files: source ? files : undefined, failed };
}

type Found = { kind: 'file'; file: QuickOpenFile } | { kind: 'command'; command: PaletteCommand };

/** The rows for the field's text: after a > the commands (with the places once something is typed), else the project's files. */
function foundFor(query: string, commands: PaletteCommand[], jumps: PaletteCommand[], files: QuickOpenFile[] | null | undefined): Found[] {
  if (!query.startsWith('>')) return matchFiles(files ?? [], query).map(file => ({ kind: 'file', file }));
  const typed = query.slice(1);
  return matchCommands(typed.trim() ? [...commands, ...jumps] : commands, typed).map(command => ({ kind: 'command', command }));
}

function QuickOpen({ files: source, commands, jumps, initial, onRun, onClose }: Readonly<QuickOpenProps>) {
  const { files, failed } = useFiles(source);
  const [query, setQuery] = useState(initial);
  const [selected, setSelected] = useState(0);
  const asCommands = query.startsWith('>');
  const found = useMemo(() => foundFor(query, commands, jumps, files), [query, commands, jumps, files]);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => { input.current?.focus(); }, []);

  const pick = (item: Found): void => { if (item.kind === 'file') source?.open(item.file); else onRun(item.command); };
  const move = (step: number): void => { if (found.length) setSelected((selected + step + found.length) % found.length); };
  const keys: Partial<Record<string, () => void>> = {
    ArrowDown: () => { move(1); },
    ArrowUp: () => { move(-1); },
    Enter: () => { found.slice(selected, selected + 1).forEach(pick); },
    Escape: onClose,
  };
  const onKeyDown = (event: ReactKeyboardEvent): void => {
    const act = keys[event.key];
    if (!act || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    act();
  };
  const placeholder = asCommands ? 'Type a command' : 'Go to file, or > for the commands';
  return (
    <div className="quick-open" role="dialog" aria-modal="true" aria-label="Command palette">
      <div className="cmdp-head">
        <input
          ref={input} className="cmdp-search" type="text" placeholder={placeholder} aria-label={placeholder} spellCheck={false} autoComplete="off" value={query}
          onChange={(event) => { setQuery(event.currentTarget.value); setSelected(0); }} onKeyDown={onKeyDown}
        />
      </div>
      <div className="quick-open-list" role="listbox" aria-label={asCommands ? 'Commands' : 'Files'}>
        {found.map((item, i) => (item.kind === 'file'
          ? <FileRow key={`${item.file.folder}\n${item.file.rel}`} file={item.file} label={source?.labels.get(item.file.folder)} selected={i === selected} onClick={() => { pick(item); }} />
          : <CommandRow key={item.command.id} command={item.command} selected={i === selected} onClick={() => { pick(item); }} />))}
        {found.length ? null : <div className="cmdp-empty">{emptyText(asCommands, files, failed, query)}</div>}
      </div>
    </div>
  );
}

/** Show a file in the Files tab, with its folder to the front; the tab is brought on screen when it is not. */
async function showFile(project: TabProject, body: HTMLElement | null, { folder, rel }: QuickOpenFile): Promise<void> {
  if (!body?.offsetParent) {
    filesUi(project).root = folder;
    showProjectTab(project as never, 'files');
  } else if (folder !== currentFilesRoot(project)) {
    filesUi(project).root = folder;
    await renderFilesTab(project, body);
  }
  await openFileInProjectEditor(project, rel, { root: folder });
}

/** The files of a project for the box: its folders' names, their files being read, and what opens one (after `close`). */
function filesOf(project: TabProject, body: HTMLElement | null, close: () => void): FilesSource {
  const labels = new Map(filesRoots(project).map(root => [root.path, root.label]));
  return { labels, reading: readFiles([...labels.keys()]), open: (file) => { close(); void showFile(project, body, file); } };
}

/** The palette's commands of a project's Files tab. */
function filesCommands(project: TabProject, body: HTMLElement | null): PaletteCommand[] {
  const own = (id: string, label: string, keys: string, run: () => unknown): PaletteCommand => ({ id: `files:${id}`, label, group: 'Files', keys, run });
  return [
    own('go-to-file', 'Go to file', filesKeyHint('⌘P', 'Ctrl+P'), () => { openQuickOpen(project, body); }),
    own('search', 'Search in files', filesKeyHint('⇧⌘F', 'Ctrl+Shift+F'), () => { openFilesSearch(project); }),
    own('search-ignored', 'Search in files, ignored files included', '', () => { openFilesSearch(project, { find: { includeIgnored: true } }); }),
    own('replace', 'Replace in files', filesKeyHint('⇧⌘H', 'Ctrl+Shift+H'), () => { openFilesSearch(project, { replace: true }); }),
  ];
}

let shown: HTMLElement | null = null;

/**
 * The box of Go to File and of the command palette, over the page: the files of `project` (none without one) and the commands
 * for where the user is. `body` is its Files tab when it is on screen. `initial` '>' opens it on the commands.
 */
export function openQuickOpen(project: TabProject | null, body: HTMLElement | null, initial = ''): void {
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
  const files = project ? filesOf(project, body, close) : null;
  const onRun = (command: PaletteCommand): void => { close(); rememberCommand(command.id); void command.run(); };
  mountIsland(overlay, <QuickOpen files={files} commands={paletteCommands(undefined, [...(project ? filesCommands(project, body) : []), ...appCommands()])} jumps={paletteJumps()} initial={initial} onRun={onRun} onClose={close} />, { sync: true });
}

/** The Files tab of the project on screen, when it shows. */
const filesBodyOnScreen = (): HTMLElement | null => projectViewerEl()?.querySelector<HTMLElement>('.ws-body--files') ?? null;

/** The command palette (⇧⌘P, Ctrl+Shift+P), from anywhere: on the commands, with the files of the project the user is in. */
export function openCommandPalette(): void {
  const project = projectOf(currentPlace());
  openQuickOpen(project, project && project.id === projectHelpers().selectedProject()?.id ? filesBodyOnScreen() : null, '>');
}

const isQuickOpenKey = (e: KeyboardEvent): boolean => {
  const [mod, other] = isMacPlatform() ? [e.metaKey, e.ctrlKey] : [e.ctrlKey, e.metaKey];
  return e.code === 'KeyP' && mod && !other && !e.shiftKey && !e.altKey;
};

/** ⌘P (Ctrl+P) while a project's Files tab is on screen. installProjectFilesSearch() listens to it. */
export function onQuickOpenShortcut(e: KeyboardEvent): void {
  if (!isQuickOpenKey(e)) return;
  const body = filesBodyOnScreen();
  const project = projectHelpers().selectedProject() as unknown as TabProject | null | undefined;
  if (!body?.offsetParent || !project) return;
  e.preventDefault();
  e.stopPropagation();
  openQuickOpen(project, body);
}
