// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The fonts, the accent colours and how far sessions may read, as the settings offer them (settings-model.ts).

interface FieldChoice { value: string | null; label: string; desc?: string }
interface AccentPreset { color: string; label: string }

// The fonts of app-font.js (the desktop app, its terminals apart), the app's
// own first, each with the editor it comes from.
const UI_FONT_CHOICES: FieldChoice[] = [
  { value: 'default', label: 'Axiboard' },
  { value: 'inter', label: 'Inter (WebStorm)' },
  { value: 'vscode', label: 'System font (VS Code)' },
];
const CODE_FONT_CHOICES: FieldChoice[] = [
  { value: 'default', label: 'Axiboard' },
  { value: 'jetbrainsMono', label: 'JetBrains Mono (WebStorm default)' },
  { value: 'firaCode', label: 'Fira Code (WebStorm)' },
  { value: 'sourceCodePro', label: 'Source Code Pro (WebStorm)' },
  { value: 'inconsolata', label: 'Inconsolata (WebStorm)' },
  { value: 'vscode', label: 'Menlo / Consolas (VS Code default)' },
];

// The accent colours of accent.js.
const ACCENT_DEFAULT = '#8088ff';
const ACCENT_PRESETS: readonly AccentPreset[] = [
  { color: ACCENT_DEFAULT, label: 'Indigo (default)' },
  { color: '#5b9dff', label: 'Blue' },
  { color: '#2fc4b2', label: 'Teal' },
  { color: '#5cc46a', label: 'Green' },
  { color: '#e8b23a', label: 'Amber' },
  { color: '#ff8a4c', label: 'Orange' },
  { color: '#f06464', label: 'Red' },
  { color: '#f06aa8', label: 'Pink' },
  { color: '#b07cff', label: 'Violet' },
];

// What a session may read of other sessions, from its own squad to all of them.
const SESSION_READ_CHOICES: FieldChoice[] = [
  { value: 'squad', label: 'Their squad' },
  { value: 'project', label: 'Their project' },
  { value: 'all', label: 'Every project' },
];

export type { FieldChoice, AccentPreset };

export { UI_FONT_CHOICES, CODE_FONT_CHOICES, ACCENT_DEFAULT, ACCENT_PRESETS, SESSION_READ_CHOICES };
