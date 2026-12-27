// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Language servers section (LspServers.tsx, project-lsp-settings.ts) past what its golden pins: the same markup as
// text (lspServersHtml), rows with no path or with every server found, the copy button's feedback, and a section whose
// page gives no list of servers or no detect button.
// Run: npx vitest run src/renderer/views/project-env/LspServers.coverage.test.tsx
import { queryOf, setHtml } from '../../../../testing/test-dom';
import { must } from '../../../../testing/must';
import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const h = vi.hoisted(() => ({ alertOnTarget: vi.fn() }));
vi.mock('../../ui/overlay-target', async (actual) => ({ ...(await actual()), alertOnTarget: h.alertOnTarget }));

import { LspSection, mountLspSection } from './LspServers';
import type { LspSectionProps } from './LspServers';
import { lspFoundText, lspServersHtml, renderProjectLanguageServers } from './project-lsp-settings';
import type { ServerRow } from './project-lsp-settings';

const row = (over: Partial<ServerRow> = {}): ServerRow => ({
  id: 'go',
  label: 'Go',
  languages: ['go', 'mod'],
  enabled: false,
  found: null,
  installed: false,
  command: 'gopls',
  install: 'go install example.test/gopls@latest',
  ...over,
});

const props = (over: Partial<LspSectionProps> = {}): LspSectionProps => ({
  state: { kind: 'rows', rows: [] },
  off: false,
  onSwitchOn: vi.fn(),
  onToggle: vi.fn(() => Promise.resolve(false)),
  onCopy: vi.fn(),
  foundText: lspFoundText,
  ...over,
});

afterEach(() => {
  vi.useRealTimers();
});

describe('lspFoundText', () => {
  test('is empty for no detection and for one without counts, and lists the four most common extensions', () => {
    expect(lspFoundText(null)).toBe('');
    expect(lspFoundText({})).toBe('');
    expect(lspFoundText({ extensions: { '.a': 1, '.b': 5, '.c': 3, '.d': 4, '.e': 2 } })).toBe('.b 5, .d 4, .c 3, .e 2');
  });
});

describe('lspServersHtml', () => {
  test('writes the found servers first, the others folded, with their notes and where they run', () => {
    const html = lspServersHtml([
      row({ id: 'go', found: { extensions: { '.go': 3 } }, enabled: true, installed: true, path: '/bin/gopls', runsProjectCode: true, weight: 'heavy' }),
      row({ id: 'rs', label: 'Rust', languages: ['rust'], command: 'rust-analyzer', enabled: true, installed: true }),
      row({ id: 'py', label: 'Python', languages: ['python', 'pyi'] }),
    ]);
    expect(html.indexOf('data-server="go"')).toBeLessThan(html.indexOf('ws-lsp-others'));
    expect(html.indexOf('data-server="py"')).toBeGreaterThan(html.indexOf('ws-lsp-others'));
    expect(html).toContain('Found here: .go 3 · <span class="ws-lsp-note"');
    expect(html).toContain('runs project code</span> · <span class="ws-lsp-note"');
    expect(html).toContain('title="/bin/gopls">gopls</span>');
    expect(html).toContain('<span>python, pyi</span>');
    expect(html).toContain('title="On for this project"');
    expect(html).toContain('Other languages (1)');
    expect(html).toContain('Not installed</span><button type="button" class="ws-ghost ws-ghost--sm ws-lsp-copy" data-install="go install example.test/gopls@latest"');
    expect(html).toContain('title="Off for this project"');
  });

  test('says so when nothing was found, and has no folded part when every server is found', () => {
    expect(lspServersHtml([row()])).toContain('No language found');
    const all = lspServersHtml([row({ enabled: true })]);
    expect(all).not.toContain('ws-lsp-others');
    expect(lspServersHtml([])).toBe('<div class="ws-item ws-item--empty">No language found in the project\'s folders yet.</div>');
  });

  test('escapes with its own escaper, or the one it is given', () => {
    const html = lspServersHtml([row({ label: '<b>"x"&</b>', enabled: true, installed: true, command: 'a<b' })]);
    expect(html).toContain('<b>&lt;b&gt;&quot;x&quot;&amp;&lt;/b&gt;</b>');
    expect(html).toContain('>a&lt;b</span>');
    expect(lspServersHtml([row({ enabled: true })], (s) => `[${s}]`)).toContain('data-server="[go]"');
  });
});

