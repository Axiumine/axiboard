// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { PHONE_TABS, isFieldShown } from '@axiboard/shared/settings-model';
import { computerHas, fieldsFor, type CatalogTabKey } from '@axiboard/shared/settings-fields';
import type { SettingsCaps } from './caps';
import type { GlobalSettingsInfo } from './types';

export type PhoneSettingsTab = 'computer' | 'application' | 'notifications' | 'features' | 'agents' | 'voice' | 'editor' | 'knowledge' | 'improver' | 'shortcuts';

/** The desktop has it too, apart from its catalog of settings: it comes last. */
const SHORTCUTS = { key: 'shortcuts', label: 'Shortcuts' } as const;

/** The catalog's tabs every computer with the global settings has: they show while the settings are being read. */
const ALWAYS_THERE: ReadonlySet<CatalogTabKey> = new Set(['application', 'notifications', 'agents', 'editor']);

/**
 * The tabs the phone's Settings shows for the paired computer: Computer is the
 * phone's own and always there; the desktop's Application, Notifications, Features,
 * CLIs, Voice and Editor need a computer that offers the global settings, Node Knowledge
 * one that offers the knowledge config, Prompt Improver one that has the improver, and
 * Shortcuts one that lets a device change its keys.
 * A tab of the global settings also needs, in `info` (the settings as read), at least
 * one setting the computer has: a tab added later does not show for an older computer.
 * An older computer therefore shows less, never an empty tab.
 */
export function settingsTabs(caps: SettingsCaps, info?: GlobalSettingsInfo): readonly { key: PhoneSettingsTab; label: string }[] {
  const shown = (key: string) => {
    switch (key) {
      case 'computer':
        return true;
      case 'application':
      case 'notifications':
      case 'features':
      case 'agents':
      case 'voice':
      case 'editor':
        return caps.global && (info ? hasRows(key, info) : ALWAYS_THERE.has(key));
      case 'knowledge':
        return caps.knowledge;
      case 'improver':
        return caps.improver;
      default:
        return false;
    }
  };
  const tabs = PHONE_TABS.filter((t) => shown(t.key)) as { key: PhoneSettingsTab; label: string }[];
  return caps.shortcuts ? [...tabs, SHORTCUTS] : tabs;
}

/** Whether the tab has a control to draw with these settings. */
const hasRows = (tab: CatalogTabKey, info: GlobalSettingsInfo): boolean => fieldsFor(tab).some(({ fields }) => fields.some((f) => isFieldShown(f, info.values) && computerHas(f, info)));
