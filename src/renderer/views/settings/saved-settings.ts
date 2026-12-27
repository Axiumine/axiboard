// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The settings of the whole app for a section that draws itself: the saved
// ones, with the changes still being saved over them.
import * as React from 'react';
import { saidBy } from '../../../common/unknown-values';
import { optionalApi } from '../../state/optional-api';
import { useIpcEvent } from '../../state/useIpcEvent';
import type { FieldState } from './field-state';

export type SavedSettings = Readonly<Record<string, unknown>>;
/** Saves a change of some settings; its outcome shows beside the setting `slot`. */
export type SaveSettings = (slot: string, patch: SavedSettings) => void;

/** The settings of the page, followed when they change elsewhere, and what saves a change: it shows at once, and goes back if it is refused. */
export function useSavedSettings(initial: SavedSettings, fields: FieldState): { values: SavedSettings; save: SaveSettings } {
  const [saved, setSaved] = React.useState(initial);
  const [asked, setAsked] = React.useState<SavedSettings>({});
  const last = React.useRef(0);
  useIpcEvent(optionalApi()?.onGlobalSettingsChanged, ({ settings }) => {
    if (settings) setSaved(settings);
  });
  const send = async (slot: string, patch: SavedSettings): Promise<void> => {
    const turn = ++last.current;
    setAsked((before) => ({ ...before, ...patch }));
    const answer = await window.api.patchSetting('global', patch).catch((err: unknown) => ({ ok: false, settings: {}, error: saidBy(err) }));
    if (answer?.ok) setSaved(answer.settings);
    // Of several changes on their way, the last one ends the wait of them all.
    if (turn === last.current) setAsked({});
    if (answer?.ok) fields.noteSaved(slot);
    else fields.noteError(slot, answer?.error ?? 'Not saved');
  };
  return {
    values: { ...saved, ...asked },
    save: (slot, patch) => {
      void send(slot, patch);
    },
  };
}
