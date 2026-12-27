// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Commands palette's view (CommandPalette.tsx), first part: the details of an entry, the palette drawn from the
// controller's snapshot (loading, none, the body, a shell with several CLIs, the tools, a window of its own), and the
// focus and the scroll after a draw.
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import type { CommandCatalog, CommandDoc } from '../../../../shared/src/command-catalog-model';
import { must } from '../../../../testing/page-doubles/cov12-dom';
import { CommandPaletteView, Details } from './CommandPalette';
import { CommandPaletteController } from './controller';
import type { Palette, PaletteHost, Session, TerminalEntry } from './controller';

const entry = (over: Partial<CommandDoc> & { name: string }): CommandDoc => ({
  id: `claude:slash:${over.name}`,
  cli: 'claude',
  kind: 'slash',
  command: `/${over.name}`,
  description: `About ${over.name}`,
  source: 'official-docs',
  ...over,
});
const FULL = entry({
  name: 'model',
  inputArgs: '[name]',
  aliases: ['m'],
  acceptedValues: ['opus', 'sonnet'],
  example: '/model opus',
  group: 'Context',
  outputBehavior: 'Shows the picker.',
  docUrl: 'https://example.com/model',
  flags: ['opensMenu'],
  requires: '9.0.0',
});
const PLAIN = entry({ name: 'help' });
const SHORTCUT = entry({ id: 'claude:shortcut:esc', name: 'Esc', kind: 'shortcut', command: 'Esc' });
const FLAG = entry({ id: 'claude:flag:model', name: '--model', kind: 'flag', command: '--model', example: 'claude --model opus' });
const CATALOG: CommandCatalog = {
  cli: 'claude',
  target: 'agent',
  version: { session: '2.1.0' },
  docs: { origin: 'refreshed', generatedAt: '2025-11-02T10:00:00Z', refreshedAt: '2025-12-20T08:00:00Z' },
  entries: [PLAIN, FULL, SHORTCUT, FLAG],
  notes: ['One note.', 'Two notes.'],
};

const palette = (over: Partial<Palette> = {}): Palette => ({
  sessionId: 's1',
  catalog: CATALOG,
  empty: null,
  tab: 'commands',
  query: '',
  selected: 0,
  cli: 'claude',
  confirm: null,
  anchor: null,
  window: false,
  pinned: false,
  usage: null,
  unused: false,
  ...over,
});

