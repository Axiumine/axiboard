// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to File and the command palette, as VS Code's ⌘P and ⇧⌘P (Ctrl+P, Ctrl+Shift+P): one field over the page. Without a > in
// front it finds a file of the project by name, in all its folders, and opens it in the Files tab's editor (the names come from
// the main process, quick-open.ts; the matching is quick-open-match.ts). With a > it runs a command (palette/palette-commands.ts),
// and with >! it goes to an open session.
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import type { KeyboardEvent as ReactKeyboardEvent, ReactNode, RefObject } from 'react';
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
import { appCommands, matchCommands, paletteCommands, rememberCommand, usedFirst } from '../palette/palette-commands';
import { paletteJumps, sessionsByName } from '../palette/palette-jumps';
import { editorCommands } from '../palette/editor-commands';
import { gitCommands } from '../palette/git-commands';
import { agentActionCommands } from '../agent-profiles/ActionsTab-commands';
import { sessionCommands } from '../palette/session-commands';
import { settingsCommands } from '../palette/settings-commands';
import { symbolCommands } from '../palette/symbol-commands';
import { messageOf } from '../../../common/unknown-values';
import { openFilesSearch } from './search';
import type { PaletteCommand } from '../palette/palette-commands';
import { currentPlace } from '../../app/nav/current-place';
import { projectOf } from '../../app/shortcuts/new-here';
import { isOverviewUnsaved, leaveOverview } from '../overview/edit/leave';
import { showPageTab } from '../project-page/routing';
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
  /** The ones used last first, a place among them too. */
  commands: PaletteCommand[];
  /** The places it goes to by name, among the commands once something is typed. */
  jumps: PaletteCommand[];
  /** The open sessions by their names alone, for >!. */
  sessions: PaletteCommand[];
  /** The symbols of the file open in the Files tab, for @. */
  symbols: () => PaletteCommand[];
  /** What the field starts with: '>' for the commands. */
  initial: string;
  onRun: (command: PaletteCommand) => void;
  onClose: () => void;
}

async function readFiles(folders: string[]): Promise<QuickOpenFile[]> {
  const lists = await window.api.listProjectFileNames(folders);
  return lists.flatMap(({ folder, files }) => files.map((rel) => ({ folder, rel })));
}

/** A row of the list, scrolled into view when it is the one chosen. */
function Row({ title, selected, onClick, children }: Readonly<{ title: string; selected: boolean; onClick: () => void; children: ReactNode }>) {
  const ref = useRef<HTMLButtonElement>(null);
  useLayoutEffect(() => {
    if (selected) ref.current?.scrollIntoView({ block: 'nearest' });
  }, [selected]);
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

/** The prefix of the open sessions. */
const SESSIONS = '>!';

/** What the list says when it has no row. */
function emptyText(asCommands: boolean, files: QuickOpenFile[] | null | undefined, failed: boolean, query: string): string {
  if (query.startsWith('@')) return 'No symbol here: open a file in the Files tab.';
  if (query.startsWith(SESSIONS)) return 'No open session matches.';
  if (asCommands) return 'No command matches.';
  if (files === undefined) return 'No project here: type > for the commands.';
  if (failed) return 'Could not read the files of the project.';
  if (!files) return 'Reading the files…';
  return query.trim() ? 'No file matches.' : 'Type a part of a file’s name or path; ? for the prefixes.';
}

/** The project's files once read: null while they are, undefined without a project. */
function useFiles(source: FilesSource | null): { files: QuickOpenFile[] | null | undefined; failed: boolean } {
  const [files, setFiles] = useState<QuickOpenFile[] | null>(null);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    void source?.reading.then(setFiles, () => {
      setFailed(true);
    });
  }, [source]);
  return { files: source ? files : undefined, failed };
}

type Found = { kind: 'file'; file: QuickOpenFile } | { kind: 'command'; command: PaletteCommand };

/** What the start of the field makes it do (the rows of ?). */
const PREFIXES: [string, string][] = [
  ['', 'Go to a file of the project'],
  ['>', 'Run a command, or go to a tab, a project or a session'],
  [SESSIONS, 'Go to an open session by its name'],
  ['@', 'Go to a symbol of the file open in the Files tab'],
  ['?', 'These prefixes'],
];

const asRows = (commands: PaletteCommand[]): Found[] => commands.map((command) => ({ kind: 'command', command }));

/** What the rows come from: the commands, the places, the symbols of the open file and the project's files. */
interface Sources {
  commands: PaletteCommand[];
  jumps: PaletteCommand[];
  sessions: PaletteCommand[];
  symbols: () => PaletteCommand[];
  files: QuickOpenFile[] | null | undefined;
  setQuery: (query: string) => void;
}

