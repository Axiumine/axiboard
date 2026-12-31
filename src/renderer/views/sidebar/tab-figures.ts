// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The numbers on the icons of the sidebar's strip: what each says now. Whoever
// knows one tells it here (setTabFigure) when it changes, from what the app
// reads anyway; TabFigures.tsx draws them. Only the plans and the dropped files
// are asked for (sidebar-counts.ts), with a count that reads no file.
import { ObservableValue } from '../../state/observable';

/** The button of each number in the strip. */
export const TAB_BUTTONS = {
  /** The active projects. */
  projects: '.sidebar-tab[data-tab="projects"]',
  /** The sessions that run. */
  sessions: '.sidebar-tab[data-tab="sessions"]',
  /** The agents that are not archived. */
  agents: '.sidebar-tab[data-tab="agents"]',
  plans: '.sidebar-tab[data-tab="plans"]',
  /** The open files. */
  files: '.sidebar-tab[data-tab="memory"]',
  /** The Claude accounts. */
  stats: '.sidebar-tab[data-tab="stats"]',
  /** The share of the memory Axiboard and its sessions use. */
  tasks: '#task-manager-tab',
  /** The unread notifications. */
  notifications: '#notifications-btn',
  /** The app's version. */
  settings: '#global-settings-btn',
} as const;

export type TabFigureName = keyof typeof TAB_BUTTONS;

/** The ones of the strip's upper row: their icons are too small for a number in them, so it goes beside. */
export const BESIDE_ICON: ReadonlySet<TabFigureName> = new Set(['stats', 'tasks', 'notifications', 'settings']);

export type TabFigureTexts = Partial<Record<TabFigureName, string>>;

export const tabFigures = new ObservableValue<TabFigureTexts>({});

/** The number of one icon; with an empty text the icon is whole. */
export function setTabFigure(name: TabFigureName, value: string | number): void {
  const now = tabFigures.get();
  const text = String(value);
  if ((now[name] ?? '') !== text) tabFigures.set({ ...now, [name]: text });
}
