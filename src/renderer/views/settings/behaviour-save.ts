// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the Settings page saves each setting as it changes (patch-setting):
// "Saved" for a moment beside it or why it was refused, the field back to the
// saved value; a folder's "Use global default"; changes made elsewhere followed.
import * as SettingsModel from '../../../../shared/src/settings-model';
import type { PatchSettingAnswer } from '../../../common/ipc/settings-answers';
import type { FieldState } from './field-state';
import type { Settings } from './SettingsForm';
import { messageOf } from '../../../common/unknown-values';

/** A field's control as the panel reads it: an input, a select or a textarea. */
export type Control = HTMLElement & { type: string; value: string; checked: boolean; disabled: boolean };

/** The drawn page's controls, as behaviour.ts reads and writes them. */
export type PanelControls = {
  of(key: string): Control | null;
  drawn(key: string): Control;
  read(key: string): unknown;
  write(key: string, value: unknown): void;
  typing(el: Control | null): boolean;
  toggles(): HTMLInputElement[];
  syncLock(): void;
};

export type SavePage = {
  body: HTMLElement;
  fields: FieldState;
  settingsKey: string;
  isProject: boolean;
  controls: PanelControls;
  values: { usesGlobal(name: string): boolean; inheritedValue(name: string): unknown };
  drawnKeys: string[];
};

type Saving = SavePage & { saved: Record<string, unknown>; queues: Map<string, Promise<unknown>> };

const api = (): { patchSetting(key: string, patch: Settings): Promise<PatchSettingAnswer | null> } => window.api;
/** How many entries a saved list holds; none when nothing is saved. */
const sizeOf = (list: unknown): number => [list ?? []].flat().length;
const showsValue = (s: Saving, key: string, value: unknown) => JSON.stringify(s.controls.read(key)) === JSON.stringify(value ?? null);
const globalBoxOf = (body: HTMLElement, key: string) => body.querySelector<HTMLInputElement>(`.use-global-cb[data-field="${key}"]`);

/** A setting's writes go one after the other. */
function enqueue(s: Saving, key: string, job: () => Promise<void> | void): Promise<unknown> {
  const next = (s.queues.get(key) ?? Promise.resolve()).then(job).catch(() => {});
  s.queues.set(key, next);
  return next;
}

function saveField(s: Saving, key: string, value: unknown, slot: string): void {
  void enqueue(s, key, () => writeField(s, key, value, slot));
}

/** What is said beside a setting that was saved. */
function noteAnswer(s: Saving, key: string, slot: string, patch: Settings): void {
  const keptOn = key === 'disabledHarnesses' && sizeOf(s.saved[key]) < sizeOf(patch[key]);
  if (keptOn) s.fields.noteError(slot, 'Kept on — at least one CLI must stay enabled');
  else s.fields.noteSaved(slot);
  if (key === 'mcpEmulation') s.fields.notice(slot, 'IDE Emulation setting changed. New sessions will use the updated setting — running sessions are not affected.');
  if (key === 'ideBasePort') s.fields.notice(slot, 'IDE port changed. New sessions start from it — running sessions keep their port.');
}

async function writeField(s: Saving, key: string, value: unknown, slot: string): Promise<void> {
  const patch = SettingsModel.changedPatch(key, value, s.saved[key]);
  if (!patch) return;
  const res = await api()
    .patchSetting(s.settingsKey, patch)
    .catch((err: unknown): PatchSettingAnswer => ({ ok: false, error: messageOf(err), settings: {} }));
  if (res && res.ok) {
    s.saved[key] = res.settings[key] ?? null;
    if (!showsValue(s, key, s.saved[key])) s.controls.write(key, s.saved[key]);
    noteAnswer(s, key, slot, patch);
  } else {
    s.controls.write(key, s.saved[key]);
    s.fields.noteError(slot, (res && res.error) || 'Not saved');
  }
  if (s.isProject) showFolderValue(s, key);
}

function showFolderValue(s: Saving, key: string): void {
  const box = globalBoxOf(s.body, key);
  if (!box) return;
  box.checked = s.saved[key] === null;
  s.controls.drawn(key).disabled = box.checked;
  if (box.checked) s.controls.write(key, s.values.inheritedValue(key));
}

function bindUseGlobal(s: Saving, cb: HTMLInputElement): void {
  cb.addEventListener('change', () => {
    const key = String(cb.dataset.field);
    s.controls.drawn(key).disabled = cb.checked;
    if (!cb.checked) {
      saveField(s, key, s.controls.read(key), key);
      return;
    }
    s.controls.write(key, s.values.inheritedValue(key));
    saveField(s, key, null, key);
  });
}

function bindFields(s: Saving): void {
  for (const key of s.drawnKeys) {
    if (key === 'disabledHarnesses' || key === 'accentColor') continue;
    const el = s.controls.drawn(key);
    el.addEventListener('change', () => saveField(s, key, s.controls.read(key), key));
  }
  for (const toggle of s.controls.toggles()) {
    toggle.addEventListener('change', () => {
      s.controls.syncLock();
      saveField(s, 'disabledHarnesses', s.controls.read('disabledHarnesses'), `harness:${toggle.dataset.harness}`);
    });
  }
  s.body.querySelectorAll<HTMLInputElement>('.use-global-cb').forEach((cb) => bindUseGlobal(s, cb));
}

/** A setting changed elsewhere: shown, or kept for when the field being typed in is left. */
function followKey(s: Saving, key: string, next: Settings): void {
  if (!s.drawnKeys.includes(key)) return;
  if (s.isProject) {
    if (globalBoxOf(s.body, key)?.checked) s.controls.write(key, s.values.inheritedValue(key));
    return;
  }
  s.saved[key] = next[key] ?? null;
  const el = s.controls.of(key);
  if (!s.controls.typing(el)) s.controls.write(key, s.saved[key]);
  else
    el?.addEventListener(
      'blur',
      () => {
        void enqueue(s, key, () => {
          if (!showsValue(s, key, s.saved[key])) s.controls.write(key, s.saved[key]);
        });
      },
      { once: true },
    );
}

/** Saves each drawn setting as it changes; `save` saves one that binds its own events, `follow` shows a change made elsewhere. */
export function bindSaving(page: SavePage) {
  const s: Saving = { ...page, saved: {}, queues: new Map() };
  for (const key of s.drawnKeys) s.saved[key] = s.values.usesGlobal(key) ? null : s.controls.read(key);
  bindFields(s);
  return {
    save: (key: string): void => saveField(s, key, s.controls.read(key), key),
    follow: (key: string, next: Settings): void => followKey(s, key, next),
  };
}
