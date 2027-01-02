// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, useState } from 'react';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { pressText, textsOf } from '@/activity/testing/press';
import type { EditorPlace } from '@/editor/bridge';
import { useEditorPrefs } from '@/editor/prefs';
import { isSettingHere } from '@/editor/wide-only';
import { EditorStatusLine, EditorToolsSheet, type ToolsMenu } from '../EditorTools';

let mockWide = true;
let mockPrefs: object | undefined = { minimap: true, stickyScroll: true, whitespace: false, vim: true };
const mockSave = jest.fn<(patch: object) => Promise<unknown>>();
jest.mock('@/layout/size', () => ({ useWideWindow: () => mockWide }));
jest.mock('@/settings/queries', () => ({ useGlobalSettings: () => ({ data: mockPrefs && { values: { editorPrefs: mockPrefs } } }), saveGlobalSettings: (patch: object) => mockSave(patch) }));
jest.mock('@/components/Sheet', () => {
  const { Text } = jest.requireActual<typeof import('react-native')>('react-native');
  return {
    Sheet: ({ visible, title, options, onClose }: { visible: boolean; title: string; options: { label: string; onPress: () => void; disabled?: boolean }[]; onClose: () => void }) =>
      visible ? (
        <>
          <Text>{title}</Text>
          {options.map(({ label, onPress, disabled }) => (
            <Text
              key={label}
              onPress={
                disabled
                  ? undefined
                  : () => {
                      onClose();
                      onPress();
                    }
              }
            >
              {label}
            </Text>
          ))}
        </>
      ) : null,
  };
});

const place: EditorPlace = { line: 3, column: 5, selected: 4, insertSpaces: true, size: 2, language: 'TypeScript', vim: 'NORMAL' };
const editor = { tool: jest.fn(), setIndentation: jest.fn(), setLanguage: jest.fn(), languageNames: async () => ['Python', 'TypeScript'] };
const ends = jest.fn();
const format = jest.fn();

async function draw({ isEditing = true, start = null }: { isEditing?: boolean; start?: ToolsMenu | null } = {}) {
  function Page() {
    const settings = useEditorPrefs();
    const [menu, setMenu] = useState<ToolsMenu | null>(start);
    const props = { editor: { current: editor as never }, place, isEditing, settings, ends: 'lf' as const, onEnds: ends, onFormat: format, note: 'There is no language server for this kind of file.', menu, onMenu: setMenu };
    return (
      <>
        <EditorStatusLine {...props} />
        <EditorToolsSheet {...props} />
      </>
    );
  }
  const screen = createRoot();
  await act(async () => {
    screen.render(<Page />);
  });
  return screen;
}
/** On iOS a sheet waits for the one before it to slide away. */
const slide = () =>
  act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 470));
  });

beforeEach(() => {
  mockWide = true;
  mockPrefs = { minimap: true, stickyScroll: true, whitespace: false, vim: true };
  mockSave.mockReset().mockResolvedValue({ ok: true });
  for (const each of [editor.tool, editor.setIndentation, editor.setLanguage, ends]) each.mockReset();
});

describe('the tools of the editor', () => {
  it('run on the lines and the folds, and change nothing in a file that is only read', async () => {
    const screen = await draw({ start: 'tools' });
    await pressText(screen, 'Sort lines ascending');
    expect(editor.tool).toHaveBeenCalledWith('sortAscending');
    const reading = await draw({ start: 'tools', isEditing: false });
    expect(textsOf(reading)).not.toContain('Sort lines ascending');
    await pressText(reading, 'Fold all');
    expect(editor.tool).toHaveBeenLastCalledWith('foldAll');
  });

  it('say what the file is written with, and change it', async () => {
    const screen = await draw();
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['NORMAL', 'Ln 3, Col 5 (4 selected)', 'Spaces: 2', 'LF', 'TypeScript']));
    await pressText(screen, 'Spaces: 2');
    expect(textsOf(screen)).toContain('✓ Indent using spaces: 2');
    await pressText(screen, 'Indent using tabs: 4');
    expect(editor.setIndentation).toHaveBeenCalledWith({ insertSpaces: false, size: 4 }, false);
    await pressText(screen, 'Spaces: 2');
    await pressText(screen, 'Convert indentation to tabs');
    expect(editor.setIndentation).toHaveBeenLastCalledWith({ insertSpaces: false, size: 2 }, true);
    await pressText(screen, 'LF');
    expect(await pressText(screen, '✓ LF')).toBe(false);
    await pressText(screen, 'CRLF');
    expect(ends).toHaveBeenCalledWith('crlf');
    await pressText(screen, 'TypeScript');
    await act(async () => {});
    await pressText(screen, 'Python');
    expect(editor.setLanguage).toHaveBeenCalledWith('Python');
  });

  it('format the text, or what is selected of it', async () => {
    const screen = await draw({ start: 'tools' });
    await pressText(screen, 'Format selection');
    expect(format).toHaveBeenLastCalledWith(true);
    const again = await draw({ start: 'tools' });
    await pressText(again, 'Format document');
    expect(format).toHaveBeenLastCalledWith(false);
    expect(textsOf(await draw({ start: 'tools', isEditing: false }))).not.toContain('Format document');
  });

  it('open one sheet from the other', async () => {
    const screen = await draw({ start: 'tools' });
    await pressText(screen, 'Language…');
    await slide();
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['Language', 'Plain text', 'Python', '✓ TypeScript']));
  });
});

describe('the preferences of the editors', () => {
  it('are the computer’s, and a change shows at once', async () => {
    const screen = await draw({ start: 'tools' });
    expect(textsOf(screen)).toEqual(expect.arrayContaining(['✓ Minimap', '✓ Vim mode', 'Show whitespace']));
    let keep = (_value: unknown) => {};
    mockSave.mockReturnValue(new Promise((resolve) => (keep = resolve)));
    await pressText(screen, '¶');
    expect(mockSave).toHaveBeenCalledWith({ editorPrefs: { whitespace: true } });
    expect(textsOf(screen)).toContain('✓ Show whitespace');
    await act(async () => keep({ ok: true }));
    // From here on what the computer says counts again.
    expect(textsOf(screen)).toContain('Show whitespace');
  });

  it('have no Vim and no minimap on a phone, whatever the computer has, nor in its settings', async () => {
    mockWide = false;
    const texts = textsOf(await draw({ start: 'tools' }));
    for (const word of ['Minimap', '✓ Minimap', 'Vim mode', '✓ Vim mode', 'Map', 'Vim']) expect(texts).not.toContain(word);
    expect(texts).toContain('✓ Sticky scroll');
    expect(['editorPrefs.minimap', 'editorPrefs.vim', 'editorPrefs.stickyScroll', 'codeFont'].filter((key) => isSettingHere(key, false))).toEqual(['editorPrefs.stickyScroll', 'codeFont']);
    expect(isSettingHere('editorPrefs.vim', true)).toBe(true);
  });

  it('change here alone with no computer', async () => {
    mockPrefs = undefined;
    mockSave.mockRejectedValue(new Error('Not connected'));
    const screen = await draw({ start: 'tools' });
    await pressText(screen, 'Show whitespace');
    expect(textsOf(await draw({ start: 'tools' }))).toContain('Show whitespace');
  });
});
