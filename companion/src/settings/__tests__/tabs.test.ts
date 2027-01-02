// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import type { SettingsCaps } from '../caps';
import { settingsTabs } from '../tabs';
import type { GlobalSettingsInfo, GlobalSettingsValues } from '../types';

const keys = (caps: SettingsCaps, info?: GlobalSettingsInfo) => settingsTabs(caps, info).map((t) => t.key);

const all = { global: true, knowledge: false, improver: false };
// Only what the rule reads: which settings the computer gave.
const read = (values: Partial<GlobalSettingsValues>) => ({ values: { editorPrefs: {}, ...values } }) as GlobalSettingsInfo;
const older = { appTheme: 'axiboard', worktree: false, desktopNotifications: true, agentSessions: true, languageServers: true };

describe('settingsTabs', () => {
  it('an old computer: only Computer', () => {
    expect(keys({ global: false, knowledge: false, improver: false })).toEqual(['computer']);
  });

  it('an old computer with the improver: Computer and Prompt Improver', () => {
    expect(keys({ global: false, knowledge: false, improver: true })).toEqual(['computer', 'improver']);
  });

  it('a computer with everything: all of them, in order', () => {
    expect(keys({ global: true, knowledge: true, improver: true })).toEqual(['computer', 'application', 'notifications', 'agents', 'editor', 'knowledge', 'improver']);
  });

  it('without the knowledge config: no Node Knowledge', () => {
    expect(keys({ global: true, knowledge: false, improver: true })).toEqual(['computer', 'application', 'notifications', 'agents', 'editor', 'improver']);
  });

  it('a computer with the Features switches: the Features tab after Notifications', () => {
    expect(keys(all, read({ ...older, showContextUsage: false }))).toEqual(['computer', 'application', 'notifications', 'features', 'agents', 'editor']);
  });

  it('a computer that does not know them: no Features tab, and the others stay', () => {
    expect(keys(all, read(older))).toEqual(['computer', 'application', 'notifications', 'agents', 'editor']);
  });

  it('a computer with the voice: its tab after CLIs, and none for one from before', () => {
    expect(keys(all, read({ ...older, voiceLanguage: '' } as Partial<GlobalSettingsValues>))).toEqual(['computer', 'application', 'notifications', 'agents', 'voice', 'editor']);
    expect(keys(all)).not.toContain('voice');
  });

  it('while the settings are not read: no tab an older computer may not fill', () => {
    expect(keys(all)).not.toContain('features');
  });

  it('a tab the computer has no setting of is left out, whichever it is', () => {
    expect(keys(all, read({ showContextUsage: true }))).toEqual(['computer', 'features']);
  });

  it('what was read of another connection says nothing offline', () => {
    expect(keys({ ...all, global: false }, read({ showContextUsage: true }))).toEqual(['computer']);
  });

  it('a computer that lets a device change its keys: Shortcuts, the last', () => {
    expect(keys({ ...all, improver: true, shortcuts: true }).slice(-2)).toEqual(['improver', 'shortcuts']);
    expect(keys({ global: false, knowledge: false, improver: false, shortcuts: false })).toEqual(['computer']);
  });

  it('labels come from the shared model', () => {
    expect(settingsTabs({ global: true, knowledge: true, improver: true }).map((t) => t.label)).toEqual(['Computer', 'Application', 'Notifications', 'CLIs', 'Editor', 'Node Knowledge', 'Prompt Improver']);
  });
});
