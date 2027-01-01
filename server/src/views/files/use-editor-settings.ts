// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How this editor shows its text: the language, the indentation the file has, line wrap, and Vim mode as the desktop's
// setting "Vim Mode" says.
import type { LanguageName } from '@axiboard/shared/code-languages';
import { detectIndentation, type IndentationSetting } from '@axiboard/shared/editor-text';
import { useState } from 'react';
import { act } from '../../ui/act';
import { messageOf, useLoaded, useShell } from '../../ui/hooks';
import { preference, usePreference } from '../../ui/preferences';
import { languageOf } from './editor-language';

const WRAP = preference<boolean>('editorWrap', false, (stored) => (typeof stored === 'boolean' ? stored : undefined));

export interface Settings {
  readonly language: LanguageName;
  /** The language chosen by hand; undefined while it is the file's own. */
  readonly chosen: LanguageName | undefined;
  readonly choose: (language: LanguageName) => void;
  readonly indent: IndentationSetting;
  readonly setIndent: (indent: IndentationSetting) => void;
  readonly wrap: boolean;
  readonly toggleWrap: () => void;
  readonly vim: boolean;
  readonly toggleVim: () => void;
}

/** The setting of the computer, which the desktop's editors follow too. */
function useVimSetting(): { vim: boolean; toggleVim: () => void } {
  const { link, dialogs } = useShell();
  const read = useLoaded('editorVim', (engine) => act(engine, 'get-global-settings'), ['global-settings-changed']);
  const vim = read.data?.values.editorPrefs.vim === true;
  const toggleVim = (): void => {
    act(link, 'set-global-settings', { editorPrefs: { vim: !vim } }).then(read.reload, (error: unknown) => dialogs.notice(messageOf(error), 'error'));
  };
  return { vim, toggleVim };
}

export function useEditorSettings(path: string, content: string): Settings {
  const [chosen, choose] = useState<LanguageName>();
  const [indent, setIndent] = useState<IndentationSetting>(() => {
    const { insertSpaces, size } = detectIndentation(content);
    return { insertSpaces, size };
  });
  const [wrap, setWrap] = usePreference(WRAP);
  return { language: chosen ?? languageOf(path), chosen, choose, indent, setIndent, wrap, toggleWrap: () => setWrap(!wrap), ...useVimSetting() };
}