/** The rows for the field's text: >! the open sessions, > the commands (with the places once something is typed), @ the symbols, ? the prefixes, else the files. */
function foundFor(query: string, { commands, jumps, sessions, symbols, files, setQuery }: Sources): Found[] {
  const typed = query.slice(1);
  if (query.startsWith(SESSIONS)) return asRows(matchCommands(sessions, query.slice(SESSIONS.length)));
  if (query.startsWith('>')) return asRows(matchCommands(typed.trim() ? [...commands, ...jumps.filter((jump) => !commands.includes(jump))] : commands, typed));
  if (query.startsWith('@')) return asRows(matchCommands(symbols(), typed));
  if (query.startsWith('?')) {
    return asRows(
      PREFIXES.map(([prefix, label]) => ({
        id: `prefix:${prefix}`,
        label,
        group: prefix || 'no prefix',
        keys: prefix,
        transient: true,
        stays: true,
        run: () => {
          setQuery(prefix);
        },
      })),
    );
  }
  return matchFiles(files ?? [], query).map((file) => ({ kind: 'file', file }));
}

/** A second choice under way: the command picked and its choices (an error when they could not be read). */
interface Step {
  title: string;
  items: PaletteCommand[];
  error?: string;
}

/** The second choices: a command with choices lists them (one alone runs at once); `step` is the list on screen. */
function useSteps(onRun: (command: PaletteCommand) => void, restart: (query: string) => void): { step: Step | null; choose: (command: PaletteCommand) => Promise<void> } {
  const [step, setStep] = useState<Step | null>(null);
  const choose = async (command: PaletteCommand): Promise<void> => {
    if (command.stays) {
      void command.run();
      return;
    }
    if (!command.choices) {
      onRun(command);
      return;
    }
    let items: PaletteCommand[];
    try {
      items = await command.choices();
    } catch (thrown) {
      setStep({ title: command.label, items: [], error: messageOf(thrown) });
      restart('');
      return;
    }
    const only = items.length === 1 ? items.at(0) : undefined;
    if (only) {
      await choose(only);
      return;
    }
    setStep({ title: command.label, items });
    restart('');
  };
  return { step, choose };
}

/** The rows of the list: a file each, or a command each. */
function foundRows(found: Found[], selected: number, labels: FilesSource['labels'] | undefined, pick: (item: Found) => void): ReactNode[] {
  return found.map((item, i) =>
    item.kind === 'file' ? (
      <FileRow
        key={`${item.file.folder}\n${item.file.rel}`}
        file={item.file}
        label={labels?.get(item.file.folder)}
        selected={i === selected}
        onClick={() => {
          pick(item);
        }}
      />
    ) : (
      <CommandRow
        key={item.command.id}
        command={item.command}
        selected={i === selected}
        onClick={() => {
          pick(item);
        }}
      />
    ),
  );
}

/** What the keys of the field act on. */
interface KeyActions {
  found: Found[];
  selected: number;
  setSelected: (selected: number) => void;
  pick: (item: Found) => void;
  onClose: () => void;
}