describe('Details', () => {
  const show = (doc: CommandDoc | undefined, over: { catalog?: CommandCatalog; state?: 'idle' | 'busy' | 'attention'; palette?: Palette; isMac?: boolean } = {}) => {
    const act = vi.fn<(action: string) => void>();
    render(<Details entry={doc} catalog={over.catalog ?? CATALOG} state={over.state ?? 'idle'} palette={over.palette ?? palette()} isMac={over.isMac ?? false} act={act} />);
    return act;
  };
  afterEach(cleanup);

  test('without an entry, nothing matches', () => {
    show(undefined);
    expect(screen.getByText('Nothing matches.')).toBeInTheDocument();
  });

  test('a full entry: arguments, badges, description, behaviour, aliases, values, example, section, buttons', () => {
    const act = show(FULL);
    expect(screen.getByText('[name]')).toBeInTheDocument();
    expect(screen.getByText('About model')).toBeInTheDocument();
    expect(screen.getByText('Shows the picker.')).toBeInTheDocument();
    expect(screen.getByText('/m')).toBeInTheDocument();
    expect(screen.getByText('opus')).toBeInTheDocument();
    expect(screen.getByText('sonnet')).toBeInTheDocument();
    expect(screen.getByText('/model opus')).toBeInTheDocument();
    expect(screen.getByText('Context')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Insert' }));
    fireEvent.click(screen.getByRole('button', { name: 'Run' }));
    fireEvent.click(screen.getByRole('button', { name: 'Docs' }));
    expect(act.mock.calls).toEqual([['insert'], ['run'], ['docs']]);
    expect(screen.getByRole('button', { name: 'Run' })).toHaveAttribute('title', 'Type it and press Enter (Ctrl+Enter)');
  });

  test('a plain entry has none of those parts, and the Run button names the Command key on a Mac', () => {
    show(PLAIN, { isMac: true });
    expect(screen.queryByText('Also')).toBeNull();
    expect(screen.queryByText('Values')).toBeNull();
    expect(screen.queryByText('Example')).toBeNull();
    expect(screen.queryByText('Section')).toBeNull();
    expect(screen.queryByRole('button', { name: 'Docs' })).toBeNull();
    expect(screen.getByRole('button', { name: 'Run' })).toHaveAttribute('title', 'Type it and press Enter (⌘↵)');
  });

  test('an entry with empty lists, and a key to press in the terminal', () => {
    show(entry({ name: 'x', aliases: [], acceptedValues: [] }));
    expect(screen.queryByText('Also')).toBeNull();
    expect(screen.queryByText('Values')).toBeNull();
    cleanup();
    show(SHORTCUT);
    expect(screen.getByText('A key to press in the terminal: nothing to insert.')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
  });

  test('a command that cannot run now says why; one that can only be copied has no Run button', () => {
    show(PLAIN, { state: 'busy' });
    expect(screen.getByRole('button', { name: 'Run' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Run' })).toHaveAttribute('title', expect.stringContaining('working'));
    expect(screen.getByText('Runs after the current turn.')).toBeInTheDocument();
    cleanup();
    show(FLAG);
    expect(screen.getByRole('button', { name: 'Copy' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Run' })).toBeNull();
  });

  test('a catalog without a version of its own; a question asked for this entry only', () => {
    const catalog = { ...CATALOG, version: {} };
    show(FULL, { catalog, palette: palette({ confirm: { id: FULL.id, action: 'insert', question: 'Sure?' } }) });
    expect(screen.getByText('Sure?')).toBeInTheDocument();
    expect(must(document.querySelector('[data-act="confirm"]'))).toHaveTextContent('Insert');
    cleanup();
    show(FULL, { palette: palette({ confirm: { id: 'other', action: 'run', question: 'Not mine' } }) });
    expect(screen.queryByText('Not mine')).toBeNull();
    cleanup();
    const run = show(FULL, { palette: palette({ confirm: { id: FULL.id, action: 'run', question: 'Run it?' } }) });
    fireEvent.click(must(document.querySelector('[data-act="confirm"]')));
    fireEvent.click(must(document.querySelector('[data-act="cancel"]')));
    expect(run.mock.calls).toEqual([['confirm'], ['cancel']]);
    expect(must(document.querySelector('[data-act="confirm"]'))).toHaveTextContent('Run');
  });
});

describe('CommandPaletteView', () => {
  let api: Record<'getCommandCatalogClis' | 'getCommandCatalog' | 'openCommandsWindow' | 'sendInput' | 'writeClipboard' | 'getWindowOnTop' | 'setWindowOnTop', ReturnType<typeof vi.fn>>;
  let isMac: boolean;
  const sessions = new Map<string, Session>();
  const hostFor = (inWindow: boolean): PaletteHost => ({
    inWindow,
    isMac: () => isMac,
    activeSessionId: () => 's1',
    openSessions: () => new Map<string, TerminalEntry>(),
    sessionMap: () => sessions,
    attention: () => new Set(),
    busy: () => new Map(),
  });
  const mount = async (opts: { inWindow?: boolean; catalog?: CommandCatalog | null; clis?: string[] } = {}) => {
    api.getCommandCatalog.mockResolvedValue(opts.catalog === undefined ? CATALOG : opts.catalog);
    api.getCommandCatalogClis.mockResolvedValue(opts.clis ?? ['claude', 'codex']);
    const controller = new CommandPaletteController(hostFor(opts.inWindow ?? false));
    await controller.loadClis();
    const view = render(<CommandPaletteView controller={controller} />);
    return { controller, view };
  };

  beforeEach(() => {
    isMac = false;
    sessions.clear();
    sessions.set('s1', { sessionId: 's1', runtime: 'claude' });
    api = {
      getCommandCatalogClis: vi.fn(),
      getCommandCatalog: vi.fn(),
      openCommandsWindow: vi.fn(),
      sendInput: vi.fn(),
      writeClipboard: vi.fn().mockResolvedValue(undefined),
      getWindowOnTop: vi.fn().mockResolvedValue(false),
      setWindowOnTop: vi.fn().mockResolvedValue(true),
    };
    Object.assign(window, { api: api });
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
    Reflect.deleteProperty(window, 'api');
    delete (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView;
  });

  test('nothing while the palette is closed; "Loading commands…" while it waits; a message when there is none', async () => {
    const { controller, view } = await mount({ catalog: null });
    expect(view.container).toBeEmptyDOMElement();
    expect(screen.queryByRole('dialog')).toBeNull();
    let late: (catalog: CommandCatalog | null) => void = () => {};
    api.getCommandCatalog.mockReturnValueOnce(
      new Promise((resolve) => {
        late = resolve;
      }),
    );
    const opening = act(async () => {
      await controller.open();
    });
    await screen.findByText('Loading commands…');
    late(null);
    await opening;
    expect(await screen.findByText('No commands for this session.')).toBeInTheDocument();
  });

  test('the palette: search, tabs, rows, details, footer with the date of the docs, the notes', async () => {
    const { controller } = await mount();
    await act(async () => {
      await controller.open();
    });
    const dialog = screen.getByRole('dialog', { name: 'Commands' });
    expect(dialog).toHaveClass('cmdp');
    expect(within(dialog).getByPlaceholderText('Search Claude Code commands')).toBeInTheDocument();
    expect(
      within(dialog)
        .getAllByRole('tab')
        .map((t) => t.textContent),
    ).toEqual(['Commands', 'CLI', 'Shortcuts', 'Installers']);
    expect(within(dialog).getAllByRole('option')).toHaveLength(2);
    expect(dialog.querySelector('.cmdp-foot')?.textContent).toContain('Claude Code 2.1.0 · docs of ');
    expect(dialog.querySelector('.cmdp-foot')?.textContent).toContain('Ctrl+↵ run · Tab next tab · Esc close');
    expect(dialog.querySelector('.cmdp-notes')?.textContent).toBe('One note.Two notes.');
    expect(dialog.querySelectorAll('.cmdp-notes br')).toHaveLength(1);
    expect(document.activeElement).toBe(within(dialog).getByRole('searchbox'));
  });

  test('the search types into the controller, rows and tabs click, the search hides the tabs', async () => {
    const { controller } = await mount();
    await act(async () => {
      await controller.open();
    });
    const search = screen.getByRole('searchbox');
    fireEvent.change(search, { target: { value: 'model' } });
    expect(controller.palette?.query).toBe('model');
    expect(screen.queryAllByRole('tab')).toHaveLength(0);
    fireEvent.keyDown(search, { key: 'ArrowDown' });
    expect(controller.palette?.selected).toBe(1);
    fireEvent.change(search, { target: { value: '' } });
    fireEvent.click(screen.getByRole('tab', { name: 'CLI' }));
    expect(controller.palette?.tab).toBe('cli');
    fireEvent.click(must(screen.getAllByRole('option')[0]));
    await waitFor(() => expect(api.writeClipboard).toHaveBeenCalledWith('claude --model opus'));
    fireEvent.change(search, { target: { value: 'nothing matches this' } });
    expect(screen.getAllByText('Nothing matches.')).toHaveLength(2);
  });

  test('the buttons of the details act on the selected entry', async () => {
    const { controller } = await mount();
    await act(async () => {
      await controller.open();
    });
    fireEvent.click(must(document.querySelector('[data-act="insert"]')));
    await waitFor(() => expect(api.sendInput).toHaveBeenCalledWith('s1', '/help '));
  });

  test('docs without dates, without notes and on a Mac', async () => {
    isMac = true;
    const bare: CommandCatalog = { ...CATALOG, version: {}, docs: { origin: 'bundled' }, notes: [] };
    const { controller } = await mount({ catalog: bare });
    await act(async () => {
      await controller.open();
    });
    const foot = must(document.querySelector('.cmdp-foot'));
    expect(foot.textContent).toContain('Claude Code');
    expect(foot.textContent).not.toContain('docs of');
    expect(foot.textContent).toContain('⌘↵ run');
    expect(document.querySelector('.cmdp-notes')).toBeNull();
  });

  test('the date of the docs: the refreshed one, else the generated one, else none when it is not a date', async () => {
    const generatedOnly: CommandCatalog = { ...CATALOG, docs: { origin: 'bundled', generatedAt: '2025-11-02T10:00:00Z' } };
    const first = await mount({ catalog: generatedOnly });
    await act(async () => {
      await first.controller.open();
    });
    expect(must(document.querySelector('.cmdp-foot')).textContent).toContain('2025');
    cleanup();
    const invalid: CommandCatalog = { ...CATALOG, docs: { origin: 'bundled', generatedAt: 'not a date' } };
    const second = await mount({ catalog: invalid });
    await act(async () => {
      await second.controller.open();
    });
    expect(must(document.querySelector('.cmdp-foot')).textContent).toBe('Claude Code 2.1.0 · docs of ↑↓ choose · ↵ insert · Ctrl+↵ run · Tab next tab · Esc close');
  });

  test('a shell with several CLIs shows them as buttons, and a click on one asks for it', async () => {
    sessions.set('s1', { sessionId: 's1', type: 'terminal' });
    const shell: CommandCatalog = { ...CATALOG, target: 'terminal', cli: 'claude' };
    const { controller } = await mount({ catalog: shell });
    await act(async () => {
      await controller.open();
    });
    expect(screen.getByRole('tablist', { name: 'CLI' })).toBeInTheDocument();
    expect(must(document.querySelector('[data-cli="claude"]'))).toHaveClass('active');
    expect(must(document.querySelector('.cmdp-foot')).textContent).toContain('insert or copy');
    fireEvent.click(must(document.querySelector('[data-cli="codex"]')));
    await waitFor(() => expect(api.getCommandCatalog).toHaveBeenLastCalledWith('s1', { cli: 'codex', runtime: 'terminal' }));
  });

  test('one CLI only: no buttons for it', async () => {
    sessions.set('s1', { sessionId: 's1', type: 'terminal' });
    const { controller } = await mount({ catalog: { ...CATALOG, target: 'terminal' }, clis: ['claude'] });
    await act(async () => {
      await controller.open();
    });
    expect(screen.queryByRole('tablist', { name: 'CLI' })).toBeNull();
  });

  test('the tools of the page: pin, window, close; the pin says what it does', async () => {
    const { controller } = await mount();
    await act(async () => {
      await controller.open();
    });
    const pin = must(document.querySelector('[data-tool="pin"]'));
    expect(pin).toHaveAttribute('aria-pressed', 'false');
    expect(pin).toHaveAttribute('title', 'Pin: keep it open in the page');
    fireEvent.click(pin);
    expect(pin).toHaveAttribute('aria-pressed', 'true');
    expect(pin).toHaveAttribute('title', 'Pinned: stays open. Click to let a click outside close it');
    fireEvent.click(must(document.querySelector('[data-tool="window"]')));
    expect(api.openCommandsWindow).toHaveBeenCalledOnce();
    expect(screen.queryByRole('dialog')).toBeNull();
    await act(async () => {
      await controller.open();
    });
    fireEvent.click(must(document.querySelector('[data-tool="close"]')));
    expect(screen.queryByRole('dialog')).toBeNull();
  });

  test('in a window of its own: the always-on-top pin and close; Esc clears', async () => {
    const { controller } = await mount({ inWindow: true });
    await act(async () => {
      await controller.open();
    });
    expect(must(document.querySelector('.cmdp'))).toHaveClass('cmdp--window');
    expect(document.querySelector('[data-tool="pin"]')).toBeNull();
    const onTop = must(document.querySelector('[data-tool="on-top"]'));
    await waitFor(() => expect(onTop).toHaveAttribute('aria-pressed', 'false'));
    fireEvent.click(onTop);
    await waitFor(() => expect(onTop).toHaveAttribute('aria-pressed', 'true'));
    expect(api.setWindowOnTop).toHaveBeenCalledWith(true);
    expect(must(document.querySelector('.cmdp-foot')).textContent).toContain('Esc clear');
    const close = vi.spyOn(window, 'close').mockImplementation(() => {});
    fireEvent.click(must(document.querySelector('[data-tool="close"]')));
    expect(close).toHaveBeenCalledOnce();
    close.mockRestore();
  });

  test('after a draw the selected row scrolls into view where the browser can, the search keeps its text', async () => {
    const scrollIntoView = vi.fn();
    (HTMLElement.prototype as { scrollIntoView?: unknown }).scrollIntoView = scrollIntoView;
    const { controller } = await mount();
    await act(async () => {
      await controller.open();
    });
    expect(scrollIntoView).toHaveBeenCalledWith({ block: 'nearest' });
    const search = screen.getByRole<HTMLInputElement>('searchbox');
    fireEvent.change(search, { target: { value: 'mod' } });
    expect(search.value).toBe('mod');
    act(() => controller.setQuery(''));
    expect(search.value).toBe('');
  });

  test('a draw that does not ask for the search drops the focus the palette had', async () => {
    const { controller } = await mount();
    await act(async () => {
      await controller.open();
    });
    const search = screen.getByRole('searchbox');
    search.focus();
    expect(document.activeElement).toBe(search);
    act(() => controller.render(false));
    expect(document.activeElement).not.toBe(search);
    act(() => controller.render(false));
  });
});