describe('LspSection', () => {
  test('a row of an installed server with no path has an empty tooltip, and with every server found no folded part', () => {
    const { container } = render(<LspSection {...props({ state: { kind: 'rows', rows: [row({ enabled: true, installed: true })] } })} />);
    expect(must(container.querySelector('.ws-lsp-cmd')).getAttribute('title')).toBe('');
    expect(container.querySelector('.ws-lsp-others')).toBeNull();
  });

  test('the copy button says Copied for a moment', () => {
    vi.useFakeTimers();
    const onCopy = vi.fn();
    const { container } = render(<LspSection {...props({ onCopy, state: { kind: 'rows', rows: [row({ enabled: true })] } })} />);
    const button = must(container.querySelector('.ws-lsp-copy'));
    fireEvent.click(button);
    expect(onCopy).toHaveBeenCalledWith('go install example.test/gopls@latest');
    expect(button.textContent).toBe('Copied');
    act(() => {
      vi.advanceTimersByTime(1500);
    });
    expect(button.textContent).toBe('Copy install command');
  });

  test('a switch that fails to save goes back, and the off note switches the servers on', async () => {
    const onToggle = vi.fn(() => Promise.resolve(true));
    const onSwitchOn = vi.fn();
    const { container } = render(<LspSection {...props({ onToggle, onSwitchOn, off: true, state: { kind: 'error', message: 'nope' } })} />);
    expect(container.textContent).toContain('nope');
    fireEvent.click(must(container.querySelector('.ws-lsp-off button')));
    expect(onSwitchOn).toHaveBeenCalledTimes(1);
    const second = render(<LspSection {...props({ onToggle, state: { kind: 'rows', rows: [row({ enabled: true })] } })} />);
    const input = queryOf(second.container, '.ws-lsp-toggle', HTMLInputElement);
    await act(() => {
      fireEvent.click(input);
      return Promise.resolve();
    });
    expect(onToggle).toHaveBeenCalledWith('go', false);
    expect(input.checked).toBe(true);
  });

  test('mountLspSection draws into a live root', () => {
    const el = document.createElement('div');
    document.body.append(el);
    mountLspSection(el, props({ state: { kind: 'loading' } }), 1);
    expect(el.textContent).toContain('Looking at the project');
  });
});

describe('renderProjectLanguageServers', () => {
  const setApi = (api: Record<string, unknown>): void => {
    Object.assign(window, { api: api });
  };
  let el: HTMLElement;
  beforeEach(() => {
    vi.clearAllMocks();
    setHtml(document.body, '<div id="lsp"></div>');
    el = must(document.getElementById('lsp'));
  });
  afterEach(() => {
    Reflect.deleteProperty(window, 'api');
  });

  test('a page without an element or without the servers call draws nothing', async () => {
    setApi({ lspProjectServers: () => Promise.resolve([]) });
    await renderProjectLanguageServers({ id: 'p' }, null);
    expect(el.innerHTML).toBe('');
    setApi({});
    await renderProjectLanguageServers({ id: 'p' }, el);
    expect(el.innerHTML).toBe('');
  });

  test('without a global switch call the servers count as on, and without a detect button it still draws', async () => {
    const lspProjectServers = vi.fn(() => Promise.resolve([row({ enabled: true })]));
    setApi({ lspProjectServers });
    await renderProjectLanguageServers({ id: 'p' }, el);
    expect(el.querySelector('.ws-lsp-off')).toBeNull();
    expect(el.querySelectorAll('.ws-lsp-row')).toHaveLength(1);
  });

  test('a global switch call that fails counts as on', async () => {
    setApi({ lspProjectServers: () => Promise.resolve([]), getLanguageServers: () => Promise.reject(new Error('x')) });
    await renderProjectLanguageServers({ id: 'p' }, el);
    expect(el.querySelector('.ws-lsp-off')).toBeNull();
    expect(el.textContent).toContain('No language found');
  });

  test('a failed switch is alerted and put back, a copy goes to the clipboard', async () => {
    const writeClipboard = vi.fn();
    setApi({
      lspProjectServers: () => Promise.resolve([row({ enabled: true })]),
      setProjectLspServer: () => Promise.resolve({ error: 'Cannot save' }),
      writeClipboard,
    });
    await renderProjectLanguageServers({ id: 'p' }, el);
    const input = queryOf(el, '.ws-lsp-toggle', HTMLInputElement);
    await act(() => {
      fireEvent.click(input);
      return Promise.resolve();
    });
    expect(h.alertOnTarget).toHaveBeenCalledWith('Cannot save');
    expect(input.checked).toBe(true);
    fireEvent.click(must(el.querySelector('.ws-lsp-copy')));
    expect(writeClipboard).toHaveBeenCalledWith('go install example.test/gopls@latest');
  });
});
