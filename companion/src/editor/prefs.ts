// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';
import { Alert } from 'react-native';

import type { EditorPrefs } from '@/editor/bridge';
import { WIDE_ONLY } from '@/editor/wide-only';
import { useWideWindow } from '@/layout/size';
import { saveGlobalSettings, useGlobalSettings } from '@/settings/queries';
import { EDITOR_PREFS } from '@axiboard/shared/settings-model';

const DEFAULTS = Object.fromEntries(EDITOR_PREFS.map(({ name, fallback }) => [name, fallback])) as unknown as EditorPrefs;

/**
 * How the editors are drawn, and Vim: the computer's own settings (Settings › Editor), which its editors follow too, and
 * the change of one. A change shows at once, also with no computer to keep it.
 */
export function useEditorPrefs(): { prefs: EditorPrefs; canHave: (name: keyof EditorPrefs) => boolean; toggle: (name: keyof EditorPrefs) => void } {
  const isWide = useWideWindow();
  const { data } = useGlobalSettings();
  const [chosen, setChosen] = useState<Partial<EditorPrefs>>({});
  const kept = { ...DEFAULTS, ...data?.values.editorPrefs, ...chosen };
  const canHave = (name: keyof EditorPrefs) => isWide || !WIDE_ONLY.includes(name);
  const has = (name: keyof EditorPrefs) => canHave(name) && kept[name];
  const toggle = (name: keyof EditorPrefs) => {
    const next = !kept[name];
    setChosen((now) => ({ ...now, [name]: next }));
    saveGlobalSettings({ editorPrefs: { [name]: next } })
      // From here on what the computer says counts again: it can change there too.
      .then(() => setChosen(({ [name]: _kept, ...others }) => others))
      .catch((err: Error) => (data ? Alert.alert('The computer did not keep it', err.message) : undefined));
  };
  return { prefs: { whitespace: has('whitespace'), stickyScroll: has('stickyScroll'), minimap: has('minimap'), vim: has('vim'), usageHints: has('usageHints') }, canHave, toggle };
}