/** The arrows, Enter and Escape of the field. */
function keyHandler({ found, selected, setSelected, pick, onClose }: KeyActions): (event: ReactKeyboardEvent) => void {
  const move = (step: number): void => {
    if (found.length) setSelected((selected + step + found.length) % found.length);
  };
  const keys: Partial<Record<string, () => void>> = {
    ArrowDown: () => {
      move(1);
    },
    ArrowUp: () => {
      move(-1);
    },
    Enter: () => {
      found.slice(selected, selected + 1).forEach(pick);
    },
    Escape: onClose,
  };
  return (event) => {
    const act = keys[event.key];
    if (!act || event.nativeEvent.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    act();
  };
}

interface FieldProps {
  inputRef: RefObject<HTMLInputElement | null>;
  placeholder: string;
  value: string;
  onType: (text: string) => void;
  onKeyDown: (event: ReactKeyboardEvent) => void;
}

/** The one field over the list. */
function Field({ inputRef, placeholder, value, onType, onKeyDown }: Readonly<FieldProps>) {
  return (
    <div className="cmdp-head">
      <input
        ref={inputRef}
        className="cmdp-search"
        type="text"
        placeholder={placeholder}
        aria-label={placeholder}
        spellCheck={false}
        autoComplete="off"
        value={value}
        onChange={(event) => {
          onType(event.currentTarget.value);
        }}
        onKeyDown={onKeyDown}
      />
    </div>
  );
}

function QuickOpen({ files: source, commands, jumps, sessions, symbols, initial, onRun, onClose }: Readonly<QuickOpenProps>) {
  const { files, failed } = useFiles(source);
  const [query, setQuery] = useState(initial);
  const [selected, setSelected] = useState(0);
  const restart = (text: string): void => {
    setQuery(text);
    setSelected(0);
  };
  const { step, choose } = useSteps(onRun, restart);
  const asCommands = query.startsWith('>') || !!step;
  const found = useMemo(() => (step ? asRows(matchCommands(step.items, query)) : foundFor(query, { commands, jumps, sessions, symbols, files, setQuery: restart })), [step, query, commands, jumps, sessions, symbols, files]);
  const input = useRef<HTMLInputElement>(null);
  useLayoutEffect(() => {
    input.current?.focus();
  }, [step]);

  const pick = (item: Found): void => {
    if (item.kind === 'file') source?.open(item.file);
    else void choose(item.command);
  };
  const onKeyDown = keyHandler({ found, selected, setSelected, pick, onClose });
  const placeholder = step?.title ?? (asCommands ? 'Type a command' : 'Go to file, > for the commands, ? for the prefixes');
  return (
    <div className="quick-open" role="dialog" aria-modal="true" aria-label="Command palette">
      <Field inputRef={input} placeholder={placeholder} value={query} onType={restart} onKeyDown={onKeyDown} />
      <div className="quick-open-list" role="listbox" aria-label={asCommands ? 'Commands' : 'Files'}>
        {foundRows(found, selected, source?.labels, pick)}
        {found.length ? null : <div className="cmdp-empty">{step ? (step.error ?? 'Nothing to choose.') : emptyText(asCommands, files, failed, query)}</div>}
      </div>
    </div>
  );
}

/** Show a file in the Files tab, with its folder to the front; the tab is brought on screen when it is not. */
async function showFile(project: TabProject, body: HTMLElement | null, { folder, rel }: QuickOpenFile): Promise<void> {
  if (!body?.offsetParent) {
    if (isOverviewUnsaved() && !(await leaveOverview())) return;
    filesUi(project).root = folder;
    showPageTab(project, 'files');
  } else if (folder !== currentFilesRoot(project)) {
    filesUi(project).root = folder;
    await renderFilesTab(project, body);
  }
  await openFileInProjectEditor(project, rel, { root: folder });
}

/** The files of a project for the box: its folders' names, their files being read, and what opens one (after `close`). */
function filesOf(project: TabProject, body: HTMLElement | null, close: () => void): FilesSource {
  const labels = new Map(filesRoots(project).map((root) => [root.path, root.label]));
  return {
    labels,
    reading: readFiles([...labels.keys()]),
    open: (file) => {
      close();
      void showFile(project, body, file);
    },
  };
}

/** The palette's commands of a project's Files tab. */
function filesCommands(project: TabProject, body: HTMLElement | null): PaletteCommand[] {
  const own = (id: string, label: string, keys: string, run: () => unknown): PaletteCommand => ({ id: `files:${id}`, label, group: 'Files', keys, run });
  return [
    own('go-to-file', 'Go to file', filesKeyHint('⌘P', 'Ctrl+P'), () => {
      openQuickOpen(project, body);
    }),
    own('search', 'Search in files', filesKeyHint('⇧⌘F', 'Ctrl+Shift+F'), () => {
      openFilesSearch(project);
    }),
    own('search-ignored', 'Search in files, ignored files included', '', () => {
      openFilesSearch(project, { find: { includeIgnored: true } });
    }),
    own('replace', 'Replace in files', filesKeyHint('⇧⌘H', 'Ctrl+Shift+H'), () => {
      openFilesSearch(project, { replace: true });
    }),
  ];
}

/** The palette's own commands for a project: its Files tab, its editor, its Git; and starting a session where the user is. */
function ownCommands(project: TabProject | null, body: HTMLElement | null): PaletteCommand[] {
  const here = project ? [...filesCommands(project, body), ...editorCommands(project), ...gitCommands(project)] : [];
  return [...here, ...sessionCommands(projectOf(currentPlace())), ...agentActionCommands()];
}

let shown: HTMLElement | null = null;

/** Whether `element` can take the focus back. By its members: an element of the sidebar's own window is of another class. */
const takesFocus = (element: Element | null): element is Element & HTMLOrSVGElement => !!element && 'focus' in element;

/**
 * The box of Go to File and of the command palette, over the page: the files of `project` (none without one) and the commands
 * for where the user is. `body` is its Files tab when it is on screen. `initial` '>' opens it on the commands.
 */
export function openQuickOpen(project: TabProject | null, body: HTMLElement | null, initial = ''): void {
  if (shown) return;
  const before = activeElementInPage();
  const overlay = document.createElement('div');
  overlay.className = 'quick-open-overlay';
  shown = placeOverlay(overlay);
  const close = (): void => {
    shown = null;
    unmountIsland(overlay, { sync: true });
    overlay.remove();
    if (takesFocus(before)) before.focus();
  };
  overlay.addEventListener('mousedown', (event) => {
    if (event.target === overlay) {
      event.preventDefault();
      close();
    }
  });
  const files = project ? filesOf(project, body, close) : null;
  const onRun = (command: PaletteCommand): void => {
    close();
    if (!command.transient) rememberCommand(command.id);
    void command.run();
  };
  const jumps = paletteJumps();
  const commands = usedFirst(paletteCommands(undefined, [...ownCommands(project, body), ...appCommands(), ...settingsCommands()]), jumps);
  mountIsland(overlay, <QuickOpen files={files} commands={commands} jumps={jumps} sessions={sessionsByName()} symbols={() => (project ? symbolCommands(project) : [])} initial={initial} onRun={onRun} onClose={close} />, { sync: true });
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
  const project = projectHelpers().selectedProject();
  if (!body?.offsetParent || !project) return;
  e.preventDefault();
  e.stopPropagation();
  openQuickOpen(project, body);
}
